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
  async function account(role){
    const email=role.toLowerCase()+'@example.invalid';
    await request(root,'POST','users',{name:role,email,role,password},201);
    return (await login(email)).token;
  }
  const sales=await account('SALES_REPRESENTATIVE');
  const manager=await account('SALES_MANAGER');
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
  const quote=await post('quotations',{...link,items:[item],additionalDiscountPercent:15});
  assert.equal(Number(quote.totalAmount),net);
  const discount=await post('discount-approvals',{opportunityId:opp.id,clientName:company,productName:product.name,originalPrice:price,
    discountPercent:15,originalMargin:50,proposedMargin:41.18,reason:'UAT '+quote.quoteNumber});
  assert.equal(discount.status,'PENDING');
  const decide=(token,status)=>request(token,'PUT','discount-approvals/'+discount.id,{action:'approve'},status);
  await decide(sales,403);
  const approved=await decide(manager,200);
  assert.equal(approved.opportunityId,opp.id);
  assert.equal(approved.status,'APPROVED');
  assert.equal(Number(approved.finalPrice),net);
  await decide(manager,400);
  console.log('PASS quote, 15% discount, sales denied, manager approval, repeat blocked');
  const update=(status)=>request(sales,'PUT','quotations/'+quote.id,{status});
  await update('SENT');
  const signed=await update('APPROVED');
  assert.equal(Number(signed.totalAmount),net);
  const win=await request(sales,'PUT','opportunities/'+opp.id,{stage:'CLOSED_WON',closeReason:'UAT',
    totalValue:net,products:[{...item,unitPrice:net,totalPrice:net}]});
  assert.equal(win.status,'WON');
  const contract={...link,company,contractNumber:'UAT-08',product:product.name,value:net,status:'ACTIVE',
    startDate:'2026-12-01',endDate:'2027-12-01'};
  await request(sales,'POST','contracts',{...contract,endDate:'2025-12-01'},400);
  const active=await post('contracts',contract);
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
