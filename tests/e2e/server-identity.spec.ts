import { expect, test } from '@playwright/test'
import { checkoutIdentity, fetchCheckoutIdentity, resolveDevServerAddress } from '../../uiAddress'

// Identity only, by design: no navigation. Loading the app would fire its
// API calls at whatever FORGETFUL_API_URL the dev proxy points at, which
// this spec neither needs nor may touch. The identity document is the
// whole subject of the test.
test('serves this checkout identity, not a foreign checkout', async () => {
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
})
