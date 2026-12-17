import { expect, test } from '@playwright/test'
import { checkoutIdentity, fetchCheckoutIdentity, resolveDevServerAddress } from '../../uiAddress'

test('serves this checkout identity, not a foreign checkout', async ({ page }) => {
  const { baseURL } = resolveDevServerAddress('development')
  const result = await fetchCheckoutIdentity(baseURL)
  expect(
    result.kind,
    result.kind === 'ok'
      ? 'identity document is well-formed'
      : `dev server at ${baseURL} did not return a valid identity document (${result.kind})`,
  ).toBe('ok')
  if (result.kind === 'ok') {
    expect(result.identity).toEqual(checkoutIdentity())
  }

  await page.goto('/#/memories')
  await expect(page.locator('#root')).toBeAttached()
  await expect(page).toHaveTitle(/Forgetful/)
})
