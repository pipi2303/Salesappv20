const assert = require('node:assert/strict');
const { PrismaClient } = require('@prisma/client');
const db = new PrismaClient();
const base = 'http://127.0.0.1:39872';
const password = 'LocalOnly923';
const adminEmail = 'qa@example.invalid';
async function request(token, method, path, data, expected = 200) {
  const res = await fetch(base + '/api/' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify(data),
  });
  const body = await res.json();
  assert.ok(
    [expected].flat().includes(res.status),
    method + ' ' + path + ' returned ' + res.status + ' ' + (body.error || ''),
  );
  return body.data;
}
const login = (email, passwordValue = password) =>
  request(null, "POST", "auth/login", { email, password: passwordValue });
async function run() {
  assert.equal(process.env.DEMO_TARGET,'local');
  assert.equal(new URL(process.env.DATABASE_URL).hostname,'127.0.0.1');
  const examples=await db.discountApprovalRequest.findMany({where:{id:{startsWith:'DEMO-U1-'}}});
  assert.equal(examples.length,2);
  for(const row of examples){
    const originalCost=Number(row.originalPrice)*(1-Number(row.originalMargin)/100);
    const expected=100*(1-originalCost/Number(row.finalPrice));
    assert.equal(Number(row.proposedMargin),Number(expected.toFixed(2)));
  }
  console.log('PASS fixed cost across both demo discounts');
  const root=(await login(adminEmail)).token;
  async function account(role,managerId){
    const email=role.toLowerCase()+'@example.invalid';
    await request(root,'POST','users',{name:role,email,role,password,managerId},201);
    return (await login(email)).token;
  }
  const manager=await account('SALES_MANAGER');
  const boss=await db.user.findUniqueOrThrow({where:{email:'sales_manager@example.invalid'}});
  const sales=await account('SALES_REPRESENTATIVE',boss.id);
  const post=(path,data)=>request(sales,'POST',path,data,201);
  const report=()=>request(root,'GET','analytics');
  const before=await report();
  const product=await db.product.findFirstOrThrow({where:{name:{contains:'Lab Terpadu'}}});
  const price=Number(product.price), net=72250000;
  assert.equal(price,85000000);
  const company='Klinik UAT Delapan',name='Tim Pengadaan';
  const lead=await post('leads',{company,name,value:price});
  const client=await post('clients',{namaEntitas:company,kategoriClient:'Klinik'});
  const opp=await post('leads/'+lead.id,{});
  assert.equal(opp.leadId,lead.id);
  assert.equal(opp.clientName,client.namaEntitas);
  await request(sales,'POST','leads/'+lead.id,{},409);
  console.log('PASS lead, client, conversion and duplicate control');
  const link={clientId:client.id,clientName:company,opportunityId:opp.id};
  const item={productId:product.id,productName:product.name,quantity:1,unitPrice:price};
  const foreign=await db.opportunity.findFirstOrThrow({where:{id:{startsWith:'DEMO-U1-'},status:'OPEN'}});
  await request(sales,'POST','quotations',{...link,opportunityId:foreign.id,items:[item]},403);
  const quote=await post('quotations',{...link,items:[item],additionalDiscountPercent:15});
  assert.equal(Number(quote.totalAmount),net);
  const change=(q,data,code=200)=>request(sales,'PUT','quotations/'+q.id,data,code);
  const submit=(q,code=200)=>change(q,{action:'requestDiscount',version:q.updatedAt,hpp:42500000,reason:'UAT',opportunityId:opp.id},code);
  await request(sales,'POST','quotations',{...link,items:[item],additionalDiscountPercent:15,status:'SENT'},409);
  await change(quote,{status:'SENT'},409);
  await change(quote,{status:'APPROVED'},409);
  const pending=await submit(quote);
  assert.equal(pending.discountApproval.status,'PENDING');
  await submit(quote,409);
  await change(quote,{status:'SENT'},409);
  await change(quote,{additionalDiscountPercent:8},409);
  await request(sales,'PUT','opportunities/'+opp.id,{stage:'CLOSED_WON',closeReason:'UAT'},409);
  const decide=(token,status)=>request(token,'PUT','discount-approvals/'+pending.discountApprovalId,{action:'approve'},status);
  await decide(sales,403);
  const approved=await decide(manager,200);
  assert.equal(approved.opportunityId,opp.id);
  assert.equal(approved.status,'APPROVED');
  assert.equal(Number(approved.finalPrice),net);
  await decide(manager,400);
  console.log('PASS quote, 15% discount, sales denied, manager approval, repeat blocked');
  const stacked=await post('quotations',{clientName:company,items:[{...item,discountPercent:10}],additionalDiscountPercent:10});
  assert.equal(stacked.peakDiscount,19);
  await change(stacked,{status:'SENT'},409);
  const second=await submit(stacked);
  assert.equal(second.opportunityId,opp.id);
  await request(manager,'PUT','discount-approvals/'+second.discountApprovalId,{action:'reject'});
  await change(second,{status:'SENT'},409);
  const revised=await change(second,{additionalDiscountPercent:15});
  const escalated=await submit(revised);
  const escalate=(token,code)=>request(token,'PUT','discount-approvals/'+escalated.discountApprovalId,{action:'approve'},code);
  assert.equal((await escalate(manager,200)).status,'PENDING');
  await escalate(manager,403);
  await change(escalated,{status:'SENT'},409);
  await escalate(root,200);
  const changed=await change(escalated,{additionalDiscountPercent:12});
  assert.equal(changed.discountApprovalId,null);
  await change(changed,{status:'SENT'},409);
  console.log('PASS stacked discount, rejection, escalation, revised approval invalidation');
  const update=(status)=>request(sales,'PUT','quotations/'+quote.id,{status});
  await update('SENT');
  const signed=await update('APPROVED');
  assert.equal(Number(signed.totalAmount),net);
  await request(sales,'PUT','opportunities/'+opp.id,{totalValue:price},409);
  const win=await request(sales,'PUT','opportunities/'+opp.id,{stage:'CLOSED_WON',closeReason:'UAT'});
  assert.equal(Number(win.totalValue),net);
  assert.equal(Number(win.products[0].totalPrice),net);
  assert.equal(win.status,'WON');
  const contract={...link,company,contractNumber:'UAT-08',product:product.name,value:net,status:'ACTIVE',
    startDate:'2026-12-01',endDate:'2027-12-01'};
  await request(sales,'POST','contracts',{...contract,endDate:'2025-12-01'},400);
  await request(sales,'POST','contracts',{...contract,value:price},409);
  const active=await post('contracts',contract);
  await request(sales,'PUT','contracts/'+active.id,{value:price},409);
  const rep=await db.salesRep.create({data:{name:'QA',role:'Sales Representative',email:'sales_representative@example.invalid'}});
  const pay=await request(manager,'POST','commissions',{salesRepId:rep.id,period:'2032-01-01',baseCommission:100,bonuses:15,totalCommission:999},201);
  assert.equal(Number(pay.totalCommission),115);
  assert.equal(Number((await request(manager,'PUT','commissions/'+pay.id,{bonuses:25})).totalCommission),125);
  console.log('PASS contract mismatch controls, commission and bonus totals');
  for(const record of [active,signed]){
    assert.equal(record.opportunityId,opp.id);
    assert.equal(record.clientId,client.id);
  }
  assert.equal(Number(active.value),Number(win.totalValue));
  const after=await report();
  for(const key of ['monthly','byTeam','byRegion','products']){
    const sum=r=>r[key].reduce((n,x)=>n+x.revenue,0);
    assert.equal(Math.round((sum(after)-sum(before))*1e6),net,key);
  }
  console.log('PASS won, contract, monthly/team/region/product revenue +72250000');
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>db.$disconnect());
