import { defineConfig, devices } from '@playwright/test';

const chrome = process.env.CHROME;

export default defineConfig({
  testDir: '.',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { outputFolder: '../e2e-results/report', open: 'never' }]],
  outputDir: '../e2e-results/artifacts',
  globalSetup: './global-setup.ts',
  use: {
    baseURL: process.env.BASE ?? 'http://localhost:4100',
    locale: 'he-IL',
    timezoneId: 'Asia/Jerusalem',
    screenshot: 'only-on-failure',
    launchOptions: { args: ['--no-sandbox'], ...(chrome ? { executablePath: chrome } : {}) },
  },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    { name: 'desktop', dependencies: ['setup'], testIgnore: /mobile\.spec\.ts/, use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 860 } } },
    { name: 'mobile', dependencies: ['setup'], testMatch: /mobile\.spec\.ts/, use: { ...devices['Pixel 7'] } },
    // iPhone size, touch and user agent on Chromium (emulation only – not real Safari / WebKit).
    { name: 'iphone-emulated', dependencies: ['setup'], testMatch: /mobile\.spec\.ts|public-card\.spec\.ts/, use: { ...devices['iPhone 13'], browserName: 'chromium' } },
    // Real WebKit and Firefox engines: ALL_BROWSERS=1 after `pnpm exec playwright install webkit firefox` (not run in
    // environments where only Chromium is installed).
    ...(process.env.ALL_BROWSERS === '1' ? [
      { name: 'webkit', dependencies: ['setup'], testIgnore: /mobile\.spec\.ts/, use: { ...devices['Desktop Safari'], viewport: { width: 1366, height: 860 } } },
      { name: 'firefox', dependencies: ['setup'], testIgnore: /mobile\.spec\.ts/, use: { ...devices['Desktop Firefox'], viewport: { width: 1366, height: 860 } } },
      { name: 'iphone-webkit', dependencies: ['setup'], testMatch: /mobile\.spec\.ts|public-card\.spec\.ts/, use: { ...devices['iPhone 13'] } },
    ] : []),
  ],
});
