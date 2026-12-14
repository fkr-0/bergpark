import { expect, test } from '@playwright/test';
import { stubThirdPartyMapTiles } from './test-support.js';

test('DGM1 runtime mesh proves the side-view cascades rise before terrain is ready', async ({ page }) => {
  await stubThirdPartyMapTiles(page);
  await page.goto('/?renderer=terrain');
  const map = page.locator('#map');
  await expect(map).toHaveAttribute('data-spatial-renderer', 'terrain');
  await expect(map).toHaveAttribute('data-spatial-terrain-state', 'terrain');
  await expect(map).toHaveAttribute('data-spatial-terrain-active', 'true');
  await expect(map).toHaveAttribute('data-spatial-terrain-ready', 'true', { timeout: 20_000 });
  await expect(map).toHaveAttribute('data-spatial-terrain-verified', 'cascades-rise');

  const measured = await map.evaluate((element) => ({
    lower: Number(element.dataset.spatialTerrainLowerM),
    upper: Number(element.dataset.spatialTerrainUpperM),
    rise: Number(element.dataset.spatialTerrainRiseM),
  }));
  expect(measured.lower).toBeGreaterThan(150);
  expect(measured.upper).toBeGreaterThan(measured.lower);
  expect(measured.rise).toBeGreaterThanOrEqual(60);
  expect(measured.rise).toBeCloseTo(measured.upper - measured.lower, 2);

  const localDemRequests = await page.evaluate(() => performance.getEntriesByType('resource')
    .filter(({ name }) => /\/terrain\/dgm1-terrarium\/(?:14|15|16)\/\d+\/\d+\.png$/.test(name)).length);
  expect(localDemRequests).toBeGreaterThan(0);
});

for (const [from, to, minDrop] of [
  ['herkules', 'neptunbecken', 60],
  ['felseneck', 'plutogrotte', 30],
  ['loewenburg', 'sibyllengrotte', 25],
]) {
  test(`1× side-on route projection preserves downhill direction: ${from} to ${to}`, async ({ page }, info) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await stubThirdPartyMapTiles(page);
    await page.goto(`/?renderer=terrain#place=${from}`);
    const map = page.locator('#map');
    const detail = page.locator('#detail-sheet');
    await expect(map).toHaveAttribute('data-spatial-terrain-ready', 'true', { timeout: 35_000 });
    await detail.locator(`[data-route-to="${to}"]`).click();
    await expect(detail.locator('[data-route-profile]')).toHaveAttribute('data-route-profile', `${from}--${to}`);
    await page.locator('[data-map-orientation="tilt"]').click();
    const projection = async () => {
      const value = await map.getAttribute('data-spatial-route-projection');
      return value ? JSON.parse(value) : null;
    };
    await expect.poll(async () => (await projection())?.id, { timeout: 20_000 }).toBe(`${from}--${to}`);
    const evidence = await projection();
    expect(evidence.exaggeration).toBe(1);
    expect(evidence.pitch).toBe(60);
    expect(evidence.start.elevationM - evidence.end.elevationM).toBeGreaterThan(minDrop);
    expect(Math.abs(evidence.end.x - evidence.start.x)).toBeGreaterThan(40);
    expect(evidence.end.y - evidence.start.y).toBeGreaterThan(5);
    for (const point of [evidence.start, evidence.end]) {
      expect(point.x).toBeGreaterThan(0);
      expect(point.x).toBeLessThan(1440);
      expect(point.y).toBeGreaterThan(0);
      expect(point.y).toBeLessThan(900);
    }
    await info.attach('terrain-projection', { body: JSON.stringify(evidence, null, 2), contentType: 'application/json' });
    await info.attach('terrain-side-view', { body: await page.screenshot(), contentType: 'image/png' });
    await page.locator('[data-map-orientation="north"]').click();
    await expect(map).toHaveAttribute('data-spatial-camera-pitch', '0');
    await expect(map).toHaveAttribute('data-spatial-camera-bearing', '0');
    await expect(detail.locator('[data-route-profile]')).toHaveAttribute('data-route-profile', `${from}--${to}`);
  });
}
