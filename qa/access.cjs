// Shared navigation checks. Only exercise read paths, with an isolated browser context.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const menu = [
  ...fs.readFileSync('src/app/config/menuConfig.ts', 'utf8').matchAll(/\{ id: '([^']+)', name: '([^']+)'/g),
];
async function checkNavigation(page, role, inspect) {
  const admin = role === 'SUPER_ADMIN';
  const nav = page.locator('nav').first();
  const main = page.locator('main');
  const go = (name) => nav.getByText(name, { exact: true }).first().click();
  const failures = [];
  let checked = 0;
  page.on('pageerror', () => failures.push('runtime error'));
  await nav.waitFor();
  for (const label of ['Admin System', 'Integration Hub']) {
    assert.equal(await nav.getByText(label, { exact: true }).count(), admin ? 1 : 0, label + ' ' + role);
  }
  for (const [, id, name] of menu) {
    if (!admin && ['admin', 'integration-hub'].includes(id)) continue;
    if (id === 'kpi-tracker') await go('KPI');
    if (id === 'field-sales-mode') await go('Mobile / Sales Lapangan');
    await go(name);
    await page.waitForTimeout(400);
    await main.getByText('Loading component...', {exact:true}).waitFor({state:'hidden'});
    if (id === 'knowledge-base') {
      await main.getByRole('status').first().waitFor();
      assert.equal(
        await main.getByRole('button', { name: 'Tambah konten' }).count(),
        admin || role === 'SALES_MANAGER' ? 1 : 0,
      );
    }
    if (id === 'sales-representative' && !admin)
      assert.equal(await main.getByText('Tambah Karyawan', { exact: true }).count(), 0);
    if (id === 'kpi-ai-enhanced' && !admin && role !== 'SALES_MANAGER')
      assert.equal(await main.getByRole('button', { name: 'Simpan' }).count(), 0);
    if (/Gagal menampilkan halaman ini/.test(await main.innerText())) failures.push(id);
    if (inspect) await inspect(id);
    checked++;
  }
  assert.equal(checked, admin ? 24 : 22);
  console.log('Navigation', role, checked, 'failures', failures.length);
  assert.deepEqual(failures, []);
}
async function checkMobile(page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(450);
  const nav = page.locator('nav').first();
  for (const label of ['Email Communication Hub', 'Custom Report Builder', 'Knowledge Base']) {
    await nav.getByRole('button', { name: label, exact: true }).click();
    await page.waitForTimeout(500);
    const width = await page
      .locator('main .content-area > div')
      .first()
      .evaluate((el) => el.scrollWidth - el.clientWidth);
    console.log('Mobile overflow', label, width);
    assert.ok(width <= 2, label);
  }
  await nav.getByRole('button', { name: 'KPI', exact: true }).click();
  await nav.getByText('KPI Tracker', { exact: true }).click();
  await page.getByRole('button', { name: 'Expand sidebar' }).waitFor();
  await page.locator('main input[type=month]').waitFor();
  assert.equal(await page.getByText('Buka simulasi lokal').count(), 0);
}
module.exports = { checkNavigation, checkMobile };
