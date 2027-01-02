import type { Page } from '@playwright/test';
import { expect, expectNoAccessibilityViolations, test } from './machines-jobs-test';

/** Holds back every request that matches until the returned function is called. */
async function hold(page: Page, url: RegExp) {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(url, async (route) => {
    await held;
    await route.fallback();
  });
  return () => release();
}

// The entry of the development server and of a production build, and its stylesheet.
const APPLICATION = /\/(src\/main\.tsx|assets\/main-[^/]*\.(js|css))/;

test('a click in the navigation shows at once, before the code of the page has loaded', async ({ page }) => {
  const release = await hold(page, /\/InventoryPage[^/]*$/);
  await page.goto('/workshop/jobs');
  await expect(page.getByRole('table', { name: 'Jobs' })).toBeVisible();
  const navigation = page.getByRole('navigation', { name: 'Primary navigation' });
  await navigation.getByRole('link', { name: 'Inventory' }).click();

  await expect(navigation.getByRole('link', { name: 'Inventory' })).toHaveAttribute('aria-current', 'page');
  await expect(navigation.getByRole('link', { name: 'Jobs' })).not.toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('table', { name: 'Jobs' })).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Inventory', level: 1 })).toBeVisible();
  await expect(page.getByRole('main').getByText('Loading page', { exact: true })).toBeVisible();
  await expect(page.locator('.skeleton-row').first()).toBeVisible();
  await expectNoAccessibilityViolations(page);

  release();
  await expect(page.getByRole('main').getByRole('table')).toBeVisible();
  await expect(page.locator('[data-page-loading]')).toHaveCount(0);
});

for (const width of [1440, 1280, 390]) {
  test(`nothing moves while the code and then the data of a page load at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const releaseCode = await hold(page, /\/InventoryPage[^/]*$/);
    const releaseData = await hold(page, /\/api\/v1\/materials/);
    await page.goto('/workshop/inventory');
    const row = page.locator('.skeleton-row').first();
    await expect(row).toBeVisible();
    const before = await row.boundingBox();

    releaseCode();
    await expect(page.getByRole('main').getByText('Loading page', { exact: true })).toHaveCount(0);
    // The tabs of the page are there now, in the header or in the row the placeholder kept free for them.
    await expect(page.getByRole('tab', { name: 'Articles' })).toBeVisible();
    await expect(row).toBeVisible();
    expect(await row.boundingBox()).toEqual(before);
    releaseData();
    await expect(page.getByRole('main').getByRole('table')).toBeVisible();
  });
}

test('the frame of the application is there before the application has loaded', async ({ page }) => {
  // As the first test of a shard it waits for a development server that has not compiled the application yet.
  test.slow();
  const release = await hold(page, APPLICATION);
  await page.goto('/workshop/jobs', { waitUntil: 'commit' });
  await expect(page.locator('.start__header')).toBeVisible();
  await expect(page.locator('.start__nav')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Loading' })).toBeVisible();

  release();
  await expect(page.getByRole('table', { name: 'Jobs' })).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.start')).toHaveCount(0);
});

for (const path of ['/login', '/kiosk']) {
  test(`${path} starts without the frame of the staff application`, async ({ page }) => {
    // Never released: this test is only about what comes before the application.
    await hold(page, APPLICATION);
    await page.goto(path, { waitUntil: 'commit' });
    await expect(page.getByRole('status').filter({ hasText: 'Loading' })).toBeVisible();
    await expect(page.locator('.start__header')).toBeHidden();
    await expect(page.locator('.start__nav')).toBeHidden();
  });
}
