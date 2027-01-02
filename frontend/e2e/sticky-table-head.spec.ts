import { id, jobFixture, manualRunFixture } from './machines-jobs-api';
import { expect, test } from './machines-jobs-test';

test('the head of a long table stays below the header on wide windows only', async ({ page, world }) => {
  world.jobs.push(
    ...Array.from({ length: 24 }, (_, index) =>
      jobFixture({
        id: id(7000 + index),
        displayId: `J-2026-00${7000 + index}`,
        runs: [manualRunFixture({ id: id(7100 + index), displayId: `RN-2026-00${7100 + index}` })],
      }),
    ),
  );
  await page.setViewportSize({ width: 1440, height: 700 });
  await page.goto('/workshop/jobs');

  const table = page.getByRole('table', { name: 'Jobs' });
  const head = table.getByRole('columnheader', { name: 'Recipient' });
  const row = table.getByRole('row').nth(15);
  const top = async () => Math.round((await head.boundingBox())!.y);

  await row.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  await expect.poll(top).toBe(48);

  // Below Carbon's lg breakpoint tables may scroll sideways, and the head scrolls away with the page.
  await page.setViewportSize({ width: 800, height: 700 });
  await row.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  await expect.poll(top).toBeLessThan(0);
});
