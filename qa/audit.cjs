const { chromium } = require('playwright');
const { PrismaClient } = require('@prisma/client');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const db = new PrismaClient();
const base = 'http://127.0.0.1:39872';
const roles = ['SUPER_ADMIN','SALES_MANAGER','SALES_REPRESENTATIVE','SALES_EXECUTIVE','MASTER_DATA_ADMIN'];
const email = 'qa@example.invalid',password = 'LocalOnly923';
async function request(path,token,method='GET',body) {
  const r=await fetch(base+'/api/'+path,{method,headers:{Authorization:token?'Bearer '+token:'','Content-Type':'application/json'},body:JSON.stringify(body)});
  const data = r.status===204?null:await r.json();
  return {status:r.status,data:data?.data,error:data?.error};
}
async function api() {
  assert.equal(process.env.DEMO_TARGET,'local');
  assert.equal(new URL(process.env.DATABASE_URL).hostname,'127.0.0.1');
  const paths='leads opportunities clients employees products distributors stores tasks territories sales-reps contracts quotations discount-approvals commissions performance-targets users audit-logs demos knowledge analytics leaderboard client-contacts?clientId=DEMO-U1-client-0 client-communications?clientId=DEMO-U1-client-0 client-intelligence/DEMO-U1-client-0'.split(' ');
  const users={};
  console.log('API',paths.join(' '));
  for(const role of roles){
    const account=role===roles[0]?email:role.toLowerCase()+'@example.invalid';
    if(role!==roles[0]) await db.user.create({data:{name:role,email:account,passwordHash:require('bcryptjs').hashSync(password,10),role}});
    const login=await request('auth/login',null,'POST',{email:account,password});
    assert.equal(login.status,200);
    const token=users[role]=login.data.token;
    const results=[];
    for(const path of paths){
      const r=await request(path,token);
      const denied=path==='audit-logs'?role!=='SUPER_ADMIN':path==='users'&&!['SUPER_ADMIN','SALES_MANAGER','MASTER_DATA_ADMIN'].includes(role);
      const privateClient=path.startsWith('client-') && ['SALES_MANAGER','SALES_REPRESENTATIVE','SALES_EXECUTIVE'].includes(role);
      assert.equal(r.status,denied||privateClient?403:200,role+' '+path);
      results.push(r.status===200?(Array.isArray(r.data)?r.data.length:'OK'):r.status);
      if(role===roles[0] && path==='leaderboard') console.log('Leaderboard revenue',r.data.summary.total_revenue_achieved);
      if(role===roles[0] && path==='analytics') console.log('Analytics',JSON.stringify(r.data.monthly.slice(-1)));
    }
    for(const scope of ['reports','mail','hooks']){
      const w=await request('workspace?scope='+scope,token);
      assert.equal(w.status,scope==='hooks'&&role!=='SUPER_ADMIN'?403:200);
    }
    console.log(role,results.join(' '));
  }
  for(const path of paths) assert.equal((await request(path)).status,401,path);
  const admin=users.SUPER_ADMIN,rep=users.SALES_REPRESENTATIVE;
  const collections=paths.slice(0,paths.indexOf('analytics')).filter(p=>!['users','audit-logs'].includes(p));
  async function inventory(token){
    const records={};
    for(const path of collections){
      const r=await request(path,token);
      assert.equal(r.status,200,path);
      if(token===admin) assert.ok(r.data.length>0,path);
      records[path]=r.data.map(row=>row.id).sort();
      assert.ok(records[path].every(Boolean),path);
    }
    return records;
  }
  await inventory(admin);
  const before=await inventory(users.SALES_MANAGER);
  const payload={title:'QA Panduan Klinik',category:'Sales',type:'document',content:'Langkah uji',file:Buffer.from('%PDF-1.4\n%%EOF').toString('base64')};
  assert.equal((await request('knowledge',admin)).data.length,6);
  for(const role of roles.slice(2))assert.equal((await request('knowledge',users[role],'POST',payload)).status,403);
  for(const bad of [{file:'AAAA'},{url:'javascript:alert(1)'},{title:' '},{type:'faq',content:''}]){
    assert.equal((await request('knowledge',admin,'POST',{...payload,...bad})).status,400);
  }
  const manager=users.SALES_MANAGER;
  const created=await request('knowledge',manager,'POST',payload);
  assert.equal(created.status,201);
  assert.equal(created.data.file,undefined);
  const article='knowledge/'+created.data.id;
  assert.equal((await request('auth/logout',manager,'POST',{})).status,200);
  assert.equal((await request(article,manager)).status,401);
  const fresh=await request('auth/login',null,'POST',{email:'sales_manager@example.invalid',password});
  users.SALES_MANAGER=fresh.data.token;
  const after=await inventory(users.SALES_MANAGER);
  after.knowledge=after.knowledge.filter(id=>id!==created.data.id);
  assert.deepEqual(after,before);
  console.log('PASS cross-session inventory',collections.length);
  assert.equal((await request(article,users.SALES_MANAGER)).data.file,payload.file);
  assert.equal((await request(article,rep,'PATCH',{})).data.views,1);
  for(const method of ['PUT','DELETE'])assert.equal((await request(article,rep,method,payload)).status,403);
  assert.equal((await request(article,admin,'PUT',{...payload,content:'Revisi'})).status,200);
  assert.equal((await request(article,rep)).data.content,'Revisi');
  assert.equal((await request(article,admin,'DELETE')).status,200);
  assert.equal((await request(article,rep)).status,404);
  console.log('PASS knowledge roles, file, CRUD, logout and login');
  const reports='workspace?scope=reports',mail='workspace?scope=mail',hooks='workspace?scope=hooks';
  for(const path of [reports,mail,hooks])assert.equal((await request(path)).status,401);
  assert.equal((await request(mail,admin)).data.items.length,3);
  assert.equal((await request(hooks,admin)).data.items.length,1);
  assert.equal((await request(reports,admin)).data.items.length,1);
  assert.equal((await request(mail,rep)).data.items.length,0);
  const report={kind:'report',name:'QA Rekap',topic:'opportunities',frequency:'weekly'};
  const made=await request('workspace',users.SALES_MANAGER,'POST',report);
  assert.equal(made.status,201);
  assert.ok(made.data.nextRun);
  const saved='workspace/'+made.data.id;
  for(const method of ['GET','PUT','PATCH','DELETE']){
    assert.equal((await request(saved,rep,method,method==='GET'?undefined:report)).status,404);
  }
  const metrics=await request(saved,users.SALES_MANAGER,'PATCH',{action:'run'});
  assert.deepEqual(metrics.data.result,[]);
  const updated=await request(saved,users.SALES_MANAGER,'PUT',{...report,topic:'tasks',frequency:'manual'});
  assert.equal(updated.data.result,null);
  assert.equal(updated.data.nextRun,null);
  assert.equal((await request(saved,users.SALES_MANAGER,'PATCH',{action:'run'})).status,200);
  const history=saved+'?scope=history';
  assert.equal((await request(history,rep)).status,404);
  const archive=(await request(history,users.SALES_MANAGER)).data.runs;
  assert.deepEqual(archive.map(r=>r.topic),['tasks','opportunities']);
  assert.deepEqual(archive[1].result,[]);
  assert.equal((await request(saved,users.SALES_MANAGER,'DELETE')).status,200);
  assert.equal((await request(saved,users.SALES_MANAGER)).status,404);
  assert.equal(await db.reportRun.count({where:{itemId:made.data.id}}),0);
  console.log('PASS report history, ownership and cleanup');
  const hook={kind:'webhook',name:'QA Audit',topic:'knowledge.',destination:'https://crm.example.invalid/demo'};
  for(const role of roles.slice(1)){
    assert.equal((await request(hooks,users[role])).status,403);
    assert.equal((await request('workspace',users[role],'POST',hook)).status,403);
  }
  for(const destination of ['http://example.invalid','https://example.invalid/?token=test']){
    assert.equal((await request('workspace',admin,'POST',{...hook,destination})).status,400);
  }
  const hookPath='workspace/'+(await request('workspace',admin,'POST',hook)).data.id;
  const preview=(await request(hookPath,admin,'PATCH',{action:'preview'})).data.result;
  assert.ok(preview.length>0);
  assert.deepEqual(Object.keys(preview[0]).sort(),['action','createdAt','entityId','id']);
  assert.equal((await request(hookPath,admin,'DELETE')).status,200);
  const draft={kind:'draft',name:'QA LIS',content:'Panduan',destination:'qa@example.invalid'};
  const draftResult=(await request('workspace',rep,'POST',draft)).data;
  assert.equal((await request('workspace/'+draftResult.id,rep,'PATCH',{action:'send',confirm:true,version:draftResult.updatedAt})).status,503);
  assert.equal((await request(mail,rep)).data.items[0].status,'draft');
  assert.equal((await request('workspace/'+draftResult.id,admin)).status,404);
  assert.equal((await request('workspace/'+draftResult.id,rep,'DELETE')).status,200);
  console.log('PASS workspace ownership, report totals, preview, missing SMTP');
  const lead=await request('leads',rep,'POST',{name:'QA',company:'Uji CRM',value:0});
  assert.equal(lead.status,201);
  const ref='leads/'+lead.data.id;
  assert.equal((await request(ref,rep,'PUT',{value:900000})).status,200);
  assert.equal(Number((await request(ref,admin)).data.value),900000);
  assert.equal((await request(ref,rep,'DELETE')).status,403);
  assert.ok([200,204].includes((await request(ref,admin,'DELETE')).status));
  assert.equal((await request(ref,admin)).status,404);
  const contracts=(await request('contracts',admin)).data;
  const opps=(await request('opportunities',admin)).data;
  const quotes=(await request('quotations',admin)).data;
  assert.equal(contracts.reduce((sum,c)=>sum+Number(c.value),0),151000000);
  for(const c of contracts){
    const o=opps.find(o=>o.id===c.opportunityId);
    assert.equal(o.status,'WON');
    assert.equal(Number(c.value),Number(o.totalValue));
    assert.equal(Number(c.value),Number(quotes.find(q=>q.opportunityId===o.id).totalAmount));
  }
  console.log('PASS anonymous, CRUD lead, permissions, contracts and quotes');
  const stats=(await request('analytics',admin)).data;
  const funnel=stats.funnel;
  assert.equal(stats.monthly.length,12);
  assert.equal(stats.monthly.at(-1).target,300);
  assert.equal(stats.monthly.at(-1).revenue,151);
  assert.equal(stats.pipeline,174);
  assert.equal(stats.products.reduce((sum,r)=>sum+r.revenue,0),151);
  assert.equal(stats.bySource.reduce((sum,r)=>sum+r.converted,0),3);
  assert.equal((await request('analytics?months=2',admin)).status,400);
  const region=(await request('analytics?months=1&territory='+stats.territories[0].id,admin)).data;
  assert.equal(region.monthly.length,1);
  assert.equal(region.monthly[0].target,100);
  assert.equal(region.byRegion.length,1);
  assert.equal((await request('analytics?territory=empty',admin)).data.byTeam.length,0);
  console.log('PASS analytics metrics, period, region, empty data');
  assert.deepEqual(funnel.map(x=>x.count),[9,1,2,2,3]);
  const board=(await request('leaderboard',admin)).data;
  assert.equal(board.summary.total_revenue_achieved,151000000);
  assert.deepEqual(board.entries.map(x=>x.actual_revenue),[85000000,48000000,18000000]);
  const best=board.entries[0];
  const quotaPath='performance-targets/'+best.targetId;
  assert.equal((await request(quotaPath,rep,'PUT',{target:1})).status,403);
  assert.equal((await request(quotaPath,users.SALES_MANAGER,'PUT',{target:120000000})).status,403);
  assert.equal((await request(quotaPath,admin,'PUT',{target:120000000})).status,200);
  assert.equal((await request('leaderboard',admin)).data.entries[0].quota,120000000);
  assert.equal((await request('analytics',users.SALES_MANAGER)).data.monthly.at(-1).target,0);
  assert.deepEqual((await request('leaderboard',rep)).data.entries,[]);
  const personal=(await request('analytics',rep)).data;
  assert.equal(personal.monthly.at(-1).target,0);
  assert.equal(personal.pipeline,0);
  assert.deepEqual(personal.products,[]);
  assert.equal((await request(quotaPath,admin,'PUT',{target:100000000})).status,200);
  const next={salesRepId:best.employee_id,period:'2099-01-01',target:25000000};
  assert.equal((await request('performance-targets',rep,'POST',next)).status,403);
  const extra=await request('performance-targets',admin,'POST',next);
  assert.equal(extra.status,201);
  assert.equal((await request('leaderboard?period=2099-01',admin)).data.entries.find(e=>e.employee_id===best.employee_id).quota,25000000);
  assert.equal((await request('leaderboard?period=2099-13',rep)).status,400);
  assert.equal((await request('performance-targets/'+extra.data.id,admin,'DELETE')).status,200);
  console.log('PASS KPI roles, periods, quota sync');
  const fields={namaLengkap:'QA Sales',divisi:'Sales & Marketing',alamat:'Dummy'};
  const employee=await request('employees',admin,'POST',fields);
  assert.equal(employee.status,201);
  const path='employees/'+employee.data.id;
  for(const role of roles.slice(1)){
    const token=users[role];
    const detail=await request(path,token);
    assert.equal(detail.status,role==='MASTER_DATA_ADMIN'?200:404);
    for(const row of [...(await request('employees',token)).data,...(detail.status===200?[detail.data]:[])]){
      assert.deepEqual(Object.keys(row).sort(),['divisi','emailKantor','id','jabatan','namaLengkap']);
    }
    for(const method of ['POST','PUT','DELETE']){
      assert.equal((await request(method==='POST'?'employees':path,token,method,fields)).status,403);
    }
  }
  assert.equal((await request(path,admin,'PUT',{jabatan:'Supervisor'})).data.jabatan,'Supervisor');
  assert.equal((await request(path,admin)).data.alamat,'Dummy');
  assert.equal((await request(path,admin,'DELETE')).status,200);
  console.log('PASS employees, leaderboard and funnel');
  const quotation=await request('quotations',rep,'POST',{clientName:'QA',items:[{productName:'SKU QA',quantity:2,unitPrice:100000,discountPercent:10}],additionalDiscountPercent:5});
  assert.equal(quotation.status,201);
  assert.equal(Number(quotation.data.totalAmount),171000);
  const d='discount-approvals/DEMO-U1-discountApprovalRequest-3';
  assert.equal((await request(d,rep,'PUT',{action:'approve'})).status,403);
  assert.equal((await request(d,users.SALES_MANAGER,'PUT',{action:'approve'})).status,403);
  assert.equal((await request(d,admin,'PUT',{action:'approve'})).data.status,'APPROVED');
  const boss=await db.user.findUniqueOrThrow({where:{email:'sales_manager@example.invalid'}});
  await db.user.update({where:{email:'sales_representative@example.invalid'},data:{managerId:boss.id}});
  assert.equal((await request(d,admin,'PUT',{action:'approve'})).status,400);
  const check=await request('tasks/DEMO-U1-task-field',admin,'POST',{lat:-6.2,lng:106.82,accuracy:10});
  assert.ok(check.data.checkInAt);
  const demo=await request('demos',rep,'POST',{title:'QA LIS',date:new Date().toISOString()});
  assert.equal(demo.status,201);
  const l=await request('leads',rep,'POST',{name:'QA',company:'Demo Clinic',value:5000000});
  const calls=await Promise.all([1,2].map(()=>request('leads/'+l.data.id,rep,'POST',{})));
  assert.deepEqual(calls.map(r=>r.status).sort(),[201,409]);
  assert.equal(calls.find(r=>r.status===201).data.status,'OPEN');
  assert.equal((await request('leads/'+l.data.id,admin)).data.status,'QUALIFIED');
  {
    assert.equal(await db.opportunity.count({where:{leadId:l.data.id}}),1);
    const commissions=(await request('commissions',admin)).data;
    assert.equal(commissions.reduce((sum,c)=>sum+Number(c.totalCommission),0),151000000*0.02);
    for(const c of commissions) assert.equal(Number(c.totalCommission),Number(c.baseCommission)+Number(c.bonuses));
    const opportunityId=calls.find(r=>r.status===201).data.id;
    const item={productName:'Reagen',quantity:2,unitPrice:100000,discountPercent:10};
    const payload={clientName:'Demo Clinic',quoteNumber:'QA-FLOW-04',opportunityId,items:[item],additionalDiscountPercent:5};
    const created=await request('quotations',rep,'POST',payload);
    assert.equal(created.status,201);
    const path='quotations/'+created.data.id;
    for(const change of [{additionalDiscountPercent:110},{additionalDiscountPercent:'abc'},
      ...[{quantity:0},{quantity:1.5},{discountPercent:-1},{discountPercent:101},{unitPrice:-1}].map(delta=>({items:[{...item,...delta}]}))]){
      assert.equal((await request('quotations',rep,'POST',{...payload,...change})).status,400);
      assert.equal((await request(path,rep,'PUT',change)).status,400);
    }
    // 10% per item followed by 5% on the quote is 14.5%, requiring manager approval.
    assert.equal(created.data.peakDiscount,14.5);
    assert.equal((await request(path,rep,'PUT',{status:'SENT'})).status,409);
    const pending=await request(path,rep,'PUT',{action:'requestDiscount',version:created.data.updatedAt,hpp:100000,reason:'QA approval'});
    assert.equal(pending.status,200);
    assert.equal((await request('discount-approvals/'+pending.data.discountApprovalId,users.SALES_MANAGER,'PUT',{action:'approve'})).status,200);
    const sent=await request(path,rep,'PUT',{status:'SENT'});
    assert.equal(sent.status,200);
    assert.equal(Number(sent.data.totalAmount),171000);
    assert.equal(sent.data.opportunityId,opportunityId);
    assert.equal((await request(path,admin,'PUT',{status:'APPROVED'})).data.status,'APPROVED');
    const won=await request('opportunities/'+opportunityId,rep,'PUT',{stage:'CLOSED_WON',closeReason:'PO diterima',totalValue:171000});
    assert.equal(won.data.status,'WON');
    const contract={contractNumber:'QA-04',clientName:'Demo Clinic',company:'Demo Clinic',opportunityId,
      startDate:'2027-01-01',endDate:'2027-12-31',value:171000};
    const result=await request('contracts',admin,'POST',contract);
    assert.equal(result.status,201);
    const contractPath='contracts/'+result.data.id;
    for(const change of [{value:-1},{endDate:'2026-12-01'},{startDate:'bad'}]){
      assert.equal((await request('contracts',admin,'POST',{...contract,...change})).status,400);
      assert.equal((await request(contractPath,admin,'PUT',change)).status,400);
    }
    const saved=(await request(contractPath,rep)).data;
    assert.equal(saved.opportunityId,opportunityId);
    assert.equal(Number(saved.value),Number(won.data.totalValue));
    console.log('PASS lead to contract, price validation, dates and demo commissions');
  }
  // Retain the linked records for the filtered CSV test in this disposable database.
  console.log('PASS CPQ, manager discount, duplicate decision, GPS, demo, conversion');
}
async function ui(){
  const browser=await chromium.launch({headless:true,channel:'chrome'});
  try {
    const page=await browser.newPage({viewport:{width:1440,height:960},serviceWorkers:'block'});
    await page.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
    let errors=[],calls=[];
    page.on('pageerror',e=>errors.push(e.message.slice(0,100)));
    page.on('response',r=>{if(r.url().startsWith(base+'/api/')) calls.push(r.status()+':'+r.url().split('/api/')[1].split('?')[0])});
    page.setDefaultTimeout(20000);
    await page.goto(base);
    await page.locator('input[type=email]').fill(email);
    await page.locator('input[type=password]').fill(password);
    await page.getByRole('button',{name:'Masuk',exact:true}).click();
    const go=name=>page.locator('nav').getByText(name,{exact:true}).first().click();
    await page.locator('nav').first().waitFor();
    const menu=[...fs.readFileSync('src/app/config/menuConfig.ts','utf8').matchAll(/\{ id: '([^']+)', name: '([^']+)'/g)];
    assert.equal(menu.length,24);
    const {checkNavigation,checkMobile}=require('./access.cjs');
    for(const role of roles.slice(1)){
      const p=await browser.newPage({viewport:{width:1440,height:960},serviceWorkers:'block'});
      p.setDefaultTimeout(6500);
      await p.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
      await p.goto(base);
      await p.locator('input[type=email]').fill(role.toLowerCase()+'@example.invalid');
      await p.locator('input[type=password]').fill(password);
      await p.getByRole('button',{name:'Masuk',exact:true}).click();
      await checkNavigation(p,role);
      if(role==='SALES_MANAGER')await checkMobile(p);
      await p.close();
    }
    await page.bringToFront();
    let failures=0;
    for(const [,id,name] of menu){
      errors=[];calls=[];
      try{
        if(id==='kpi-tracker')await go('KPI');
        if(id==='field-sales-mode')await go('Mobile / Sales Lapangan');
        await go(name);
        await page.locator('main').getByText('Loading component...', {exact:true}).waitFor({state:'hidden'});
        await page.waitForFunction(()=> (document.querySelector('main')?.innerText.trim().length || 0) >= 15 && !document.querySelector('main').innerText.includes('Loading component...'));
        await page.waitForTimeout(650);
        if(id==='quotations'){
          const search=page.getByPlaceholder(/Search by quote number/);
          await search.fill('QA-FLOW-04');
          await page.locator('tbody tr').filter({hasText:'QA-FLOW-04'}).first().waitFor();
          const button=page.getByRole('button',{name:'Export Report'});
          const [download]=await Promise.all([page.waitForEvent('download'),button.click()]);
          const rows=fs.readFileSync(await download.path(),'utf8').trim().split(/\r?\n/);
          assert.equal(rows.length,2);
          assert.match(rows[1],/^QA-FLOW-04,Demo Clinic,,171000,approved,/i);
          await search.fill('qa-empty-04');
          assert.ok(await button.isDisabled());
          await search.fill('');
          console.log('PASS filtered CSV and empty export');
        }
        if(id==='kpi-tracker'||id==='kpi-ai-enhanced'){
          await page.locator('main').getByText('Rp 85.000.000',{exact:true}).first().waitFor();
          if(id==='kpi-ai-enhanced'){
            const row=page.locator('main tbody tr').first();
            await row.locator('input').fill('110000000');
            await row.getByRole('button',{name:'Simpan'}).click();
            await row.getByText('Rp 110.000.000',{exact:true}).waitFor();
            await row.locator('input').fill('100000000');
            await row.getByRole('button',{name:'Simpan'}).click();
            await row.getByText('Rp 100.000.000',{exact:true}).waitFor();
          }
          assert.equal(await page.getByText('Buka simulasi lokal').count(),0);
        }
        if(id==='tasks'){
          assert.equal(await page.getByRole('tab',{name:/Calendar/}).count(),0);
          assert.equal(await page.locator('main [role=tab]').count(),3);
        }
        if(['integration-hub','custom-reports','email-hub'].includes(id)){
          const cfg={'integration-hub':['Webhook','Pratinjau'],'custom-reports':['Laporan','Jalankan'],'email-hub':['Draf','Detail']}[id];
          const dialog=page.getByRole('dialog');
          const title='QA '+id;
          await page.getByRole('button',{name:'Tambah '+cfg[0]}).click();
          await dialog.getByLabel(id==='email-hub'?'Subjek':'Nama',{exact:true}).fill(title);
          if(id==='email-hub')await dialog.getByLabel('Isi pesan').fill('Isi uji QA');
          if(id==='integration-hub')await dialog.getByLabel('URL HTTPS tanpa token').fill('https://crm.example.invalid/test');
          await dialog.getByRole('button',{name:'Simpan'}).click();
          const card=page.locator('main article').filter({hasText:title});
          await card.waitFor();
          await page.reload();
          await go(name);
          await card.getByRole('button',{name:cfg[1],exact:true}).click();
          await dialog.waitFor();
          if(id==='email-hub')assert.ok((await dialog.innerText()).includes('Isi uji QA'));
          else{
            const [download]=await Promise.all([page.waitForEvent('download'),dialog.getByRole('button',{name:/Unduh/}).click()]);
            assert.ok(download.suggestedFilename().endsWith(id==='custom-reports'?'.csv':'.json'));
          }
          if(id==='custom-reports'){
            await dialog.getByText(/Riwayat laporan · 1/).click();
            const [file]=await Promise.all([page.waitForEvent('download'),dialog.getByRole('button',{name:'CSV',exact:true}).click()]);
            assert.ok(fs.readFileSync(await file.path(),'utf8').includes('WON,4,151171000'));
          }
          await dialog.getByRole('button',{name:'Close',exact:true}).click();
          await dialog.waitFor({state:'hidden'});
          page.once('dialog',d=>d.accept());
          await card.getByRole('button',{name:'Hapus'}).click();
          await card.waitFor({state:'hidden'});
          console.log('PASS reload and actions',id);
        }
        if(id==='analytics'){
          const period=page.getByLabel('Periode',{exact:true});
          await period.selectOption('3');
          await page.getByText('Revenue vs Target — 3 Bulan',{exact:true}).waitFor();
        }
        if(id==='knowledge-base'){
          await page.getByRole('button',{name:'Tambah konten'}).click();
          const dialog=page.getByRole('dialog');
          await dialog.getByLabel('Judul').fill('Panduan QA');
          await dialog.getByLabel('Isi',{exact:true}).fill('Verifikasi isi tersimpan');
          await dialog.getByRole('button',{name:'Simpan'}).click();
          await page.getByText('Panduan QA',{exact:true}).waitFor();
          await page.reload();
          await go(name);
          await page.route('**/api/knowledge/*',async route=>{
            if(route.request().method()==='PATCH')await new Promise(resolve=>setTimeout(resolve,800));
            await route.continue();
          });
          await page.getByText('Panduan QA',{exact:true}).click();
          await dialog.getByText('Verifikasi isi tersimpan',{exact:true}).waitFor();
          await page.keyboard.press('Escape');
          await dialog.waitFor({state:'hidden'});
        }
        const text=await page.locator('main').innerText();
        const main=page.locator('main');
        const search=main.locator('input[placeholder^="Cari" i]:visible,input[placeholder^="Search" i]:visible').first();
        if(await search.count()){
          await search.fill('zzqanonexistent9');
          await page.waitForTimeout(320);
          const filtered=await main.innerText();
          if(id==='knowledge-base'){
            assert.ok(filtered.includes('Tidak ada konten yang cocok.'));
            assert.ok(!filtered.includes('Sales Playbook'));
            await search.fill('  pLaYbOoK  ');
            await main.getByText('[DEMO] Sales Playbook Klinik',{exact:true}).waitFor({timeout:2500});
            assert.ok(!(await main.innerText()).includes('Demo Best Practices'));
            await search.fill('Training');
            await main.getByText('2 konten ditemukan',{exact:true}).waitFor({timeout:2500});
          }
          await search.fill('');
          console.log('SEARCH',id,filtered!==text?'changed':'unchanged');
        }
        const tabs=main.locator('[role=tablist]:visible').first().locator('[role=tab]:visible:not([disabled])');
        const n=await tabs.count();
        if(n>1){
          let selected=0;
          for(let k=1;k<n;k++){
            await tabs.nth(k).click({timeout:2200});
            await page.waitForTimeout(230);
            if(id==='knowledge-base' && k<=3){
              await search.fill(['','Klinik Awan','Practices','pelanggan'][k]);
              await main.getByText('1 konten ditemukan',{exact:true}).waitFor({timeout:2500});
              await search.fill('');
            }
            if(await tabs.nth(k).getAttribute('aria-selected')==='true')selected++;
            if((await main.innerText()).includes('Gagal menampilkan halaman ini'))throw Error('Tab error boundary');
          }
          console.log('TABS',id,selected,'/',n-1);
        }
        if(text.length<15||/Gagal menampilkan halaman ini/.test(text))errors.push('Empty or error boundary');
        console.log('UI',id,errors.length?'FAIL':'OK',text.replace(/\s+/g,' ').slice(0,58),/DEMO|Lintang Aruna|Telaga Jingga/.test(text)?'DEMO':'-', [...new Set(calls)].join(','),errors.join(' '));
        if(errors.length)failures++;
      }catch(e){failures++;console.log('UI',id,'FAIL',e.message.slice(0,120))}
    }
    console.log('Navigation failures',failures);
    if(failures) process.exitCode=1;
  } finally{await browser.close()}
}
(async()=>{try{await api()}catch(e){console.error(e);process.exitCode=1}await ui()})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>db.$disconnect());
