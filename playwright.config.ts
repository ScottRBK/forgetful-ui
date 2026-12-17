import { defineConfig, devices } from '@playwright/test'
import { resolveDevServerAddress, shouldReuseDevServer } from './uiAddress'

const { baseURL } = resolveDevServerAddress('development')

export default defineConfig({
  globalSetup: './playwright.global-setup.ts',
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: '/tmp/forgetful-ui-playwright-results',
  use: {
    baseURL,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  webServer: {
    command: 'npm run dev',
    url: baseURL,
    reuseExistingServer: shouldReuseDevServer(),
    timeout: 120_000,
  },
  projects: [
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
    },
  ],
})
