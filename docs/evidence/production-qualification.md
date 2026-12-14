# Production qualification protocol (BPK-QA-01 / BPK-QA-02)

This is a repeatable qualification procedure, not a release certificate.
Existing Chromium CI remains the main repository gate. Run the separate
matrix against a built preview and then the deployed custom origin; the
deployed run must identify the actual manifest revision, not the checkout.
The matrix stubs third-party map imagery, not the local DGM1 DEM or routes.
Screenshots are review evidence rather than pixel goldens.

## Automated runs

From an isolated clean checkout with the pinned package dependencies:

    export BERGPARK_SOURCE_REVISION=$(git rev-parse HEAD)
    export SOURCE_DATE_EPOCH=$(git show -s --format=%ct HEAD)
    pnpm run check
    pnpm exec playwright test -c playwright.qualification.config.js

After a deployment (substitute the actual deployed 40-character commit):

    BERGPARK_E2E_BASE_URL=https://bergpark.fkr.dev \
      BERGPARK_QA_EXPECT_REVISION="$BERGPARK_SOURCE_REVISION" \
      BERGPARK_QA_OUTPUT=test-results-production \
      pnpm exec playwright test -c playwright.qualification.config.js

On a Playwright-supported platform, install the lockfile-matched Firefox
and WebKit engines using the project's pnpm executable:

    pnpm exec playwright install --with-deps firefox webkit
    BERGPARK_QA_ENGINE=firefox BERGPARK_QA_OUTPUT=test-results-firefox \
      pnpm exec playwright test -c playwright.qualification.config.js
    BERGPARK_QA_ENGINE=webkit BERGPARK_QA_OUTPUT=test-results-webkit \
      pnpm exec playwright test -c playwright.qualification.config.js

Repeat against production using BERGPARK_E2E_BASE_URL and the expected
revision as above. Desktop WebKit is not iOS Safari. Browser emulation is
not physical-device evidence. Cross-engine cases cover the Leaflet path,
route profile, warmed offline, keyboard/axe and synthetic fallback/GPS;
the full terrain matrix remains Chromium-specific. Keep HTML reports and
attachments outside git; archive them together with the command, exit
status, date and engine version. Each successful checkpoint attaches PNG
and JSON with origin, manifest revision, viewport, language, motion,
renderer dataset and semantic assertions. A failed assertion invalidates
the corresponding view even if a screenshot looks plausible.

## Baseline qualification — 2026-12-14

