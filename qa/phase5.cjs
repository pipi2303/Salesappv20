const assert = require('node:assert/strict');
const { PrismaClient } = require('@prisma/client');
const { chromium } = require('playwright');
const { checkNavigation } = require('./access.cjs');
const db = new PrismaClient();
const base = 'http://127.0.0.1:39872';
const password = 'LocalOnly923';
const roles = [
  'SUPER_ADMIN',
  'SALES_MANAGER',
  'SALES_REPRESENTATIVE',
  'SALES_EXECUTIVE',
  'MASTER_DATA_ADMIN',
];
async function main() {
  assert.equal(process.env.DEMO_TARGET, 'local');
  assert.equal(new URL(process.env.DATABASE_URL).hostname, '127.0.0.1');
  const clients = [];
  for (const role of roles) {
    const email = role === roles[0] ? 'qa@example.invalid' : role.toLowerCase() + '@example.invalid';
    if (role !== roles[0])
      await db.user.create({
        data: { name: role, email, passwordHash: require('bcryptjs').hashSync(password, 10), role },
      });
    const response = await fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(response.status, 200);
    const { data } = await response.json();
    clients.push({ role, email, token: data.token });
  }
  const times = [];
  const paths = [
    'leads',
    'opportunities',
    'quotations',
    'contracts',
    'analytics',
    'leaderboard',
    'tasks',
    'commissions',
  ];
  for (let round = 0; round < 24; round++) {
    await Promise.all(
      clients.map(async ({ token }, index) => {
        const path = paths[(index + round) % paths.length];
        const start = performance.now();
        const response = await fetch(base + '/api/' + path, {
          headers: { Authorization: 'Bearer ' + token },
          signal: AbortSignal.timeout(10000),
        });
        assert.equal(response.status, 200, path);
        assert.ok((await response.json()).success, path);
        times.push(Math.round(performance.now() - start));
      }),
    );
  }
  times.sort((a, b) => a - b);
  console.log(
    'PASS local concurrent reads',
    times.length,
    'p50/p95/max ms',
    times[59],
    times[113],
    times.at(-1),
  );
  const layoutIssues = [];
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    for (const { role, email } of clients) {
      const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, serviceWorkers: 'block' });
      page.setDefaultTimeout(9000);
      await page.route('**/*', (r) =>
        r
          .request()
          .url()
          .startsWith(base + '/')
          ? r.continue()
          : r.abort(),
      );
      await page.goto(base);
      await page.locator('input[type=email]').fill(email);
      await page.locator('input[type=password]').fill(password);
      const [login] = await Promise.all([
        page.waitForResponse(r => r.url() === base + '/api/auth/login' && r.request().method() === 'POST', { timeout: 30000 }),
        page.getByRole('button', { name: 'Masuk', exact: true }).click(),
      ]);
      assert.equal(login.status(), 200, role + ' login HTTP ' + login.status());
      await page.locator('nav').first().waitFor({ timeout: 30000 });
      await checkNavigation(
        page,
        role,
        role === roles[0]
          ? async (id) => {
              for (const width of [1440, 768, 390]) {
                await page.setViewportSize({ width, height: width === 390 ? 844 : 960 });
                await page.waitForTimeout(350);
                const overflow = await page.locator('main').evaluate((el) => {
                  const content = el.querySelector('.content-area > div') || el;
                  return Math.max(
                    document.documentElement.scrollWidth - innerWidth,
                    el.scrollWidth - el.clientWidth,
                    content.scrollWidth - content.clientWidth,
                  );
                });
                if (overflow > 2) {
                  const offenders = await page
                    .locator('main .content-area > div')
                    .first()
                    .evaluate((root) => {
                      const right = root.getBoundingClientRect().right;
                      const found = new Set();
                      function visit(el) {
                        if (el.getBoundingClientRect().right > right + 2) {
                          found.add(
                            el.tagName +
                              ' ' +
                              el.className.toString().slice(0, 75) +
                              ' parent ' +
                              el.parentElement.className.slice(0, 60),
                          );
                          return;
                        }
                        if (getComputedStyle(el).overflowX === 'visible')
                          Array.from(el.children).forEach(visit);
                      }
                      visit(root.firstElementChild);
                      return [...found].slice(0, 3);
                    });
                  layoutIssues.push({width, id, overflow});
                  console.log('OVERFLOW', width, id, overflow, offenders.join(' | '));
                }
              }
              await page.setViewportSize({ width: 1440, height: 960 });
              await page.waitForTimeout(350);
              const expand = page.getByRole('button', { name: 'Expand sidebar' });
              if (await expand.isVisible()) await expand.click();
            }
          : undefined,
      );
      await page.close();
    }
    assert.deepEqual(layoutIssues, [], "Page exceeds viewport");
    console.log("PASS 24 pages at 1440px, 768px and 390px");
  } finally {
    await browser.close();
  }
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
