const assert = require('node:assert/strict');
const { PrismaClient } = require('@prisma/client');
const { chromium } = require('playwright');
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
  request(null, 'POST', 'auth/login', { email, password: passwordValue });
const put = (token, id, body, expected) => request(token, 'PUT', 'users/' + id, body, expected);
const me = (token, expected) => request(token, 'GET', 'auth/me', undefined, expected);

async function run() {
  assert.equal(process.env.DEMO_TARGET, 'local');
  assert.equal(new URL(process.env.DATABASE_URL).hostname, '127.0.0.1');
  const admin = await login(adminEmail);
  const root = admin.token;
  const create = (name, role) =>
    request(root, 'POST', 'users', { name, email: name + '@example.invalid', role, password }, 201);
  const users = {};
  for (const role of ['SALES_MANAGER', 'SALES_REPRESENTATIVE', 'SALES_EXECUTIVE', 'MASTER_DATA_ADMIN']) {
    const account = await create(role.toLowerCase(), role);
    if (['SALES_EXECUTIVE','SALES_REPRESENTATIVE'].includes(role))
      await put(root,account.id,{managerId:users.SALES_MANAGER.user.id},200);
    users[role] = await login(account.email);
    const { token } = users[role];
    await put(token, account.id, { name: 'Denied' }, 403);
    await request(token, 'GET', 'audit-logs', undefined, 403);
    await request(
      token,
      'GET',
      'users',
      undefined,
      ['SALES_MANAGER', 'MASTER_DATA_ADMIN'].includes(role) ? 200 : 403,
    );
    await request(token, 'POST', 'auth/issue-code', { email: adminEmail }, 403);
  }
  await put(root, admin.user.id, { role: 'SALES_MANAGER' }, 403);
  await put(root, admin.user.id, { isActive: false }, 400);
  await put(root, admin.user.id, { role: 'unknown' }, 400);
  console.log('PASS five roles, last active administrator and self-deactivation');
  const a = users.SALES_REPRESENTATIVE,
    b = users.SALES_EXECUTIVE,
    m = users.SALES_MANAGER;
  const task = await request(
    m.token,
    'POST',
    'tasks',
    { title: 'QA visit', type: 'VISIT', ownerId: a.user.id },
    201,
  );
  assert.equal(task.assignedTo, a.user.name);
  const tp = 'tasks/' + task.id;
  await request(b.token, 'PUT', tp, { title: 'Wrong' }, 403);
  await request(b.token, 'POST', tp, { lat: 1, lng: 2 }, 403);
  await request(a.token, 'POST', tp, { lat: 1, lng: 2 }, 200);
  await request(m.token, 'PUT', tp, { ownerId: b.user.id });
  await request(a.token, 'POST', tp, { lat: 1, lng: 2 }, 403);
  await request(b.token, 'PUT', tp, { ownerId: a.user.id }, 403);
  await request(b.token, 'PUT', tp, { status: 'COMPLETED' });
  await request(b.token, 'PUT', tp, { status: 'TODO' }, 403);
  await request(m.token, 'PUT', tp, { status: 'TODO' });
  const opp = await request(
    a.token,
    'POST',
    'opportunities',
    { name: 'QA', clientName: 'Test', contactPerson: 'QA', closeDate: '2030-01-01' },
    201,
  );
  const activity = { type: 'call', description: 'QA' };
  await request(b.token, 'POST', 'opportunities/' + opp.id, activity, 403);
  await request(a.token, 'POST', 'opportunities/' + opp.id, activity, 201);
  const quote = await request(a.token, 'POST', 'quotations', { clientName: 'Test' }, 201);
  await request(b.token, 'PUT', 'quotations/' + quote.id, { status: 'SENT' }, 403);
  await request(a.token, 'PUT', 'quotations/' + quote.id, { status: 'SENT' });
  const rep = await db.salesRep.create({
    data: { name: 'QA', email: a.user.email, role: 'Sales Representative' },
  });
  const pay = await db.commissionRecord.create({
    data: {
      salesRepId: rep.id,
      period: new Date(),
      baseCommission: 200,
      bonuses: 10,
      totalCommission: 210,
      deals: 1,
    },
  });
  await request(b.token, 'GET', 'commissions/' + pay.id, undefined, 404);
  assert.ok(!(await request(b.token, 'GET', 'commissions')).some((c) => c.id === pay.id));
  await request(a.token, 'GET', 'commissions/' + pay.id);
  await request(m.token, 'GET', 'commissions/' + pay.id);
  console.log('PASS assignment, check-in, activity, quotation and commission controls');
  const master = users.MASTER_DATA_ADMIN.token;
  const post = (path, data) => request(a.token, 'POST', path, data, 201);
  const region = await request(m.token,'POST','territories',{name:'QA14',region:'Timur',assignedTo:a.user.email},201);
  const prospect = await post('leads',{name:'QA',company:'QA14',value:100,territoryId:region.id});
  await request(b.token,'GET','territories/'+region.id,undefined,404);
  await request(b.token,'GET','leads/'+prospect.id,undefined,404);
  await request(b.token,'POST','leads/'+prospect.id,{},404);
  await request(b.token,'POST','leads',{name:'QA',company:'QA14',value:1,territoryId:region.id},403);
  await request(m.token,'PUT','territories/'+region.id,{assignedTo:b.user.email});
  await request(b.token,'GET','leads/'+prospect.id);
  await request(a.token,'PUT','leads/'+prospect.id,{name:'Denied'},404);
  await request(master,'PUT','sales-reps/'+rep.id,{email:b.user.email},403);
  await request(master,'DELETE','sales-reps/'+rep.id,undefined,409);
  console.log('PASS territory assignment, transfer, commission identity and deletion protection');
  const client = await post('clients', { namaEntitas:'Klinik QA', kategoriClient:'Klinik', owner:b.user.id });
  const profile = 'clients/'+client.id;
  const special = {action:'decide-discount-approval',decision:'approved',discount:25};
  await request(a.token,'PUT',profile,{discount:25,discountApprovalStatus:'approved'},400);
  const pending = await request(a.token,'PUT',profile,{action:'request-discount-approval',discount:25});
  assert.equal(Number(pending.requestedDiscount),25);
  assert.equal(Number(pending.discount),0);
  await request(m.token,'PUT',profile,special,403);
  await request(root,'PUT',profile,{...special,discount:30},409);
  assert.equal(Number((await request(root,'PUT',profile,special)).discount),25);
  await request(root,'PUT',profile,special,409);
  await request(a.token,'PUT',profile,{discount:26},400);
  console.log('PASS client discount amount, permission and stale approval');
  const contact = await post('client-contacts', {clientId:client.id,nama:'QA',influenceRole:'DECISION_MAKER'});
  const comm = await post('client-communications', {clientId:client.id,title:'QA',type:'MEETING',description:'QA',occurredAt:'2030-01-01'});
  const contract = await post('contracts', {contractNumber:'QA14',clientName:'QA',company:'QA',value:1,startDate:'2030-01-01',endDate:'2031-01-01'});
  const discount = await post('discount-approvals', {clientName:'QA',productName:'QA',originalPrice:100,discountPercent:21,reason:'QA',originalMargin:30,proposedMargin:10});
  for(const [path,record] of [['clients',client],['opportunities',opp],['quotations',quote],['contracts',contract],['discount-approvals',discount]]) {
    for(const token of [root,m.token,a.token]) {
      assert.ok((await request(token,'GET',path)).some(row=>row.id===record.id),path);
      await request(token,'GET',path+'/'+record.id);
    }
    for(const token of [b.token,master]) {
      if(token===master && path==='clients')continue;
      assert.ok(!(await request(token,'GET',path)).some(row=>row.id===record.id),path);
      await request(token,'GET',path+'/'+record.id,undefined,404);
    }
  }
  await request(master,'GET','clients/'+client.id);
  await request(master,'GET','commissions/'+pay.id,undefined,404);
  await request(b.token,'PUT','contracts/'+contract.id,{company:'Denied'},404);
  await request(a.token,'GET',tp,undefined,404);
  await request(b.token,'GET',tp);
  await request(b.token,'PUT','clients/'+client.id,{owner:'Denied'},403);
  for(const path of ['client-contacts/'+contact.id,'client-communications/'+comm.id,'client-intelligence/'+client.id,
    'client-contacts?clientId='+client.id,'client-communications?clientId='+client.id])
    await request(b.token,'GET',path,undefined,403);
  await request(b.token,'POST','opportunities',{name:'QA',clientName:'QA',contactPerson:'QA',closeDate:'2030-01-01',clientId:client.id},403);
  await request(master,'PUT','discount-approvals/'+discount.id,{action:'approve'},403);
  await request(m.token,'PUT','discount-approvals/'+discount.id,{action:'approve'});
  await request(m.token,'PUT','discount-approvals/'+discount.id,{action:'approve'},403);
  await request(root,'PUT','discount-approvals/'+discount.id,{action:'approve'});
  console.log('PASS phase 14 ownership, child data, financial privacy, escalation and reassignment');
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    const open = async (email) => {
      const p = await browser.newPage({ viewport: { width: 1440, height: 960 }, serviceWorkers: 'block' });
      p.setDefaultTimeout(45000);
      await p.route('**/*', (r) =>
        r
          .request()
          .url()
          .startsWith(base + '/')
          ? r.continue()
          : r.abort(),
      );
      await p.goto(base);
      await p.locator('input[type=email]').fill(email);
      await p.locator('input[type=password]').fill(password);
      await p.getByRole('button', { name: 'Masuk', exact: true }).click();
      await p.locator('nav').first().waitFor();
      return p;
    };
    const repPage = await open(a.user.email);
    const page = await open(adminEmail);
    for (const [view, count] of [[repPage,0],[page,1]]) {
      await view.locator('nav').getByText('Commission Calculator',{exact:true}).click();
      await view.getByText('Commission Control',{exact:true}).first().waitFor();
      assert.equal(await view.getByRole('button',{name:'Approve All Pending'}).count(),count);
    }
    await page.locator('nav').getByText('Admin System', { exact: true }).click();
    const edit = (email) =>
      page.locator('main tr').filter({ hasText: email }).getByTitle('Edit pengguna').click();
    await edit(adminEmail);
    await page.getByText('Role Super Admin aktif terakhir harus dipertahankan.').waitFor();
    assert.ok(await page.getByRole('dialog').getByRole('combobox').isDisabled());
    await page.keyboard.press('Escape');
    await request(root, 'POST', 'auth/issue-code', { email: a.user.email });
    await edit(a.user.email);
    assert.equal(await page.locator('#managerId').inputValue(),m.user.id);
    const newPassword = 'ChangedQA492';
    await page.locator('#password').fill(newPassword);
    await page.getByRole('button', { name: 'Simpan Perubahan' }).click();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    await me(a.token, 401);
    assert.equal(await db.session.count({ where: { userId: a.user.id, revokedAt: null } }), 0);
    assert.equal(await db.passwordReset.count({ where: { userId: a.user.id } }), 0);
    await repPage.bringToFront();
    await repPage.evaluate(() => window.dispatchEvent(new Event('focus')));
    await repPage.getByRole('button', { name: 'Masuk', exact: true }).waitFor();
    await request(null, 'POST', 'auth/login', { email: a.user.email, password }, 401);
    const fresh = await login(a.user.email, newPassword);
    await put(root, a.user.id, { role: 'SALES_EXECUTIVE', name: 'QA Updated' });
    await me(fresh.token, 401);
    const events = await db.auditLogEntry.findMany({ where: { entityId: a.user.id } });
    for (const action of [
      'user.create',
      'user.role',
      'user.rename',
      'user.password_reset',
      'user.sessions_revoked',
    ])
      assert.ok(events.some((e) => e.action === action));
    assert.ok(!JSON.stringify(events).includes(newPassword));
    console.log('PASS admin UI, session revocation, OTP invalidation, login and audit trail');
  } finally {
    await browser.close();
  }
  await put(root, b.user.id, { isActive: false });
  await me(b.token, 401);
  await put(root, b.user.id, { isActive: true });
  await me(b.token, 401);
  const other = await create('backup', 'SUPER_ADMIN');
  const second = await login(other.email);
  const outcomes = await Promise.all(
    [admin, second].map(async (s) => {
      const res = await fetch(base + '/api/users/' + s.user.id, {
        method: 'PUT',
        headers: { Authorization: 'Bearer ' + s.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'SALES_MANAGER' }),
      });
      return res.status;
    }),
  );
  assert.deepEqual(outcomes.sort(), [200, 403]);
  assert.equal(await db.user.count({ where: { role: 'SUPER_ADMIN', isActive: true } }), 1);
  console.log('PASS simultaneous demotions retain one active administrator');
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
