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
  console.log('Silakan login Super Admin di Chrome staging dalam 5 menit. Setelah login, biarkan pemeriksaan selesai.');
  await page.locator('nav').first().waitFor({timeout:300000});
  try{
    await checkNavigation(page,'SUPER_ADMIN',id=>console.log('Checked',id));
    await checkMobile(page);
    if(errors.size||!['mail','reports','hooks'].every(scope=>modules.has(scope)))throw new Error('API');
    console.log('PASS staging · 24 halaman, tiga modul dan navigasi seluler');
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
