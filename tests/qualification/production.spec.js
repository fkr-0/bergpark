import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { captureRuntimeErrors, stubThirdPartyMapTiles } from '../e2e/test-support.js';

const mapOf = (page) => page.locator('#map');
const engine = process.env.BERGPARK_QA_ENGINE ?? 'chromium';
function originType(url) {
  const parsed = new URL(url);
  if (parsed.origin === 'https://bergpark.fkr.dev') return 'deployed';
  if (['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)) return 'local-preview';
  return 'external-preview';
}

async function record(page, info, name, invariant) {
  const response = await page.request.get(new URL('./data/runtime-manifest.json', page.url()).href);
  expect(response.ok()).toBe(true);
  const manifest = await response.json();
  const revision = manifest.release_metadata?.source_revision;
  expect(revision).toMatch(/^[a-f0-9]{40}$/);
  if (process.env.BERGPARK_QA_EXPECT_REVISION) {
    expect(revision).toBe(process.env.BERGPARK_QA_EXPECT_REVISION);
  }
  const state = await mapOf(page).evaluate((element) => ({ ...element.dataset }));
  await info.attach(`${name}-evidence`, {
    body: JSON.stringify({
      originType: originType(page.url()),
      url: page.url(), revision, engine, viewport: page.viewportSize(),
      language: await page.locator('html').getAttribute('lang'),
      reducedMotion: await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches),
      invariant, outcome: 'pass', state,
    }, null, 2),
    contentType: 'application/json',
  });
  await info.attach(`${name}-screenshot`, {
    body: await page.screenshot({ animations: 'disabled' }),
    contentType: 'image/png',
  });
}

async function verifiedTerrain(page) {
  const map = mapOf(page);
  await expect(map).toHaveAttribute('data-spatial-renderer', 'terrain');
  await expect(map).toHaveAttribute('data-spatial-terrain-ready', 'true', { timeout: 35_000 });
  await expect(map).toHaveAttribute('data-spatial-terrain-verified', 'cascades-rise');
  const rise = await map.evaluate((element) => ({
    lower: Number(element.dataset.spatialTerrainLowerM),
    upper: Number(element.dataset.spatialTerrainUpperM),
    rise: Number(element.dataset.spatialTerrainRiseM),
  }));
  expect(rise.lower).toBeGreaterThan(150);
  expect(rise.rise).toBeGreaterThanOrEqual(60);
  expect(rise.upper - rise.lower).toBeCloseTo(rise.rise, 2);
  return rise;
}

async function open(page, path) {
  await stubThirdPartyMapTiles(page);
  await page.goto(path);
}

for (const variant of [
  { name: 'desktop-de', width: 1440, height: 900, lang: 'de', reducedMotion: 'no-preference' },
  { name: 'mobile-en-reduced', width: 390, height: 844, lang: 'en', reducedMotion: 'reduce' },
]) {
  test.describe(variant.name, () => {
    test.use({ viewport: { width: variant.width, height: variant.height }, reducedMotion: variant.reducedMotion });
    test('canonical terrain landmarks and cascades relief', async ({ page }, info) => {
      test.skip(engine !== 'chromium', 'Full terrain matrix uses the existing Chromium WebGL authority');
      await open(page, '/?renderer=terrain');
      const map = mapOf(page);
      await verifiedTerrain(page);
      if (variant.lang === 'en') await page.locator('#language').click();
      await expect(page.locator('html')).toHaveAttribute('lang', variant.lang);
      const canvas = map.locator('.maplibregl-canvas');
      await expect(canvas).toBeVisible();
      await page.goto('/?renderer=terrain#place=kaskaden');
      await expect(page.locator('#detail-sheet h2')).toContainText(/Kaskaden|Cascades/);
      await page.locator('[data-action="close-detail"]').click();
      await expect(page.locator('#detail-sheet')).toBeHidden();
      const projection = async () => {
        const value = await map.getAttribute('data-spatial-cascades-projection');
        return value ? JSON.parse(value) : null;
      };
      await expect.poll(async () => (await projection())?.zoom ?? 0).toBeGreaterThanOrEqual(16);
      if (variant.width < 600) {
        await canvas.press('-');
        await expect.poll(async () => (await projection())?.zoom ?? 100).toBeLessThanOrEqual(15.1);
      }
      for (const pitch of [55, 60]) {
        await canvas.press('Shift+ArrowUp');
        await expect.poll(async () => (await projection())?.pitch).toBeCloseTo(pitch, 0);
      }
      const projectedControls = async () => {
        const value = await projection();
        expect(value).not.toBeNull();
        for (const control of [value.lower, value.upper]) {
          expect(control.x).toBeGreaterThan(0);
          expect(control.x).toBeLessThan(variant.width);
          expect(control.y).toBeGreaterThan(0);
          expect(control.y).toBeLessThan(variant.height);
        }
        expect(value.upper.elevationM - value.lower.elevationM).toBeGreaterThanOrEqual(60);
        return value;
      };
      // Navigate using the real MapLibre keyboard handler, not a mocked map.
      // Its compass reflects the actual bearing and pitch.
      const compass = map.locator('.maplibregl-ctrl-compass .maplibregl-ctrl-icon');
      const bearing = () => compass.evaluate((element) => {
        const rotations = [...element.style.transform.matchAll(/rotateZ\((-?[\d.]+)deg\)/g)];
        return Math.abs(Number(rotations.at(-1)?.[1]));
      });
      await expect.poll(bearing).toBe(0);
      for (let step = 1; step <= 12; step += 1) {
        await canvas.press('Shift+ArrowRight');
        await expect.poll(bearing).toBeCloseTo(step * 15, 0);
        if (step === 6) {
          await verifiedTerrain(page);
          await expect.poll(async () => Math.abs((await projection())?.bearing ?? 0)).toBeCloseTo(90, 0);
          const axial = await projectedControls();
          expect(Math.abs(axial.upper.y - axial.lower.y)).toBeGreaterThan(Math.abs(axial.upper.x - axial.lower.x));
          await record(page, info, 'cascades-axial', axial);
        }
      }
      await verifiedTerrain(page);
      await expect.poll(async () => Math.abs((await projection())?.bearing ?? 0)).toBeCloseTo(180, 0);
      const side = await projectedControls();
      expect(side.upper.x - side.lower.x).toBeGreaterThan(20);
      expect(side.lower.y - side.upper.y).toBeGreaterThan(8);
      await record(page, info, 'cascades-side', side);
      for (const [id, heading] of [['schloss', /Schloss|Palace/], ['loewenburg', /Löwenburg/], ['aquaedukt', /Aquädukt|Aqueduct/]]) {
        await page.goto(`/?renderer=terrain#place=${id}`);
        await verifiedTerrain(page);
        await expect(page).toHaveURL(new RegExp(`#place=${id}$`));
        await expect(page.locator('#detail-sheet h2')).toContainText(heading);
        await page.locator('[data-action="close-detail"]').click();
        await expect(page.locator('#detail-sheet')).toBeHidden();
        await expect(map.locator(`[data-place-id="${id}"]`)).toBeInViewport();
        if (id === 'aquaedukt') {
          await expect(map).toHaveAttribute('data-spatial-heritage-rendered', 'true', { timeout: 20_000 });
          await expect(map).toHaveAttribute('data-spatial-heritage-depth', 'shared');
        }
        await record(page, info, id, { canonicalPlace: id, terrainVerified: true });
      }
    });

    test('visitor identity, route evidence, layers and warmed offline', async ({ page, context }, info) => {
      const errors = captureRuntimeErrors(page);
      await open(page, '/#place=herkules');
      const map = mapOf(page);
      await expect(map).toHaveAttribute('data-spatial-renderer', 'leaflet');
      if (variant.lang === 'en') await page.locator('#language').click();
      await expect(page.locator('html')).toHaveAttribute('lang', variant.lang);
      const detail = page.locator('#detail-sheet');
      const route = detail.locator('[data-route-to]').first();
      await expect(route).toBeVisible();
      await route.click();
      const profile = detail.locator('[data-route-profile]');
      await expect(profile).toContainText('DGM1');
      await profile.locator('[data-route-profile-load]').click();
      await expect(profile.locator('polyline')).toBeVisible();
      const routeId = await profile.getAttribute('data-route-profile');
      expect(routeId).toBeTruthy();
      await record(page, info, 'route-leaflet', { routeId, elevation: 'DGM1' });
      if (engine === 'chromium') {
        await page.locator('#renderer-switch').click();
        await verifiedTerrain(page);
        await expect(profile).toHaveAttribute('data-route-profile', routeId);
        await expect(page).toHaveURL(/#place=herkules$/);
        await record(page, info, 'route-terrain', { routeId, canonicalPlace: 'herkules' });
        await page.locator('#renderer-switch').click();
        await expect(map).toHaveAttribute('data-spatial-renderer', 'leaflet');
        await expect(profile).toHaveAttribute('data-route-profile', routeId);
      }
      await page.goto('/');
      await expect(map).toHaveAttribute('data-supplemental-data', 'ready');
      await page.getByRole('button', { name: /^(Bäume|Trees)$/ }).click();
      await expect(page.locator('[data-tree-id]').first()).toBeVisible();
      await page.getByRole('button', { name: /^(Karte|Map)$/ }).click();
      await page.locator('#visitor-layer-control summary').click();
      await page.locator('#visitor-layer-control input[value="bench"]').check();
      await expect(page.locator('#visitor-layer-control input[value="bench"]')).toBeChecked();
      await record(page, info, 'visitor-layers', { treeIndex: true, benchEnabled: true });
      await page.evaluate(async () => navigator.serviceWorker.ready);
      await page.reload();
      await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
      await context.setOffline(true);
      try {
        await page.goto('/#place=herkules');
        await expect(map).toHaveAttribute('data-spatial-renderer', 'leaflet');
        await expect(detail.locator('h2')).toContainText(/Herkules|Hercules/);
        await expect(map).toHaveAttribute('data-supplemental-data', 'ready');
        // Record after restoring connectivity: manifest metadata is requested
        // by the Playwright API client, not the offline browser.
        await info.attach('offline-reopen', { body: await page.screenshot(), contentType: 'image/png' });
      } finally {
        await context.setOffline(false);
      }
      expect(errors.filter((error) => error.startsWith('pageerror:'))).toEqual([]);
      await record(page, info, 'offline-reopen', { canonicalPlace: 'herkules', offlineReopen: true });
    });
  });
}

test('keyboard detail and explicit usable terrain fallback', async ({ page }, info) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function getContext(kind, ...args) {
      return kind === 'webgl2' ? null : original.call(this, kind, ...args);
    };
  });
  await open(page, '/');
  const marker = page.locator('.bergpark-marker-wrap').first();
  await marker.focus();
  await marker.press('Enter');
  const detail = page.locator('#detail-sheet');
  await expect(detail).toBeVisible();
  const scan = await new AxeBuilder({ page }).include('#detail-sheet').analyze();
  expect(scan.violations.filter(({ impact }) => ['serious', 'critical'].includes(impact))).toEqual([]);
  const identity = new URL(page.url()).hash;
  expect(identity).toMatch(/^#place=/);
  await page.locator('#renderer-switch').click();
  await expect(mapOf(page)).toHaveAttribute('data-spatial-renderer', 'leaflet');
  await expect(mapOf(page)).toHaveAttribute('data-spatial-fallback-reason', 'webgl2-unavailable');
  expect(new URL(page.url()).hash).toBe(identity);
  await expect(detail).toBeVisible();
  await record(page, info, 'keyboard-fallback', { identity, seriousAxeViolations: 0, fallback: 'webgl2-unavailable' });
});

