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
    const user=await api(root,'users',{name,role,email,password,managerId:name==='Alex'?team[0].id:name==='Budi'?team[1].id:null},201);
    const staff=await api(root,'employees',{namaLengkap:name,emailKantor:email,jabatan:role,divisi:'Sales',namaAtasan:name==='Alex'?'North':name==='Budi'?'South':null},201);
    assert.equal(staff.emailKantor,user.email);
    team.push({...user,token:await login(email)});
  }
  const [north,south,a,b,master]=team;
  const sales=await api(master.token,'sales-reps',{name:a.name,email:a.email,role:a.role},201);
  const area=await api(north.token,'territories',{name:'Area A',region:'Test',assignedTo:a.email},201);
  const month=new Date(Date.now()+7*3600000).toISOString().slice(0,7);
  const period=month+'-01';
  const quota={period,target:100000000,salesRepId:sales.id};
  const region={period,target:20000000,territoryId:area.id};
  const targets='performance-targets';
  await api(north.token,targets,{...quota,period:month+'-28'},400);
  await api(south.token,targets,quota,403);
  await api(master.token,targets,quota,403);
  await api(a.token,targets,region,403);
  const regional=await api(master.token,targets,region,201);
  await put(a.token,targets+'/'+regional.id,{target:1},403);
  await put(master.token,targets+'/'+regional.id,{target:30000000});
  assert.equal((await api(north.token,'analytics?territory='+area.id)).monthly.at(-1).target,30);
  const individual=await api(north.token,targets,quota,201);
  await put(south.token,targets+'/'+individual.id,{target:1},403);
  for(const [token,expected] of [[root,100],[north.token,100],[a.token,100],[south.token,0],[b.token,0],[master.token,0]]){
    const board=await api(token,'leaderboard?period='+month);
    assert.equal(board.entries.reduce((sum,e)=>sum+e.quota,0),expected*1000000);
    assert.equal((await api(token,'analytics')).monthly.at(-1).target,expected);
  }
  const boss=await api(root,'sales-reps',{name:north.name,email:north.email,role:north.role},201);
  const personal={period,salesRepId:boss.id,baseCommission:50000};
  await api(north.token,'commissions',personal,403);
  const mine='commissions/'+(await api(root,'commissions',personal,201)).id;
  await api(north.token,mine);
  await put(north.token,mine,{status:'APPROVED'},404);
  await put(root,mine,{status:'APPROVED'});
  await put(north.token,mine,{status:'PAID'},404);
  await api(north.token,mine,undefined,404,'DELETE');
  console.log('PASS five-role dashboard, KPI, territory and manager payroll separation');
  const lead=await api(a.token,'leads',{name:'Test',company:'Test',value:100,territoryId:area.id},201);
  const task=await api(north.token,'tasks',{title:'Tugas tim',ownerId:a.id},201);
  await api(south.token,'tasks/'+task.id,undefined,404);
  await put(south.token,'tasks/'+task.id,{title:'Di luar tim'},403);
  await api(south.token,'tasks',{title:'Di luar tim',ownerId:a.id},403);
  assert.equal((await api(north.token,'tasks')).length,1);
  assert.equal((await api(south.token,'tasks')).length,0);
  const report=await api(north.token,'workspace',{kind:'report',topic:'tasks',name:'Tim'},201);
  const runReport=()=>api(north.token,'workspace/'+report.id,{action:'run'},200,'PATCH');
  assert.equal((await runReport()).result[0].count,1);
  assert.equal((await api(north.token,'analytics')).funnel[0].count,1);
  assert.equal((await api(south.token,'analytics')).funnel[0].count,0);
  const link='leads/'+lead.id;
  await api(b.token,link,undefined,404);
  await api(south.token,link,undefined,404);
  await api(north.token,link);
  assert.deepEqual((await api(north.token,'users')).map(u=>u.id).sort(),[north.id,a.id].sort());
  await put(root,'users/'+north.id,{isActive:false},403);
  await put(root,'users/'+a.id,{managerId:b.id},403);
  await put(north.token,'territories/'+area.id,{assignedTo:b.email},403);
  await put(root,'territories/'+area.id,{assignedTo:b.email});
  await api(a.token,link,undefined,404);
  await api(b.token,link);
  console.log('PASS directory, direct team scope, territory transfer');
  const request=await api(a.token,'discount-approvals',{clientName:'QA',productName:'QA',originalPrice:100,discountPercent:25,reason:'QA',originalMargin:40,proposedMargin:20},201);
  const approve=token=>put(token,'discount-approvals/'+request.id,{action:'approve'});
  await put(south.token,'discount-approvals/'+request.id,{action:'approve'},403);
  assert.equal((await approve(north.token)).status,'PENDING');
  assert.equal((await approve(root)).status,'APPROVED');
  const data={salesRepId:sales.id,period:'2027-01-01',baseCommission:100,bonuses:20};
  await api(north.token,'commissions',{...data,status:'PAID'},400);
  const pay=await api(north.token,'commissions',data,201);
  const path='commissions/'+pay.id;
  assert.equal(Number((await api(a.token,path)).totalCommission),120);
  for(const actor of [master,b,south])await api(actor.token,path,undefined,404);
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
  await put(root,'users/'+a.id,{managerId:null});
  await api(north.token,path,undefined,404);
  await api(south.token,path,undefined,404);
  await api(a.token,path);
  const moved=await put(root,'users/'+a.id,{managerId:south.id});
  assert.equal(moved.managerId,south.id);
  await api(south.token,path);
  await api(north.token,path,undefined,404);
  await api(south.token,'tasks/'+task.id);
  await api(north.token,'tasks/'+task.id,undefined,404);
  assert.deepEqual((await runReport()).result,[]);
  console.log('PASS team assignment and live transfer');
  console.log('PASS discount escalation and commission privacy, approval, date, payment and reversal control');
}
run().catch(e=>{console.error(e);process.exitCode=1});
