// Shared dev-server address for vite.config.ts and playwright.config.ts.
// One resolution so the server and the browser suite cannot drift apart:
// shell environment wins over the `.env` file, both fall back to loopback-only defaults.
import { loadEnv } from 'vite'

export const DEFAULT_UI_HOST = '127.0.0.1'
export const DEFAULT_UI_PORT = 5174

function formatHost(host: string): string {
  return host.includes(':') && !host.startsWith('[') ? `[${host}]` : host
}

export function resolveDevServerAddress(mode?: string) {
  const fileEnv = loadEnv(mode ?? process.env.NODE_ENV ?? 'development', process.cwd(), '')
  const host = process.env.FORGETFUL_UI_HOST || fileEnv.FORGETFUL_UI_HOST || DEFAULT_UI_HOST
  const port =
    Number(process.env.FORGETFUL_UI_PORT || fileEnv.FORGETFUL_UI_PORT || DEFAULT_UI_PORT) ||
    DEFAULT_UI_PORT
  return { host, port, baseURL: `http://${formatHost(host)}:${port}` }
}
