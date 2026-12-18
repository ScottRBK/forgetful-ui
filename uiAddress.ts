// Shared dev-server address for vite.config.ts and playwright.config.ts.
// One resolution so the server and the browser suite cannot drift apart:
// the `.env` files already include shell overrides with shell winning,
// both fall back to loopback-only defaults. Non-loopback bind hosts are
// rejected unless deliberately opted in (see ALLOW_NONLOOPBACK_HOST_ENV_VAR),
// so a stray FORGETFUL_UI_HOST cannot silently expose the dev server.
import { execFileSync } from 'node:child_process'
import { loadEnv, type Plugin } from 'vite'

export const DEFAULT_UI_HOST = '127.0.0.1'
export const DEFAULT_UI_PORT = 5174
export const ALLOW_NONLOOPBACK_HOST_ENV_VAR = 'FORGETFUL_UI_ALLOW_NONLOOPBACK_HOST'

/** Path the dev server answers with the identity of the checkout serving it. */
export const CHECKOUT_IDENTITY_PATH = '/__checkout_identity__'

export interface CheckoutIdentity {
  root: string
  commit: string
}

/**
 * Identity of the checkout at `envDir`, derived the same way by the server
 * serving it and by a test process deciding whether to reuse that server:
 * the git worktree root and the current commit (`unknown` outside a repo).
 */
export function checkoutIdentity(envDir: string = process.cwd()): CheckoutIdentity {
  try {
    const root = execFileSync('git', ['-C', envDir, 'rev-parse', '--show-toplevel'], {
      encoding: 'utf8',
    }).trim()
    const commit = execFileSync('git', ['-C', envDir, 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
    }).trim()
    return { root, commit }
  } catch {
    return { root: envDir, commit: 'unknown' }
  }
}

/** Vite plugin serving this checkout's identity at CHECKOUT_IDENTITY_PATH. */
export type CheckoutIdentityFetch =
  | { kind: 'ok'; identity: CheckoutIdentity }
  | { kind: 'http-error'; status: number }
  | { kind: 'not-identity-document'; detail: string }

/**
 * Fetch the identity document from a dev server at `baseURL`, classified
 * into the three ways it can fail a reuse check: an HTTP error status, a
 * successful response that is not an identity document (an older server has
 * no identity route, so its SPA fallback answers 200 with HTML), or a valid
 * identity that may or may not match this checkout. Network failures count
 * as not-an-identity-document: nothing at the address identified itself.
 */
export async function fetchCheckoutIdentity(
  baseURL: string,
  fetchFn: typeof fetch = fetch,
): Promise<CheckoutIdentityFetch> {
  let response: Response
  try {
    response = await fetchFn(`${baseURL}${CHECKOUT_IDENTITY_PATH}`, {
      signal: AbortSignal.timeout(5000),
    })
  } catch (error) {
    return {
      kind: 'not-identity-document',
      detail: error instanceof Error ? error.message : String(error),
    }
  }
  if (!response.ok) return { kind: 'http-error', status: response.status }
  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.includes('application/json')) {
    return {
      kind: 'not-identity-document',
      detail: `content-type ${JSON.stringify(contentType)} is not application/json`,
    }
  }
  let body: unknown
  try {
    body = await response.json()
  } catch (error) {
    return {
      kind: 'not-identity-document',
      detail: error instanceof Error ? error.message : String(error),
    }
  }
  const candidate = body as { root?: unknown; commit?: unknown } | null
  if (
    candidate === null ||
    typeof candidate !== 'object' ||
    typeof candidate.root !== 'string' ||
    typeof candidate.commit !== 'string'
  ) {
    return {
      kind: 'not-identity-document',
      detail: `body is not a checkout identity: ${JSON.stringify(body)}`,
    }
  }
  return { kind: 'ok', identity: { root: candidate.root, commit: candidate.commit } }
}

/**
 * The refusal message for reusing a server, or null when the served
 * identity is this checkout. Every failure names the address tried and
 * what this checkout expected, so the developer knows which server to stop.
 */
export function identityRefusalMessage(
  expected: CheckoutIdentity,
  baseURL: string,
  result: CheckoutIdentityFetch,
): string | null {
  if (result.kind === 'ok') {
    if (result.identity.root === expected.root && result.identity.commit === expected.commit) {
      return null
    }
    return [
      `Refusing to reuse the dev server at ${baseURL}: it belongs to a different checkout.`,
      `Expected (this checkout): ${JSON.stringify(expected)}`,
      `Found at ${baseURL}: ${JSON.stringify(result.identity)}`,
      "Stop that server, or start this checkout's dev server on the configured address.",
    ].join('\n')
  }
  if (result.kind === 'http-error') {
    return [
      `Refusing to reuse the dev server at ${baseURL}: checkout identity request failed with HTTP ${result.status}.`,
      `Expected (this checkout): ${JSON.stringify(expected)}`,
      `Found at ${baseURL}: HTTP ${result.status} from ${CHECKOUT_IDENTITY_PATH}`,
      "Stop that server, or start this checkout's dev server on the configured address.",
    ].join('\n')
  }
  return [
    `Refusing to reuse the dev server at ${baseURL}: the server at that address did not return an identity document, so it is either an older dev server or not this project.`,
    `Expected JSON at ${baseURL}${CHECKOUT_IDENTITY_PATH} from this checkout: ${JSON.stringify(expected)}`,
    `Found: ${result.detail}`,
    "Stop that server, or start this checkout's dev server on the configured address.",
  ].join('\n')
}

