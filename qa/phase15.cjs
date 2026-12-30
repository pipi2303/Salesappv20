// Only for a new local QA database. No real employee records or outbound messages.
const assert = require('node:assert/strict');
const password = 'LocalOnly923';
async function api(token, path, body, status=200, method=body?'POST':'GET') {
  const response = await fetch('http://127.0.0.1:39872/api/'+path, {
    method, headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
    body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(30000)
  });
  assert.equal(response.status,status,method+' '+path+' HTTP '+response.status);
  return (await response.json()).data;
}
async function run(){
  assert.equal(process.env.DEMO_TARGET,'local');
  assert.equal(new URL(process.env.DATABASE_URL).hostname,'127.0.0.1');
  const login=async email=>(await api(null,'auth/login',{email,password})).token;
  const root=await login('qa@example.invalid');
  const put=(token,path,data,status)=>api(token,path,data,status,'PUT');
  assert.equal((await api(root,'users')).length,1);
  const team=[];
  for(const [name,role] of [['North','SALES_MANAGER'],['South','SALES_MANAGER'],['Alex','SALES_EXECUTIVE'],['Budi','SALES_REPRESENTATIVE'],['Data','MASTER_DATA_ADMIN']]){
    const email=name.toLowerCase()+'@example.invalid';
    const user=await api(root,'users',{name,role,email,password},201);
    const staff=await api(root,'employees',{namaLengkap:name,emailKantor:email,jabatan:role,divisi:'Sales',namaAtasan:name==='Alex'?'North':name==='Budi'?'South':null},201);
    assert.equal(staff.emailKantor,user.email);
    team.push({...user,token:await login(email)});
  }
  const [north,south,a,b,master]=team;
  const sales=await api(master.token,'sales-reps',{name:a.name,email:a.email,role:a.role},201);
  const area=await api(north.token,'territories',{name:'Area A',region:'Test',assignedTo:a.email},201);
  const lead=await api(a.token,'leads',{name:'Test',company:'Test',value:100,territoryId:area.id},201);
  const link='leads/'+lead.id;
  await api(b.token,link,undefined,404);
  await api(south.token,link);
  await put(north.token,'territories/'+area.id,{assignedTo:b.email});
  await api(a.token,link,undefined,404);
  await api(b.token,link);
  console.log('PASS directory, both managers have global scope, territory transfer');
  const request=await api(a.token,'discount-approvals',{clientName:'QA',productName:'QA',originalPrice:100,discountPercent:25,reason:'QA',originalMargin:40,proposedMargin:20},201);
  const approve=token=>put(token,'discount-approvals/'+request.id,{action:'approve'});
  assert.equal((await approve(north.token)).status,'PENDING');
  assert.equal((await approve(root)).status,'APPROVED');
  const data={salesRepId:sales.id,period:'2027-01-01',baseCommission:100,bonuses:20};
  await api(north.token,'commissions',{...data,status:'PAID'},400);
  const pay=await api(north.token,'commissions',data,201);
  const path='commissions/'+pay.id;
  assert.equal(Number((await api(a.token,path)).totalCommission),120);
  for(const actor of [master,b])await api(actor.token,path,undefined,404);
  await put(a.token,path,{status:'APPROVED'},403);
  await put(north.token,path,{status:'PAID'},400);
  await put(north.token,path,{paymentDate:'2027-01-01'},400);
  await put(north.token,path,{status:'APPROVED'});
  await put(north.token,path,{bonuses:1},409);
  await put(north.token,path,{status:'PAID',paymentDate:'2027-02-30'},400);
  const paid=await put(north.token,path,{status:'PAID',paymentDate:'2027-01-31'});
  assert.equal(paid.status,'PAID');
  assert.equal(Number(paid.totalCommission),120);
  await put(north.token,path,{status:'PENDING'},400);
  console.log('PASS discount escalation and commission privacy, approval, date, payment and reversal control');
}
run().catch(e=>{console.error(e);process.exitCode=1});
