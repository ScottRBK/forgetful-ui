import {
  checkoutIdentity,
  fetchCheckoutIdentity,
  identityRefusalMessage,
  resolveDevServerAddress,
  shouldReuseDevServer,
} from './uiAddress'

/**
 * Refuse to reuse a dev server that belongs to a different checkout.
 * Playwright's own reuse check only polls the URL, so when reuse is opted
 * in this setup verifies the served checkout identity first and throws —
 * naming both identities — instead of silently testing the wrong tree.
 * With reuse disabled it is a no-op.
 */
export default async function globalSetup(): Promise<void> {
  if (!shouldReuseDevServer()) return

  const expected = checkoutIdentity()
  const { baseURL } = resolveDevServerAddress('development')
  const result = await fetchCheckoutIdentity(baseURL)
  const refusal = identityRefusalMessage(expected, baseURL, result)
  if (refusal !== null) throw new Error(refusal)
}
