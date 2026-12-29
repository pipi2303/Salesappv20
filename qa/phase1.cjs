const { chromium } = require('playwright');
const { PrismaClient } = require('@prisma/client');
const assert = require('node:assert/strict');
// bash qa/test-scenarios.sh phase1 requires Chrome, Playwright and pdftotext.
const db = new PrismaClient();
const base = 'http://127.0.0.1:39872';
const email = 'qa@example.invalid',password = 'LocalOnly923';
async function ui(){
  const browser=await chromium.launch({headless:true,channel:'chrome'});
  try {
    const page=await browser.newPage({viewport:{width:1440,height:960},serviceWorkers:'block'});
    await page.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message.slice(0,100)));
    page.setDefaultTimeout(10000);
    assert.equal(process.env.DEMO_TARGET,'local');
    assert.equal(new URL(process.env.DATABASE_URL).hostname,'127.0.0.1');
    const id='DEMO-U1-quotation-8';
    const read=()=>db.quotation.findUniqueOrThrow({where:{id},include:{items:{orderBy:{id:'asc'}}}});
    const original=await read();
    const subtotal=Number(original.subtotal)+900;
    await db.quotation.update({where:{id},data:{clientCompany:null,status:'DRAFT',subtotal,totalAmount:subtotal*0.9,
      additionalDiscountPercent:10,items:{create:{productName:'QA Extra',quantity:2,unitPrice:500,discountPercent:10,lineTotal:900}}}});
    const before=await read();
    await page.goto(base);
    await page.locator('input[type=email]').fill(email);
    await page.locator('input[type=password]').fill(password);
    await page.getByRole('button',{name:'Masuk',exact:true}).click();
    const go=name=>page.locator('nav').getByText(name,{exact:true}).first().click();
    await page.locator('nav').first().waitFor();


    const button=name=>page.getByRole('button',{name,exact:true}).first();
    const save=()=>page.waitForResponse(r=>r.request().method()==='PUT' && r.url().endsWith('/quotations/'+id));
    const pdf=async(btn,expected)=>{
      const [file]=await Promise.all([page.waitForEvent('download'),btn.click()]);
      const text=require('node:child_process').execFileSync('pdftotext',[await file.path(),'-'],{encoding:'utf8'});
      for(const value of expected) assert.ok(text.includes(value),value);
      return text;
    };
    await go('Quotation Management');
    const row=page.locator('main tr').filter({hasText:before.quoteNumber});
    await row.locator('[title=Edit]').click();
    const [response]=await Promise.all([save(),button('Update Quotation').click()]);
    assert.equal(response.status(),200);
    const after=await read();
    for(const k of ['clientCompany','items','subtotal','totalAmount','additionalDiscountPercent','validUntil']) assert.deepEqual(after[k],before[k]);
    console.log('PASS edit preserves lines, amounts, discounts and date');
    const headers={authorization:response.request().headers().authorization};
    const url=base+'/api/quotations/'+id;
    const bad=await page.request.put(url,{headers,data:{items:[{productName:'Estimasi Awal (detail menyusul)',quantity:1,unitPrice:10}]}});
    assert.equal(bad.status(),409);
    const other=await db.quotation.findFirst({where:{id:{not:id}}});
    const conflict=await page.request.put(url,{headers,data:{quoteNumber:other.quoteNumber,items:[{productName:'QA',quantity:1,unitPrice:10}]}});
    assert.equal(conflict.status(),409);
    assert.deepEqual((await read()).items,before.items);
    console.log('PASS stale estimate blocked and failed replacement rolled back');
    const label='Tandai sudah dikirim';
    page.once('dialog',d=>d.dismiss());
    await row.getByTitle(label).click();
    assert.equal((await read()).status,'DRAFT');
    await row.locator('button:has(svg.lucide-eye)').click();
    await pdf(button('Download PDF'),[before.quoteNumber,'QA Extra','10%',Number(before.totalAmount).toLocaleString('id-ID')]);
    await page.keyboard.press('Escape');
    await go('Configure, Propose & Quote');
    await page.getByRole('tab',{name:'Configure',exact:true}).click();
    await button('Add to Configuration').click();
    await button('Create New Quote').click();
    const total=page.getByRole('dialog').getByText('Total Amount',{exact:true}).locator('..').locator('span').last();
    const amount=async()=>Number((await total.innerText()).replace(/[^0-9]/g,''));
    const previewBase=await amount();
    assert.ok(previewBase>0);
    await page.locator('#discount').fill('10');
    assert.equal(await amount(),previewBase*0.9);
    await page.keyboard.press('Escape');
    await button('Create New Quote').click();
    assert.equal(await amount(),previewBase);
    await page.keyboard.press('Escape');
    console.log('PASS CPQ discounted preview and reset');
    await page.locator('main [role=tab]').nth(2).click();
    await page.getByTitle('View Quote').first().click();
    await pdf(button('Download PDF'),['Penawaran','Total']);
    await page.keyboard.press('Escape');
    page.once('dialog',d=>d.accept());
    const [sent]=await Promise.all([save(),page.getByTitle(label).first().click()]);
    assert.equal(sent.status(),200);
    assert.equal((await read()).status,'SENT');
    console.log('PASS quotation PDFs and cancel/confirm manual status');
    await go('Contract');
    const text=await pdf(page.getByTitle('Unduh ringkasan PDF').first(),['Ringkasan kontrak']);
    const contract=(await db.contract.findMany()).find(c=>text.includes(c.contractNumber));
    assert.ok(contract && text.includes(contract.clientName) && text.includes(Number(contract.value).toLocaleString('id-ID')));
    await page.locator('main button:has(svg.lucide-eye)').first().click();
    await pdf(button('Unduh ringkasan PDF'),[contract.contractNumber,'Ringkasan kontrak']);
    assert.deepEqual(errors,[]);
    console.log('PASS contract list and detail PDF contents');
  }finally{await browser.close()}
}
ui().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>db.$disconnect());
