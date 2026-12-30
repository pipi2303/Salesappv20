// Local clean-start acceptance test. No seed records or external integrations.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { checkNavigation } = require('./access.cjs');
const base = 'http://127.0.0.1:39872';
async function main() {
  assert.equal(process.env.DEMO_TARGET, 'local');
  assert.equal(new URL(process.env.DATABASE_URL).hostname, '127.0.0.1');
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage({viewport:{width:1440,height:960}, serviceWorkers:'block'});
    await page.route('**/*', route => route.request().url().startsWith(base+'/') ? route.continue() : route.abort());
    const errors = [];
    page.on('response', res => {
      if (res.url().startsWith(base+'/api/') && res.status() >= 400)
        errors.push([new URL(res.url()).pathname,res.status()]);
    });
    await page.goto(base);
    await page.locator('input[type=email]').fill('qa@example.invalid');
    await page.locator('input[type=password]').fill('LocalOnly923');
    await page.getByRole('button',{name:'Masuk',exact:true}).click();
    await page.locator('nav').first().waitFor();
    const token = await page.evaluate(()=>JSON.parse(localStorage.getItem('salesMonitorUser')).accessToken);
    async function api(path,data) {
      const res = await fetch(base+'/api/'+path,{
        method:data?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:JSON.stringify(data),redirect:'error',signal:AbortSignal.timeout(10000)
      });
      assert.equal(res.status,data?201:200,path+' HTTP '+res.status);
      return (await res.json()).data;
    }
    for (const path of 'leads opportunities clients employees products distributors stores tasks territories sales-reps contracts quotations discount-approvals commissions performance-targets demos knowledge'.split(' '))
      assert.deepEqual(await api(path),[],path);
    const stats = await api('analytics');
    assert.equal(stats.monthly.length,12);
    assert.ok(stats.monthly.every(m=>m.target===0 && m.revenue===0));
    assert.equal(stats.pipeline,0);
    assert.equal(Number((await api('leaderboard')).summary.total_revenue_achieved),0);
    console.log('PASS empty collections, analytics and leaderboard');
    await checkNavigation(page,'SUPER_ADMIN',async () => {
      assert.doesNotMatch(await page.locator('main').innerText(),/DEMO-U1|\[DEMO\]|\bNaN\b|\bInfinity\b/);
    });
    assert.deepEqual(errors,[]);
    for(const [parent,payload,child,fields,key] of [
      ['distributors',{code:'001',name:'Distributor UAT'},'stores',{code:'002',name:'Gerai UAT'},'distributorId'],
      ['clients',{namaEntitas:'Klinik UAT',kategoriClient:'Klinik'},'client-contacts',{nama:'Kontak UAT',influenceRole:'DECISION_MAKER'},'clientId']
    ]) {
      const {id}=await api(parent,payload);
      assert.ok(id);
      const record=await api(child,{...fields,[key]:id});
      assert.equal((await api(child+'/'+record.id))[key],id);
      console.log('PASS first records',parent,child);
    }
  } finally { await browser.close(); }
}
main().catch(error=>{console.error(error);process.exitCode=1});