test('denied and coarse GPS fixes leave manual selection available (synthetic provider)', async ({ page }, info) => {
  await page.addInitScript(() => {
    let calls = 0;
    navigator.geolocation.watchPosition = (success, failure) => {
      calls += 1;
      if (calls === 1) queueMicrotask(() => failure({ code: 1, message: 'permission denied fixture' }));
      else queueMicrotask(() => success({
        timestamp: Date.now(),
        coords: { latitude: 51.3161018, longitude: 9.3932069, accuracy: 100, heading: null, speed: null },
      }));
      return calls;
    };
    navigator.geolocation.clearWatch = () => {};
  });
  await open(page, '/');
  const map = mapOf(page);
  await expect(map).toHaveAttribute('data-spatial-renderer', 'leaflet');
  const locate = page.locator('#locate');
  await locate.click();
  await expect(page.locator('#map-status')).toContainText(/Standort nicht verfügbar|Location is unavailable/);
  await locate.click();
  await locate.click();
  await expect(page.locator('#map-status')).toContainText(/GPS-Navigation aktiv|GPS navigation active/);
  await expect(page).not.toHaveURL(/#place=/);
  const marker = page.locator('.bergpark-marker-wrap').first();
  await marker.focus();
  await marker.press('Enter');
  await expect(page.locator('#detail-sheet')).toBeVisible();
  await record(page, info, 'gps-synthetic', { denied: 'manual fallback', coarseAccuracyM: 100, manualSelection: true });
});
