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
  const paths='leads opportunities clients employees products distributors stores tasks territories sales-reps contracts quotations discount-approvals commissions performance-targets users audit-logs demos analytics leaderboard client-contacts?clientId=DEMO-U1-client-0 client-communications?clientId=DEMO-U1-client-0 client-intelligence/DEMO-U1-client-0'.split(' ');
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
      results.push(r.status===200?(Array.isArray(r.data)?r.data.length:'OK'):r.status);
      if(role===roles[0] && path==='leaderboard') console.log('Leaderboard revenue',r.data.summary.total_revenue_achieved);
      if(role===roles[0] && path==='analytics') console.log('Analytics',JSON.stringify(r.data.monthly.slice(-1)));
    }
    console.log(role,results.join(' '));
  }
  for(const path of paths) assert.equal((await request(path)).status,401,path);
  const admin=users.SUPER_ADMIN,rep=users.SALES_REPRESENTATIVE;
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
  const funnel=(await request('analytics',admin)).data.funnel;
  assert.deepEqual(funnel.map(x=>x.count),[9,1,2,2,3]);
  const board=(await request('leaderboard',admin)).data;
  assert.equal(board.summary.total_revenue_achieved,151000000);
  assert.deepEqual(board.entries.map(x=>x.actual_revenue),[85000000,48000000,18000000]);
  const fields={namaLengkap:'QA Sales',divisi:'Sales & Marketing',alamat:'Dummy'};
  const employee=await request('employees',admin,'POST',fields);
  assert.equal(employee.status,201);
  const path='employees/'+employee.data.id;
  for(const role of roles.slice(1)){
    const token=users[role];
    for(const row of [...(await request('employees',token)).data,(await request(path,token)).data]){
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
  assert.equal((await request(d,users.SALES_MANAGER,'PUT',{action:'approve'})).data.status,'APPROVED');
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
  assert.equal(await db.opportunity.count({where:{leadId:l.data.id}}),1);
  await db.opportunity.deleteMany({where:{leadId:l.data.id}});
  await db.lead.delete({where:{id:l.data.id}});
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
    page.setDefaultTimeout(4200);
    await page.goto(base);
    await page.locator('input[type=email]').fill(email);
    await page.locator('input[type=password]').fill(password);
    await page.getByRole('button',{name:'Masuk',exact:true}).click();
    const go=name=>page.locator('nav').getByText(name,{exact:true}).first().click();
    await page.locator('nav').first().waitFor();
    const menu=[...fs.readFileSync('src/app/config/menuConfig.ts','utf8').matchAll(/\{ id: '([^']+)', name: '([^']+)'/g)];
    assert.equal(menu.length,24);
    let failures=0;
    for(const [,id,name] of menu){
      errors=[];calls=[];
      try{
        if(id==='kpi-tracker')await go('KPI');
        if(id==='field-sales-mode')await go('Mobile / Sales Lapangan');
        await go(name);
        await page.waitForTimeout(650);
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
            await main.getByText('Sales Playbook 2024',{exact:true}).waitFor({timeout:2500});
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
              await search.fill(['','Enterprise','Practices','Customer'][k]);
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
