import { expect, test, expectNoAccessibilityViolations, expectNoHorizontalScroll } from './machines-jobs-test';
import { ids } from './machines-jobs-api';

const widths = [320, 390, 414, 768, 1440];

for (const width of widths) {
  test(`price groups stay usable at ${width}px`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/workshop/inventory?tab=groups');
    await expect(page.getByRole('table', { name: 'Who pays what' })).toBeVisible();
    await expectNoHorizontalScroll(page);
    await expectNoAccessibilityViolations(page);
    await page.screenshot({ path: testInfo.outputPath(`price-groups-${width}.png`), fullPage: true });
    await page.getByRole('button', { name: 'Institutes', exact: true }).click();
    const panel = page.getByLabel('Price group details');
    await expect(panel.getByRole('radio', { name: /^Partner institute/ })).toBeVisible();
    await expectNoHorizontalScroll(page);
    await expectNoAccessibilityViolations(page);
  });

  test(`jobs, job detail and statistics remain usable at ${width}px`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 900 });
    const pages = [
      ['/workshop/jobs', 'jobs', 'Jobs'],
      [`/workshop/jobs/${ids.jobSuccess}`, 'job', 'Gearbox housing'],
      ['/statistics', 'statistics', 'Statistics'],
    ] as const;
    for (const [path, label, title] of pages) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
      await page.waitForLoadState('networkidle');
      if (label === 'statistics')
        await expect(page.locator('.stats-card__chart svg.layout-svg-wrapper').first()).toBeVisible();
      await expectNoHorizontalScroll(page);
      await expectNoAccessibilityViolations(page);
      await page.screenshot({ path: testInfo.outputPath(`${label}-${width}.png`), fullPage: true });
    }
  });
}
