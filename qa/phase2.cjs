const fs = require('node:fs');
const { chromium } = require('playwright');
const { PrismaClient } = require('@prisma/client');
const assert = require('node:assert/strict');
// bash qa/test-scenarios.sh phase2 requires Chrome and Playwright.
const db = new PrismaClient();
const base = 'http://127.0.0.1:39872';
const email = 'qa@example.invalid',
  password = 'LocalOnly923';
async function ui() {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, serviceWorkers: 'block' });
    await page.route('**/*', (r) =>
      r
        .request()
        .url()
        .startsWith(base + '/')
        ? r.continue()
        : r.abort(),
    );
    const errors = [];
    page.on('pageerror', (e) => console.log('Browser error', e.message));
    page.on('pageerror', (e) => errors.push(e.message.slice(0, 100)));

    assert.equal(process.env.DEMO_TARGET, 'local');
    assert.equal(new URL(process.env.DATABASE_URL).hostname, '127.0.0.1');
    page.setDefaultTimeout(5600);
    await db.auditLogEntry.createMany({
      data: Array.from({ length: 102 }, (_, i) => ({
        action: 'test.' + i,
        entityId: String(i),
        entityType: 'QA',
      })),
    });
    const manager = await db.user.create({
      data: {
        name: 'QA Manager',
        email: 'qa-manager@example.invalid',
        role: 'SALES_MANAGER',
        passwordHash: require('bcryptjs').hashSync(password, 10),
      },
    });
    const login = await page.request.post(base + '/api/auth/login', {
      data: { email: manager.email, password },
    });
    const headers = { authorization: 'Bearer ' + (await login.json()).data.token };
    const prefs = base + '/api/preferences/';
    assert.equal((await page.request.put(prefs + 'branding', { headers, data: {} })).status(), 403);
    assert.equal((await page.request.get(prefs + 'quotes')).status(), 401);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    await page.goto(base);
    await page.locator('input[type=email]').fill(email);
    await page.locator('input[type=password]').fill(password);
    await page.getByRole('button', { name: 'Masuk', exact: true }).click();
    const go = (name) => page.locator('nav').getByText(name, { exact: true }).first().click();
    const main = page.locator('main');
    const click = (label) =>
      main
        .getByRole('button', { name: new RegExp(label, 'i') })
        .first()
        .click();
    const tab = (n) => main.getByRole('tab').nth(n).click();
    const csv = async (label, header) => {
      const [file] = await Promise.all([page.waitForEvent('download'), click(label)]);
      const text = fs.readFileSync(await file.path(), 'utf8');
      assert.ok(text.includes(header), header);
      return text.split('\r\n');
    };
    await go('Admin System');
    await main.getByLabel('Filter Status').selectOption('true');
    const users = await csv('Export CSV', 'Email');
    assert.ok(users.length > 1 && users.slice(1).every((line) => line.endsWith('"Aktif"')));
    await tab(2);
    assert.equal((await csv('Download Logs', 'UTC')).length, 11);
    for (let i = 0; i < 10; i++) await click('Lihat Log Lainnya');
    await main.getByText('Semua log ditampilkan').waitFor();
    assert.equal((await csv('Download Logs', 'UTC')).length, (await db.auditLogEntry.count()) + 1);
    console.log('PASS user filter, users CSV, paginated logs CSV');
    await tab(3);
    const color = main.getByLabel('Warna header');
    await color.evaluate((el) =>
      el.addEventListener('click', (event) => {
        event.preventDefault();
        el.dataset.opened = 'yes';
      }),
    );
    await click('Ubah Warna');
    assert.equal(await color.getAttribute('data-opened'), 'yes');
    await color.fill('#174156');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), click('Pilih File')]);
    await chooser.setFiles('public/logo-sales-crm.png');
    await main.locator('img[src^="data:image/png"]').waitFor();
    const saveBrand = async () => {
      await click('Simpan Semua Pengaturan');
      await main.getByText('Pengaturan tersimpan.').waitFor();
    };
    await saveBrand();
    await page.reload();
    await page.locator('header img[src^="data:image/png"]').first().waitFor();
    await go('Admin System');
    await tab(3);
    await click('Reset Default');
    await saveBrand();
    assert.equal((await db.uiPreference.findUnique({ where: { key: 'branding' } })).value.logo, '');
    console.log('PASS admin branding, reload, reset and role checks');
    await go('Quotation Management');
    await tab(3);
    await main.getByLabel(/Masa berlaku penawaran/).fill('21');
    await main.getByLabel(/Prefix nomor/).fill('QA');
    await click('Save Configuration');
    await main.getByText('Pengaturan tersimpan.').waitFor();
    assert.equal((await (await page.request.get(prefs + 'quotes', { headers })).json()).data, null);
    await page.reload();
    await go('Quotation Management');
    await tab(2);
    await click('Use Template');
    const dialog = page.getByRole('dialog');
    assert.ok((await dialog.locator('textarea').inputValue()).includes('Distributor'));
    await dialog.getByPlaceholder('Name', { exact: true }).fill('Ana');
    await dialog.getByPlaceholder('Company Name').fill('QA Company');
    await dialog.locator('input[type=number]').fill('500');
    await dialog.getByRole('button', { name: 'Generate Quotation' }).click();
    await dialog.waitFor({ state: 'hidden' });
    const quote = await db.quotation.findFirstOrThrow({ where: { clientCompany: 'QA Company' } });
    assert.ok(quote.quoteNumber.startsWith('QA-') && quote.notes.includes('Distributor'));
    assert.ok(Math.abs(quote.validUntil - Date.now() - 21 * 86400000) < 86400000);
    await tab(0);
    await main.getByLabel('Filter status penawaran').selectOption('draft');
    await main.getByText(quote.quoteNumber, { exact: true }).waitFor();
    await main.getByLabel('Filter status penawaran').selectOption('approved');
    assert.equal(await main.getByText(quote.quoteNumber, { exact: true }).count(), 0);
    await go('Configure, Propose & Quote');
    await tab(2);
    await main.getByLabel('Filter status penawaran').selectOption('draft');
    await main.getByText(quote.quoteNumber, { exact: true }).waitFor();
    await main.getByLabel('Filter status penawaran').selectOption('approved');
    assert.equal(await main.getByText(quote.quoteNumber, { exact: true }).count(), 0);
    console.log('PASS template, defaults, isolation and CPQ filter');
    await go('Territory Management');
    assert.ok((await csv('Penetration Report', 'Cakupan')).length > 1);
    await go('Discount Approval');
    assert.ok((await csv('Export', 'Diskon')).length > 1);
    console.log('PASS territory and discount exports');
    await go('CRM');
    await main.locator('h3').filter({ hasText: '[DEMO]' }).first().click();
    await dialog.getByText('Tindakan klien', { exact: true }).waitFor();
    assert.equal(await dialog.getByText('AI Email Generator').count(),0);
    const action = (label) => dialog.getByRole('button', { name: label, exact: true }).click();
    await action('Copy Data');
    await dialog.getByText('Kontak disalin.').waitFor();
    assert.ok((await page.evaluate(() => navigator.clipboard.readText())).includes('[DEMO]'));
    for (const type of ['Schedule Follow-up', 'Book Demo', 'Generate Proposal']) {
      await action(type);
      const form = dialog
        .locator('form')
        .filter({ has: page.locator('button[type=submit]') })
        .last();
      if (type !== 'Schedule Follow-up') await form.locator('[name=product]').fill('QA Service');
      if (type !== 'Generate Proposal') await form.locator('[name=when]').fill('2035-01-10T09:30');
      else await form.locator('[name=amount]').fill('100000');
      await form.locator('button[type=submit]').click();
      await form.waitFor({ state: 'hidden' });
    }
    assert.ok(await db.task.findFirst({ where: { title: { startsWith: 'Follow-up – ' } } }));
    assert.ok(await db.demo.findFirst({ where: { product: 'QA Service' } }));
    assert.ok(
      await db.quotation.findFirst({
        where: { clientId: { not: null }, status: 'DRAFT', totalAmount: 100000 },
      }),
    );
    assert.deepEqual(errors, []);
    console.log('PASS four client shortcuts and persisted records');
  } finally {
    await browser.close();
  }
}
ui()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