export function checkoutIdentityPlugin(identity: CheckoutIdentity = checkoutIdentity()): Plugin {
  return {
    name: 'checkout-identity',
    configureServer(server) {
      server.middlewares.use(CHECKOUT_IDENTITY_PATH, (_request, response) => {
        response.setHeader('content-type', 'application/json')
        response.end(JSON.stringify(identity))
      })
    },
  }
}

function stripBrackets(host: string): string {
  const trimmed = host.trim()
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    return trimmed.slice(1, -1).trim()
  }
  return trimmed
}

function formatHostForUrl(host: string): string {
  return host.includes(':') && !host.startsWith('[') ? `[${host}]` : host
}

// Only reachable for a wildcard bind deliberately allowed via the opt-in
// above; a wildcard bind is also reachable over loopback, so the browser
// suite can keep using its loopback URL in that case.
function urlHostFor(bindHost: string): string {
  if (bindHost === '0.0.0.0' || bindHost === '0') return DEFAULT_UI_HOST
  if (bindHost === '::' || bindHost === '::0' || bindHost === '0:0:0:0:0:0:0:0') return '::1'
  return bindHost
}

function isLoopbackIPv4(host: string): boolean {
  const parts = host.split('.')
  if (parts.length !== 4) return false
  const octets: number[] = []
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return false
    const octet = Number(part)
    if (octet > 255) return false
    octets.push(octet)
  }
  return octets[0] === 127
}

function isLoopbackIPv6(host: string): boolean {
  const halves = host.split('::')
  if (halves.length > 2) return false
  const parseSide = (side: string): number[] | undefined => {
    if (side === '') return []
    const groups: number[] = []
    for (const part of side.split(':')) {
      if (!/^[0-9a-f]{1,4}$/.test(part)) return undefined
      groups.push(Number.parseInt(part, 16))
    }
    return groups
  }
  const left = parseSide(halves[0] ?? '')
  const right = halves.length === 2 ? parseSide(halves[1] ?? '') : undefined
  if (left === undefined || (halves.length === 2 && right === undefined)) return false
  if (right !== undefined && left.length + right.length >= 8) return false
  const groups =
    right === undefined
      ? left
      : [...left, ...Array<number>(8 - left.length - right.length).fill(0), ...right]
  if (groups.length !== 8) return false
  return groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1
}

function isLoopbackHost(host: string): boolean {
  const lower = host.trim().toLowerCase()
  if (lower === 'localhost') return true
  if (lower.includes(':')) return isLoopbackIPv6(lower)
  return isLoopbackIPv4(lower)
}

function assertLoopbackHost(rawHost: string, host: string, allowNonLoopbackHost: boolean): void {
  // '*' is rejected even with the opt-in: it names no address a browser can
  // open, and 0.0.0.0 already covers the wildcard bind with a usable URL.
  if (host === '*') {
    throw new Error(
      `Invalid FORGETFUL_UI_HOST ${JSON.stringify(rawHost)}: '*' is not a usable bind host; use 0.0.0.0 for a wildcard bind, which the suite reaches over loopback.`,
    )
  }
  if (allowNonLoopbackHost || isLoopbackHost(host)) return
  throw new Error(
    [
      `Invalid FORGETFUL_UI_HOST ${JSON.stringify(rawHost)}:`,
      `bind host ${JSON.stringify(host)} is not loopback.`,
      'The development server must bind to a loopback host',
      '(127.0.0.1, ::1 or localhost); this prototype is not for public deployment.',
      `To allow a non-loopback host deliberately, set ${ALLOW_NONLOOPBACK_HOST_ENV_VAR}=1`,
      'in the shell or .env, as well as FORGETFUL_UI_HOST.',
    ].join(' '),
  )
}

function parsePort(raw: string): number {
  const trimmed = raw.trim()
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`Invalid FORGETFUL_UI_PORT ${JSON.stringify(raw)}: expected an integer 1-65535`)
  }
  const port = Number(trimmed)
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid FORGETFUL_UI_PORT ${JSON.stringify(raw)}: expected an integer 1-65535`)
  }
  return port
}

export function resolveDevServerAddress(mode?: string, envDir: string = process.cwd()) {
  const fileEnv = loadEnv(mode ?? process.env.NODE_ENV ?? 'development', envDir, '')
  const rawHost = fileEnv.FORGETFUL_UI_HOST || DEFAULT_UI_HOST
  const host = stripBrackets(rawHost)
  if (host.trim() === '') {
    throw new Error(
      `Invalid FORGETFUL_UI_HOST ${JSON.stringify(rawHost)}: host is empty, so no usable URL can be formed. Leave it unset for ${DEFAULT_UI_HOST}:${DEFAULT_UI_PORT}.`,
    )
  }
  const allowNonLoopbackHost = fileEnv[ALLOW_NONLOOPBACK_HOST_ENV_VAR]?.trim() === '1'
  assertLoopbackHost(rawHost, host, allowNonLoopbackHost)
  const rawPortValue = fileEnv.FORGETFUL_UI_PORT
  const rawPort =
    rawPortValue === undefined || rawPortValue.trim() === ''
      ? String(DEFAULT_UI_PORT)
      : rawPortValue
  const port = parsePort(rawPort)
  const baseURL = `http://${formatHostForUrl(urlHostFor(host))}:${port}`
  return { host, port, baseURL }
}

export function shouldReuseDevServer(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.PLAYWRIGHT_REUSE_DEV_SERVER === '1'
}
