import { expect, test, expectNoAccessibilityViolations, expectNoHorizontalScroll } from './machines-jobs-test';
import { ids } from './machines-jobs-api';

const base = '/workshop';
const bambu = 'Bambu H2D #1';

for (const width of [320, 768, 1440]) {
  test(`machine list, machine page and setup at ${width}px`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 900 });
    const routes = [
      [`${base}/machines`, 'Machines'],
      [`${base}/machines/${ids.bambu}`, bambu],
      [`${base}/machines/${ids.bambu}?tab=runs`, bambu],
      [`${base}/machines/${ids.bambu}?tab=settings`, bambu],
      ['/settings/machines?tab=errors', 'Machine setup'],
    ] as const;
    for (const [route, title] of routes) {
      await page.goto(route);
      await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
      await page.waitForLoadState('networkidle');
      await expectNoHorizontalScroll(page);
      await expectNoAccessibilityViolations(page);
    }

    // The dialog for the spool inputs is reachable and fits the viewport.
    await page.goto(`${base}/machines/${ids.bambu}?tab=settings`);
    await page.getByRole('button', { name: 'Edit spool inputs' }).click();
    const unit = page.getByRole('dialog', { name: 'Edit spool inputs' });
    await unit.getByRole('button', { name: 'Add input unit' }).click();
    await expect(unit.getByRole('button', { name: 'Save spool inputs' })).toBeInViewport();
    await expectNoAccessibilityViolations(page);
  });
}

test('keeps the details beside the list on wide screens and opens the first machine', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${base}/machines`);
  const panel = page.getByRole('complementary', { name: 'Machine details' });
  await expect(panel.getByRole('heading', { name: bambu })).toBeVisible();
  const table = page.getByRole('table', { name: 'Machines' });
  const before = await table.boundingBox();
  await page.getByRole('button', { name: 'Laser cutter' }).click();
  await expect(panel.getByRole('heading', { name: 'Laser cutter' })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`machine=${ids.laser}`));
  expect((await table.boundingBox())?.width).toBe(before?.width);
  await panel.getByRole('button', { name: 'Open' }).click();
  await expect(page).toHaveURL(`${base}/machines/${ids.laser}`);
});

test('goes to the machine page from a row on narrow screens', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(`${base}/machines`);
  await page.getByRole('button', { name: bambu }).click();
  await expect(page).toHaveURL(`${base}/machines/${ids.bambu}`);
});

test('saves a machine with the version it was opened with and shows the new name', async ({ page, world }) => {
  await page.goto(`${base}/machines/${ids.laser}?tab=settings`);
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
  await page.getByLabel('Name', { exact: true }).fill('Laser cutter 2');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Laser cutter 2', level: 1 })).toBeVisible();
  expect(world.bodyOf('PATCH', `/api/v1/machines/${ids.laser}`)).toMatchObject({
    name: 'Laser cutter 2',
    status: 'active',
    expectedVersion: 3,
  });
});

test('adds a machine from the list', async ({ page, world }) => {
  await page.goto(`${base}/machines`);
  await page.getByRole('button', { name: 'Add machine' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add machine' });
  await dialog.getByLabel('Name', { exact: true }).fill('Vinyl cutter');
  await dialog.getByLabel('Process').selectOption({ label: 'Laser cutter' });
  await dialog.getByRole('button', { name: 'Create and continue' }).click();
  await expect.poll(() => world.sent('POST', '/api/v1/machines')).toHaveLength(1);
  expect(world.bodyOf('POST', '/api/v1/machines')).toEqual({
    name: 'Vinyl cutter',
    processId: ids.typeLaser,
    status: 'active',
    externalIdentifier: null,
    automaticCollectionEnabled: false,
  });
  await expect(page.getByRole('table', { name: 'Machines' }).getByText('Vinyl cutter')).toBeVisible();
});

test('saves the spool inputs of a printer atomically', async ({ page, world }) => {
  await page.goto(`${base}/machines/${ids.bambu}?tab=settings`);
  await page.getByRole('button', { name: 'Edit spool inputs' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit spool inputs' });
  await dialog.getByRole('button', { name: 'Add input unit' }).click();
  await dialog.getByLabel('Input unit name').last().fill('Rear feed');
  await dialog.getByRole('button', { name: 'Save spool inputs' }).click();
  await expect.poll(() => world.sent('PUT', `/api/v1/machines/${ids.bambu}/printer/setup`)).toHaveLength(1);
  expect(world.bodyOf('PUT', `/api/v1/machines/${ids.bambu}/printer/setup`)).toMatchObject({
    expectedVersion: 4,
    enabled: true,
    inputUnits: [
      { id: ids.unit, name: 'AMS A' },
      { name: 'Rear feed', slots: [{ name: 'Slot 1' }] },
    ],
  });
});

test('edits a catalog meaning from its row in the settings', async ({ page, world }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/settings/machines?tab=errors');
  await page.getByRole('table', { name: 'Printer error catalog' }).getByText('SD card read error').click();
  const dialog = page.getByRole('dialog', { name: 'Edit code meaning' });
  await dialog.getByRole('textbox', { name: 'Meaning' }).fill('SD card cannot be read');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => world.sent('PUT', '/api/v1/printer-error-codes/print/0500-4001')).toHaveLength(1);
  expect(world.bodyOf('PUT', '/api/v1/printer-error-codes/print/0500-4001')).toEqual({
    title: 'SD card cannot be read',
    description: '',
    link: null,
  });
});
