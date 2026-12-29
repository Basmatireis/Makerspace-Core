import { expect, test } from './machines-jobs-test';

test('a click in the navigation shows at once, before the code of the page has loaded', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/InventoryPage[^/]*$/, async (route) => {
    await held;
    await route.continue();
  });

  await page.goto('/workshop/jobs');
  await expect(page.getByRole('table', { name: 'Jobs' })).toBeVisible();
  const navigation = page.getByRole('navigation', { name: 'Primary navigation' });
  await navigation.getByRole('link', { name: 'Inventory' }).click();

  await expect(navigation.getByRole('link', { name: 'Inventory' })).toHaveAttribute('aria-current', 'page');
  await expect(navigation.getByRole('link', { name: 'Jobs' })).not.toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('table', { name: 'Jobs' })).toBeHidden();
  await expect(page.getByRole('main').getByText('Loading page', { exact: true }).last()).toBeVisible();

  release();
  await expect(page.getByRole('heading', { name: 'Inventory', level: 1 })).toBeVisible();
});
