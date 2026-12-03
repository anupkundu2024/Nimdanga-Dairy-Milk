import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { chromium } from 'playwright-core';
import {
  startTestDb,
  stopTestDb,
  createTestAdmin,
} from '../server/test/harness.js';
import { businessDate } from '../server/core/models.js';

const port = Number(process.env.BROWSER_TEST_PORT || 4187);
const base = 'http://127.0.0.1:' + port;
process.env.NODE_ENV = 'test';
process.env.CLIENT_ORIGIN = base;
const { default: app } = await import('../server/app.js');
const executablePath = [
  process.env.BROWSER_EXECUTABLE,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => p && existsSync(p));
if (!executablePath)
  throw new Error('Set BROWSER_EXECUTABLE to the path of Edge or Chrome.');
if (!existsSync('client/dist/index.html'))
  throw new Error('Run npm run build first.');
const output = resolve('.local/qa');
mkdirSync(output, { recursive: true });
const profile = mkdtempSync(join(output, 'edge-'));
let server, browser, testPage;
try {
  await startTestDb();
  const admin = await createTestAdmin();
  server = await new Promise((resolve, reject) => {
    const s = app.listen(port, '127.0.0.1', () => resolve(s));
    s.once('error', reject);
  });
  const result = await fetch(base + '/api/auth/mobile-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(admin),
  });
  const { accessToken } = await result.json();
  async function seed(url, body) {
    const r = await fetch(base + '/api' + url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + accessToken,
      },
      body: JSON.stringify(body),
    });
    const res = await r.json();
    assert.equal(r.status, 201, JSON.stringify(res));
    return res;
  }
  const password = 'Browser-Only-Test-Password';
  const sample = await seed('/members', {
    name: 'Test Milk Supplier',
    mobile: '9005000500',
    password,
  });
  await seed('/staff', {
    name: 'Test Collector',
    login: 'test-collector',
    password,
  });
  await seed('/rates', {
    effectiveDate: businessDate(),
    method: 'fixed',
    purchaseRate: 42,
    sellingRate: 56,
  });
  browser = await chromium.launchPersistentContext(profile, {
    executablePath,
    headless: true,
    viewport: { width: 1440, height: 1000 },
    acceptDownloads: true,
    downloadsPath: output,
    env: { ...process.env, TMP: output, TEMP: output, TMPDIR: output },
  });
  const page = await browser.newPage();
  testPage = page;
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(15000);
  page.setDefaultNavigationTimeout(20000);
  async function goto(path) {
    const response = await page.goto(base + path, { waitUntil: 'domcontentloaded' });
    assert.ok(response?.ok(), `Navigation to ${path} returned ${response?.status()}`);
    await page.locator('main h1').waitFor();
  }
  async function login(id, pass) {
    await page.getByLabel('Login ID or mobile number').fill(id);
    await page.locator('input[name=password]').fill(pass);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page
      .getByRole('heading', { name: /Dairy overview|My dashboard/i })
      .waitFor();
    await page.locator('.milk-hero').waitFor();
  }
  async function logout() {
    await page.getByRole('button', { name: 'Log out', exact: true }).click();
    await page.getByRole('heading', { name: 'Welcome back' }).waitFor();
  }
  async function download(button, filename, magic) {
    const ready = page.waitForEvent('download');
    await button.click();
    const d = await ready;
    const target = join(output, filename);
    await d.saveAs(target);
    assert.ok(
      readFileSync(target).subarray(0, magic.length).equals(Buffer.from(magic)),
      filename + ' format',
    );
  }
  await goto('/');
  await page.screenshot({ path: join(output, 'desktop-sign-in.png') });
  await login(admin.login, admin.password);
  await goto('/add-milk');
  await page.getByRole('combobox').fill('Test Milk Supplier');
  await page.getByRole('option', { name: /Test Milk Supplier/ }).click();
  await page.getByLabel('Morning', { exact: true }).check();
  await page.getByLabel('Milk quantity (L)').fill('2.5');
  await page.getByLabel('FAT (%)').fill('4.2');
  await page.getByRole('button', { name: 'Save milk', exact: true }).click();
  await page
    .getByRole('button', { name: /Receipt for Test Milk Supplier/ })
    .click();
  let dialog = page.getByRole('dialog');
  assert.match(await dialog.innerText(), /105/);
  await download(
    dialog.getByRole('button', { name: 'PDF', exact: true }),
    'milk-receipt.pdf',
    '%PDF',
  );
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await download(
    page.getByRole('button', { name: 'Excel', exact: true }),
    'milk.xlsx',
    'PK',
  );
  await download(
    page.getByRole('button', { name: 'CSV', exact: true }),
    'milk.csv',
    [239, 187, 191],
  );
  await goto('/payments');
  await page.getByRole('button', { name: 'Make payment', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.locator('select[name=memberId]').selectOption(sample._id);
  await dialog.getByLabel(/Amount paid/).fill('35');
  await dialog.getByRole('button', { name: 'Review payment' }).click();
  await dialog.getByRole('button', { name: 'Confirm payment' }).click();
  await page.getByRole('dialog', { name: 'Payment receipt' }).waitFor();
  assert.match(await page.getByRole('dialog').innerText(), /70/);
  // Follow a single batch through a sale, receipt, stock loss and expense.
  await goto('/sales?new=1');
  dialog = page.getByRole('dialog', { name: 'Record milk sale' });
  await dialog.locator('[name=buyer]').fill('Browser test buyer');
  await dialog.locator('[name=quantity]').fill('0.75');
  await dialog.locator('[name=received]').fill('12');
  await dialog.locator('[name=method]').selectOption('Cash');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await page
    .getByRole('button', { name: 'Receive payment', exact: true })
    .click();
  dialog = page.getByRole('dialog');
  await dialog.locator('[name=amount]').fill('30');
  await dialog.getByRole('button', { name: 'Review', exact: true }).click();
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
  await page.getByText('Buyer payment received.', { exact: true }).waitFor();
  await goto('/waste?new=1');
  dialog = page.getByRole('dialog', { name: 'Record milk loss' });
  await dialog.locator('[name=shift]').selectOption('morning');
  await dialog.locator('[name=quantity]').fill('0.25');
  await dialog.locator('[name=reason]').selectOption('Spillage');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByText('Milk loss saved.', { exact: true }).waitFor();
  await goto('/finance');
  await page.getByRole('button', { name: 'Add expense', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.locator('[name=category]').selectOption('Transportation');
  await dialog.locator('[name=amount]').fill('10');
  await dialog.locator('[name=description]').fill('Browser test transport');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByText('Financial entry saved.', { exact: true }).waitFor();
  const ledgerResponse = await page.request.get(base + '/api/summary');
  const ledger = await ledgerResponse.json();
  for (const [field, actual] of Object.entries({
    stock: 1.5,
    sales: 42,
    buyerDue: 0,
    wasted: 0.25,
    costOfSales: 31.5,
    wasteCost: 10.5,
    expenses: 10,
    profit: -10,
    due: 70,
  })) {
    assert.equal(ledger[field], actual, field + ' after browser submissions');
  }
  for (const path of [
    '/members',
    '/stock',
    '/sales',
    '/waste',
    '/rates',
    '/finance',
    '/reports',
    '/staff',
    '/settings',
    '/profile',
  ]) {
    await goto(path);
    await page.waitForLoadState('networkidle');
    assert.equal(
      await page.getByRole('alert').count(),
      0,
      'Unexpected alert on ' + path,
    );
    assert.equal(
      await page.getByText('This page could not load').count(),
      0,
      'Failed ' + path,
    );
  }
  await goto('/');
  await page.locator('.milk-hero').waitFor();
  await page.screenshot({
    path: join(output, 'desktop-dashboard.png'),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  async function fits() {
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      'Horizontal overflow on ' + page.url(),
    );
  }
  await fits();
  await page.screenshot({
    path: join(output, 'mobile-dashboard.png'),
    fullPage: true,
  });
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page
    .getByRole('link', { name: 'Add Milk', exact: true })
    .first()
    .click();
  await page.getByLabel('Milk quantity (L)').waitFor();
  await fits();
  await page.screenshot({
    path: join(output, 'mobile-entry.png'),
    fullPage: true,
  });
  await page.setViewportSize({ width: 1280, height: 850 });
  await logout();
  await login(sample.memberCode, password);
  await page
    .getByRole('link', { name: 'My Milk', exact: true })
    .first()
    .click();
  await page.getByRole('heading', { name: 'My milk', exact: true }).waitFor();
  await page
    .getByRole('link', { name: 'My Payments', exact: true })
    .first()
    .click();
  await page.getByRole('button', { name: 'View statement' }).first().click();
  assert.match(await page.getByRole('dialog').innerText(), /70/);
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Close', exact: true })
    .click();
  await logout();
  await login('test-collector', password);
  assert.equal(
    await page.locator('nav').getByRole('link', { name: 'Payments' }).count(),
    0,
  );
  await goto('/reports');
  await page.getByRole('heading', { name: 'Dairy overview' }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'Browser checks passed for sign-in, milk entry, exports, partial payment, buyer receipts, stock, waste, expenses, member and staff access, all admin pages and 390px mobile layout. Evidence is in .local/qa.',
  );
} catch (error) {
  if (testPage && !testPage.isClosed()) {
    console.error('Failed browser step at', testPage.url());
    const [snapshot] = await Promise.allSettled([
      testPage.locator('body').ariaSnapshot({ timeout: 2000 }),
      testPage.screenshot({ path: join(output, 'failed-step.png'), timeout: 3000 }),
    ]);
    if (snapshot.status === 'fulfilled') console.error(snapshot.value.slice(0, 5000));
  }
  throw error;
} finally {
  if (browser) await browser.close();
  if (server) await new Promise((resolve) => server.close(resolve));
  await stopTestDb();
}
