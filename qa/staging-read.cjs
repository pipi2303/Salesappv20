// Run interactively after deployment. Use a fresh browser without stored sessions.
const {chromium}=require('playwright');
const {checkNavigation,checkMobile}=require('./access.cjs');
const origin='https://staging-salescrm.intramedika.co.id';
async function main(){
 const browser=await chromium.launch({channel:'chrome',headless:false});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:960},serviceWorkers:'block'});
  page.setDefaultTimeout(60000);
  const errors=new Set();
  const modules=new Set();
  await page.route('**/*',route=>{
    const request=route.request(),url=new URL(request.url());
    const allowed=['GET','HEAD'].includes(request.method())||
      (request.method()==='POST'&&['/api/auth/login','/api/auth/logout'].includes(url.pathname));
    return url.origin===origin&&allowed?route.continue():route.abort();
  });
  page.on('response',response=>{
    const url=new URL(response.url());
    if(url.origin!==origin||!url.pathname.startsWith('/api/')||url.pathname.startsWith('/api/auth/'))return;
    if(response.status()>=400)errors.add(response.status());
    if(url.pathname==='/api/workspace'&&response.ok())modules.add(url.searchParams.get('scope'));
  });
  await page.goto(origin,{waitUntil:'domcontentloaded',timeout:60000});
  console.log('Silakan login akun UAT di Chrome staging dalam 5 menit. Setelah login, biarkan pemeriksaan selesai.');
  await page.locator('nav').first().waitFor({timeout:300000});
  try{
    const role=await page.evaluate(async()=>{
      const res=await fetch('/api/auth/me?check=1',{headers:{Authorization:'Bearer '+JSON.parse(localStorage.getItem('salesMonitorUser')).accessToken}});
      return (await res.json()).data.role;
    });
    if(!['SUPER_ADMIN','SALES_MANAGER','SALES_REPRESENTATIVE','SALES_EXECUTIVE','MASTER_DATA_ADMIN'].includes(role))throw Error('Role belum dikenali');
    if(process.argv.includes('--phase15')){
      if(role!=='SUPER_ADMIN')throw Error('Gunakan Super Admin');
      const result=await page.evaluate(async()=>{
        const get=async path=>{
          const headers={Authorization:'Bearer '+JSON.parse(localStorage.getItem('salesMonitorUser')).accessToken};
          const res=await fetch('/api/'+path,{headers,signal:AbortSignal.timeout(30000)});
          if(!res.ok)throw Error(path+' HTTP '+res.status);
          const {data}=await res.json();
          if(!Array.isArray(data))throw Error('Format '+path);
          return data;
        };
        const users=await get('users'), employees=await get('employees');
        const reps=await get('sales-reps'), areas=await get('territories');
        const active=users.filter(u=>u.isActive);
        const key=s=>String(s||'').trim().toLowerCase();
        const accounts=new Set(active.map(u=>key(u.email)));
        const sales=new Set(reps.map(r=>key(r.email)));
        const staff=new Set(employees.map(e=>key(e.emailKantor)));
        const roles=['SUPER_ADMIN','SALES_MANAGER','SALES_EXECUTIVE','SALES_REPRESENTATIVE','MASTER_DATA_ADMIN'];
        return {
          active:Object.fromEntries(roles.map(r=>[r,active.filter(u=>u.role===r).length])),
          inactive:users.length-active.length,employees:employees.length,reps:reps.length,areas:areas.length,
          salesWithoutProfile:active.filter(u=>['SALES_EXECUTIVE','SALES_REPRESENTATIVE'].includes(u.role)&&!sales.has(key(u.email))).length,
          repsWithoutLogin:reps.filter(r=>!accounts.has(key(r.email))).length,
          repsWithoutEmployee:reps.filter(r=>!staff.has(key(r.email))).length,
          areasWithoutMatchingEmail:areas.filter(a=>!accounts.has(key(a.assignedTo))).length,
        };
      });
      console.log('Inventaris fase 15',result);
    }
    if(process.argv.includes('--phase13')){
      if(role!=='SUPER_ADMIN')throw Error('Gunakan Super Admin');
      const summary=await page.evaluate(async()=>{
        const headers={Authorization:'Bearer '+JSON.parse(localStorage.getItem('salesMonitorUser')).accessToken};
        const counts={};
        for(const path of 'users employees sales-reps territories products distributors stores clients leads opportunities quotations contracts tasks performance-targets demos commissions discount-approvals knowledge analytics leaderboard'.split(' ')){
          const res=await fetch('/api/'+path,{headers,signal:AbortSignal.timeout(30000)});
          if(!res.ok)throw Error(path+' HTTP '+res.status);
          const {data}=await res.json();
          if(path==='analytics')counts.emptyAnalytics=data.pipeline===0&&data.monthly.length===12&&data.monthly.every(m=>m.target===0&&m.revenue===0);
          else if(path==='leaderboard')counts.emptyLeaderboard=data.summary.total_revenue_achieved!=null&&Number(data.summary.total_revenue_achieved)===0;
          else if(Array.isArray(data))counts[path]=data.length;
          else throw Error('Format '+path);
        }
        return counts;
      });
      console.log('Inventaris fase 13',summary);
    }
    const stats=await page.evaluate(async()=>{
      const timings=[];
      for(const pair of [['leads','opportunities'],['quotations','contracts'],['analytics','leaderboard'],['tasks','commissions']]){
        await Promise.all(pair.map(async path=>{
          const start=performance.now();
          const result=await fetch('/api/'+path,{headers:{Authorization:'Bearer '+JSON.parse(localStorage.getItem('salesMonitorUser')).accessToken},signal:AbortSignal.timeout(30000)});
          if(!result.ok) throw Error(path+' '+result.status);
          const body=await result.json();
          if(!body.success)throw Error(path);
          timings.push([path,Math.round(performance.now()-start)]);
        }));
        await new Promise(r=>setTimeout(r,1000));
      }
      return timings;
    });
    console.log('Staging GET ms',stats);
    await checkNavigation(page,role,id=>console.log('Checked',id));
    await checkMobile(page);
    const expected=role==='SUPER_ADMIN'?['mail','reports','hooks']:['mail','reports'];
    if(errors.size||!expected.every(scope=>modules.has(scope)))throw new Error('API');
    console.log('PASS staging',role,expected,'dan navigasi seluler');
  }finally{
    const expand=page.getByRole('button',{name:'Expand sidebar'});
    if(await expand.isVisible())await expand.click();
    const logout=page.locator('aside').getByRole('button',{name:'Logout'});
    if(await logout.isVisible()){
      await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname==='/api/auth/logout'&&r.ok()),logout.click()]);
    }
  }
 }finally{await browser.close()}
}
main().catch(e=>{console.error('Pemeriksaan staging belum lengkap.',e.name,e.message.split('\n')[0].slice(0,100));process.exitCode=1});
