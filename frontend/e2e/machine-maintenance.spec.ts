import { expect, test, expectNoAccessibilityViolations, expectNoHorizontalScroll } from './machines-jobs-test';
import { ids, id, staffPermissions } from './machines-jobs-api';
import { careExample, careIds } from './machine-care-mock';

const maintenance = '/workshop/machines?tab=maintenance';

test.use({ userPermissions: [...staffPermissions, 'working_groups.read', 'working_groups.manage'] });
test.beforeEach(async ({ world }) => {
  const [printer, laser] = world.machines;
  world.care = careExample(id(1), printer, laser);
  for (const machine of [printer, laser]) machine.workingGroup = { id: careIds.group, name: '3D printing' };
});

for (const width of [390, 1440]) {
  test(`status, maintenance and history at ${width}px`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: 900 });
    for (const [path, row] of [
      ['/workshop/machines', 'Paint booth'],
      [maintenance, 'Grease the Z screws'],
      [`/workshop/machines/${ids.bambu}?tab=maintenance`, 'New nozzle'],
      [`/workshop/machines/${ids.bambu}`, 'The door does not close any more'],
    ]) {
      await page.goto(path);
      await expect(page.getByText(row).first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      await expectNoHorizontalScroll(page);
      await expectNoAccessibilityViolations(page);
    }
  });
}

test('does a maintenance: take the machine out of use, tick the steps, done', async ({ page, world }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(maintenance);
  const panel = page.getByRole('complementary', { name: 'Maintenance details' });
  await expect(panel.getByRole('heading', { name: 'Grease the Z screws' })).toBeVisible();
  await panel.getByRole('button', { name: 'Start' }).click();

  const dialog = page.getByRole('dialog', { name: 'Grease the Z screws' });
  await dialog.getByRole('button', { name: 'Start' }).click();
  await expect(dialog.getByText('The machine is in maintenance.')).toBeVisible();
  await dialog.getByText('Move the bed down').click();
  await expectNoAccessibilityViolations(page);
  await dialog.getByRole('button', { name: 'Done' }).click();

  await expect(dialog).toHaveCount(0);
  const path = `/api/v1/machine-maintenance/${careIds.plan}`;
  expect(world.sent('POST', `${path}/start`)).toHaveLength(1);
  expect(world.bodyOf('POST', `${path}/done`)).toEqual({ note: '1 of 3 steps' });
});

test('shows maintenance that is due among the to-dos of the working group', async ({ page }) => {
  await page.goto('/working-groups/tasks?group=all');
  await expect(page.getByText('Grease the Z screws').first()).toBeVisible();
  await expect(page.getByText('Replace the carbon filter')).toHaveCount(0);
  await expectNoAccessibilityViolations(page);
});