The public runtime manifest reported `c6bbc41ee8720e2c9fdc937050c60e4efbe11e8d`; CI [34973157086](https://github.com/fkr-0/bergpark/actions/runs/34973157086) and Pages [34973157017](https://github.com/fkr-0/bergpark/actions/runs/34973157017) were green for that revision. This is not evidence for a later checkout or deployment.

- Repository gate at the baseline with the initial matrix: 130 Node, 2 Vitest and 87 Python tests passed, with lint, production build and runtime-artifact validation.
- Public-origin Chromium desktop canonical-view run: 1/1 test passed (39.5 s). The JSON and five PNG attachments recorded side/axial bearings, Schloss, Löwenburg and Aquädukt. DGM1 control elevations: lower 417.484 m; upper 527.024 m; positive rise 109.540 m, above the 60 m threshold. The wide screenshots are not by themselves adequate visual proof of the original close side-view incident.
- Initial local full matrix: desktop canonical views, desktop visitor journey and mobile canonical views advanced without a reported failure. The mobile English/reduced-motion route-to-terrain case failed while DGM1 readiness remained pending and the browser closed. The run did not produce a final complete report; it must not be counted as green. Rerun this case independently before adjudicating whether the pending state is a resource issue or a product defect.
- Independent public-origin Chromium rerun (three cases, 41.1 s): mobile EN/reduced-motion route-to-terrain failed again, this time explicitly settling to `data-spatial-terrain-ready=flat` rather than `true`; keyboard/axe plus explicit WebGL fallback and denied/coarse synthetic GPS each passed. The mobile failure is therefore reproducible without the interrupted local runner. A narrow route camera can move the DGM1 control points outside the DEM cache before the startup rise check has settled. The candidate fix holds the route camera fit until that proof succeeds or fails closed while keeping route identity/source active; qualification of the fix is separate from the deployed baseline.
- The physical-device/AT rows remain pending. The local host lacked the exact lockfile-matched Firefox and WebKit binaries; the attempted installation did not complete during a disk-quota error. No alternative engine pass is claimed.

## Candidate regression qualification

- Local patched route-to-terrain mobile English/reduced-motion journey passed independently (1/1, 9.6 s), against the same case which failed on the public baseline. The route camera defers its fit until the terrain control check settles, and route identity remains active.
- Local patched canonical views passed for desktop German and mobile English/reduced-motion (2/2, 60 s). The exact terrain controls are projected with MapLibre's actual terrain-aware projection and live elevation samples at the settled camera pose. Side orientation requires the upper control to appear above and right of the lower one, with a positive numeric rise of at least 60 m. Axial orientation requires the vertical span to exceed the horizontal span. Landmark identity is asserted before dismissing the detail overlay for unobstructed map evidence.
- These are dirty candidate preview runs, built with the baseline revision metadata, not clean commit or production qualification. Repeat the full repository gate, the entire new matrix and deployed-origin smoke at the final clean revision before closing BPK-QA-01.

## External qualification — owner evidence required

Perform on one supported physical iPhone/iPad with Safari and a representative
physical Android with its normal browser. Record actual OS and browser
versions, hardware model, tested URL, manifest source_revision, time, network
conditions, install state, power mode, battery percentage and available device
diagnostics. Use the same revision on both devices.

| Case | Procedure | Required observation |
| --- | --- | --- |
| Install/offline | Install from the browser, open a place, route and tree; wait for warm cache, close app, disable network, reopen from home screen and follow a saved deep link. | Shell and warmed canonical content reopen, no HTML substituted for data. |
| Terrain/fallback | Open canonical cascades side and axial views plus Schloss, Löwenburg and Aquädukt, toggle Leaflet and terrain with a route active. Repeat with unavailable terrain if practical. | Positive relief, readable and explicit fallback, stable place/route identity, no unusable canvas. |
| GPS denied | Deny location at OS/browser level and use manual index and route. | No misleading automatic location; manual browsing remains usable. |
| GPS coarse | Disable precise location where supported and use near-place flow. | Uncertain fix does not falsely trigger a precise geofence; note actual displayed accuracy if available. |
| GPS stale | Warm a location fix, disable location/network, move or wait, then resume; record time and reported fix age where observable. | No false claim of a current precise fix; document any stale activation. |
| Keyboard and AT | Desktop Firefox with actual screen reader, iOS VoiceOver, Android TalkBack; navigate index, place, route, language, layer controls, dismiss detail, return focus and offline status. | Meaningful names, focus order and announcements, no keyboard trap or blocking defect. Axe alone is not AT proof. |
| Sustained use | Run terrain/navigation for 10–15 minutes, alternate route/layers, background and resume; record battery and device diagnostics at start/end and during repeated operations. | No sustained worsening memory trend, crash, severe thermal throttling or disproportionate drain; report actual observations, not guessed universal thresholds. |

### Evidence slots (not executed by the December 14 worker)

| Target | Status | Device/browser/revision | Evidence / findings |
| --- | --- | --- | --- |
| Physical iOS Safari + VoiceOver | External / pending | — | — |
| Physical Android + TalkBack | External / pending | — | — |
| Desktop real assistive technology + keyboard | External / pending | — | — |
| Physical thermal/battery/GPU-memory sessions | External / pending | — | — |
| Physical denied/coarse/stale GPS | External / pending | — | — |

For each row attach dated screenshots, diagnostics where available and a
short observation. Mark unavailable diagnostics as unavailable, not zero.
A manual pass requires an actual execution and reviewer identification.
Do not close BPK-QA-02 based on synthetic browser fixtures.
