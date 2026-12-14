import { defineConfig, devices } from '@playwright/test';

const external = process.env.BERGPARK_E2E_BASE_URL;
const port = process.env.BERGPARK_QA_PORT ?? '4186';
const baseURL = external ?? `http://127.0.0.1:${port}`;
const engine = process.env.BERGPARK_QA_ENGINE ?? 'chromium';
const evidenceRoot = process.env.BERGPARK_QA_OUTPUT ?? 'test-results-qualification';
const projects = {
  chromium: { ...devices['Desktop Chrome'] },
  firefox: { ...devices['Desktop Firefox'] },
  webkit: { ...devices['Desktop Safari'] },
};
if (!Object.hasOwn(projects, engine)) throw new Error('Unsupported qualification engine');

export default defineConfig({
  testDir: './tests/qualification',
  workers: 1,
  retries: 0,
  timeout: 90_000,
  outputDir: evidenceRoot,
  reporter: [['line'], ['html', { outputFolder: evidenceRoot + '-report', open: 'never' }]],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    serviceWorkers: 'allow',
    ...projects[engine],
  },
  webServer: external ? undefined : {
    command: `pnpm exec vite preview --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
  },
});
