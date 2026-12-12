import { expect, test } from '@playwright/test'

test('serves this branch app, not a foreign checkout', async ({ page }) => {
  await page.goto('/#/memories')
  await expect(page.locator('body')).not.toContainText('FOREIGN CHECKOUT')
  await expect(page.locator('#root')).toBeAttached()
  await expect(page).toHaveTitle(/Forgetful/)
})
