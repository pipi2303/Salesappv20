// Only for disposable local PostgreSQL via test-scenarios.sh, never a public base URL.
const assert = require('node:assert/strict');
assert.equal(process.env.DEMO_TARGET, 'local');
assert.equal(new URL(process.env.DATABASE_URL).hostname, '127.0.0.1');
const {prisma:db}=require('../lib/prisma.ts');
const {issueCode}=require('../lib/recovery.ts');
const base='http://127.0.0.1:39873/api/';
let token;
async function api(path,method='GET',data,expected=200,session=token) {
  const response=await fetch(base+path,{method,headers:{'Content-Type':'application/json',
    ...(session?{Authorization:'Bearer '+session}:{})},body:JSON.stringify(data)});
  assert.ok([expected].flat().includes(response.status),method+' '+path+' HTTP '+response.status);
  return response.status===204?null:(await response.json()).data;
}
async function recovery() {
  const email='qa@example.invalid';
  const login=(password,status=200)=>api('auth/login','POST',{email,password},status,null);
  const current=await login('LocalOnly923');
  const reset=(code,status,password='Local923')=>api('auth/reset-password','POST',{email,password,code},status,null);
  const backdate=seconds=>db.passwordReset.update({where:{userId:current.user.id},data:{issuedAt:new Date(Date.now()-seconds*1000)}});
  const old=await issueCode(email);
  assert.ok(/^\d{6}$/.test(old));
  assert.ok((await issueCode(email))===null);
  await backdate(61);
  const expired=await issueCode(email);
  assert.ok(old!==expired);
  await reset(old,400);
  await backdate(901);
  await reset(expired,400);
  const valid=await issueCode(email);
  await reset(valid,400,'Short12');
  await reset(valid,200);
  await reset(valid,400);
  await api('auth/me','GET',undefined,401,current.token);
  await login('LocalOnly923',401);
  token=(await login('Local923')).token;
  console.log('PASS OTP format, cooldown, replacement, expiry, password length, reuse, session, login');
}
async function main(){
  await recovery();
  const name='Klinik UAT 10';
  const date='2027-01-15';
  const cases=[
    ['products',{sku:'UAT-10',name,category:'Medis',price:750000},'name'],
    ['clients',{namaEntitas:name,kategoriClient:'Klinik'},'namaEntitas'],
    ['client-contacts',{clientId:'DEMO-U1-client-0',nama:name,influenceRole:'DECISION_MAKER'},'nama'],
    ['client-communications',{clientId:'DEMO-U1-client-0',type:'MEETING',title:name,description:'Uji fungsi',occurredAt:date},'title'],
    ['territories',{name,region:'DKI Jakarta'},'name'],
    ['sales-reps',{name,email:'sales10@example.invalid',role:'Sales Representative'},'name'],
    ['distributors',{name,code:'DST10'},'name'],
    ['stores',{name,code:'STR10',distributorId:'DEMO-U1-distributor-0'},'name'],
    ['tasks',{title:name},'title'],
    ['demos',{title:name,date},'title'],
    ['opportunities',{name,clientName:name,contactPerson:'UAT',closeDate:date},'name'],
    ['quotations',{clientName:name,items:[{productName:'UAT',quantity:1,unitPrice:750000}]},'clientName'],
    ['contracts',{contractNumber:'CNT10',clientName:name,company:name,value:750000,startDate:date,endDate:'2028-01-15'},'clientName']
  ];
  let failures=0;
  for(const [path,payload,key] of cases){
    try{
      const created=await api(path,'POST',payload,201);
      const route=path+'/'+created.id;
      assert.equal((await api(route))[key],name);
      await api(route,'PUT',{[key]:name+' revisi'});
      assert.equal((await api(route))[key],name+' revisi');
      await api(route,'DELETE',undefined,[200,204]);
      await api(route,'GET',undefined,404);
      console.log('PASS CRUD',path);
    }catch(error){ console.error('FAIL CRUD',path,error.message); failures++; }
  }
  assert.equal(failures,0);
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>db.$disconnect());
