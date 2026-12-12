// Shared dev-server address for vite.config.ts and playwright.config.ts.
// One resolution so the server and the browser suite cannot drift apart:
// the `.env` files already include shell overrides with shell winning,
// both fall back to loopback-only defaults.
import { loadEnv } from 'vite'

export const DEFAULT_UI_HOST = '127.0.0.1'
export const DEFAULT_UI_PORT = 5174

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

function urlHostFor(bindHost: string): string {
  if (bindHost === '0.0.0.0') return DEFAULT_UI_HOST
  if (bindHost === '::') return '::1'
  return bindHost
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
