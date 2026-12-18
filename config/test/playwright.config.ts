import { resolve } from 'node:path'

import { defineConfig } from '@playwright/test'

/**
 * Playwright configuration for Electron e2e testing.
 * See https://playwright.dev/docs/test-configuration
 */
const ROOT_DIR = resolve(__dirname, '../..')

export default defineConfig({
  // Look for test files in the smoke directory
  testDir: resolve(ROOT_DIR, 'tests/e2e/smoke'),

  // Global timeout for each test
  timeout: 60000,

  // Assertion timeout
  expect: {
    timeout: 10000
  },

  // Electron apps should run tests sequentially to avoid conflicts
  fullyParallel: false,
  workers: 1,

  // Fail the build on CI if you accidentally left test.only in the source code
  forbidOnly: !!process.env.CI,

  // Retry on CI only
  retries: process.env.CI ? 2 : 0,

  // Reporter configuration
  reporter: [['html', { outputFolder: resolve(ROOT_DIR, 'playwright-report') }], ['list']],

  // Global setup and teardown
  globalSetup: resolve(ROOT_DIR, 'tests/e2e/smoke/globalSetup.ts'),
  globalTeardown: resolve(ROOT_DIR, 'tests/e2e/smoke/globalTeardown.ts'),

  // Output directory for test artifacts
  outputDir: resolve(ROOT_DIR, 'test-results'),

  // Shared settings for all tests
  use: {
    // Collect trace when retrying the failed test
    trace: 'retain-on-failure',

    // Take screenshot only on failure
    screenshot: 'only-on-failure',

    // Record video only on failure
    video: 'retain-on-failure',

    // Action timeout
    actionTimeout: 15000,

    // Navigation timeout
    navigationTimeout: 30000
  },

  // Single project for Electron testing
  projects: [
    {
      name: 'electron',
      testMatch: '**/*.test.ts'
    }
  ]
})
