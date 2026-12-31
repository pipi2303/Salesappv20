const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {PrismaClient}=require('@prisma/client');
const db=new PrismaClient();
const base='http://127.0.0.1:39873';
async function main(){
  assert.equal(process.env.DEMO_TARGET,'local');
  assert.equal(new URL(process.env.DATABASE_URL).hostname,'127.0.0.1');
  const browser=await chromium.launch({headless:true,channel:'chrome'});
  try{
    const admin=await db.user.findUniqueOrThrow({where:{email:'qa@example.invalid'}});
    for(const role of ['SUPER_ADMIN','SALES_MANAGER','SALES_REPRESENTATIVE','SALES_EXECUTIVE','MASTER_DATA_ADMIN']){
      const email=role==='SUPER_ADMIN'? admin.email : role.toLowerCase()+'@example.invalid';
      if(role!=='SUPER_ADMIN')await db.user.create({data:{name:role,email,role,passwordHash:admin.passwordHash}});
      const p=await browser.newPage({viewport:{width:1440,height:960},serviceWorkers:'block'});
      await p.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
      const go=name=>p.locator('nav').getByText(name,{exact:true}).first().click();
      const button=name=>p.getByRole('button',{name,exact:true});
      await p.goto(base);
      await p.locator('input[type=email]').fill(email);
      await p.locator('input[type=password]').fill('Local923');
      await button('Masuk').click();
      await go('Lead Management');
      await p.locator('main').getByText('Lead Management',{exact:true}).first().waitFor();
      const manager=role==='SALES_MANAGER';
      if(role==='SUPER_ADMIN') await p.locator('main').getByText(/Telaga Jingga/).first().waitFor();
      else {
        await p.locator('main').getByText('Tidak ada lead ditemukan').first().waitFor();
        assert.equal(await p.locator('main').getByText(/Telaga Jingga/).count(),0);
        assert.equal(await button('Clear All').count(),0);
      }
      if(manager){
        const owner=await db.user.findUniqueOrThrow({where:{email}});
        await db.lead.create({data:{name:'Pilot QA',company:'Internal QA',createdById:owner.id,value:1}});
        await p.locator('main').getByRole('button',{name:'Refresh',exact:true}).click();
        await p.locator('button[aria-label="Hapus lead Pilot QA"]').waitFor();
        assert.equal(await p.locator('main').getByText(/Telaga Jingga/).count(),0);
      }
      assert.equal(await button('Clear All').count(),manager||role==='SUPER_ADMIN'?1:0);
      assert.equal(await p.locator('button[aria-label^="Hapus lead "]').count(),role==='SUPER_ADMIN'?9:manager?1:0);
      console.log('PASS lead controls',role);
      if(role==='SUPER_ADMIN'){
        await go('Configure, Propose & Quote');
        const main=p.locator('main');
        const search=main.getByPlaceholder('Search products...');
        const tab=name=>p.getByRole('tab',{name,exact:true}).click();
        await search.waitFor();
        await button('Add to Configuration').first().waitFor();
        assert.equal(await button('Add to Configuration').count(),6);
        await search.fill('tidak-ada-uat-10');
        await main.getByText('Tidak ada produk yang cocok.').waitFor();
        assert.equal(await button('Add to Configuration').count(),0);
        await search.fill('  lAb TeRPaDu  ');
        assert.equal(await button('Add to Configuration').count(),1);
        await tab('Propose');
        assert.doesNotMatch(await main.innerText(),/12 templates available|Team collaboration/);
        assert.ok(await button('Create Proposal').isDisabled());
        await tab('Configure');
        await button('Add to Configuration').first().click();
        await tab('Propose');
        await button('Create Proposal').click();
        await p.getByRole('dialog').getByText(/Lab Terpadu/).first().waitFor();
        await button('Cancel').click();
        console.log('PASS CPQ search, empty state, proposal cards and configuration');
      }
      await p.close();
    }
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>db.$disconnect());
