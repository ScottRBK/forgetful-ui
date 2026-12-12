// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_UI_HOST,
  DEFAULT_UI_PORT,
  resolveDevServerAddress,
  shouldReuseDevServer,
} from '../../uiAddress'

const HOST_KEY = 'FORGETFUL_UI_HOST'
const PORT_KEY = 'FORGETFUL_UI_PORT'

let savedHost: string | undefined
let savedPort: string | undefined
let savedNodeEnv: string | undefined
let tempDirs: string[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ui-address-'))
  tempDirs.push(dir)
  return dir
}

function writeEnv(dir: string, file: string, key: string, value: string): void {
  writeFileSync(join(dir, file), `${key}=${value}\n`)
}

beforeEach(() => {
  savedHost = process.env[HOST_KEY]
  savedPort = process.env[PORT_KEY]
  savedNodeEnv = process.env.NODE_ENV
  delete process.env[HOST_KEY]
  delete process.env[PORT_KEY]
})

afterEach(() => {
  if (savedHost === undefined) delete process.env[HOST_KEY]
  else process.env[HOST_KEY] = savedHost
  if (savedPort === undefined) delete process.env[PORT_KEY]
  else process.env[PORT_KEY] = savedPort
  if (savedNodeEnv === undefined) delete process.env.NODE_ENV
  else process.env.NODE_ENV = savedNodeEnv
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
  tempDirs = []
})

describe('resolveDevServerAddress defaults', () => {
  it('keeps loopback-only defaults', () => {
    expect(DEFAULT_UI_HOST).toBe('127.0.0.1')
    expect(DEFAULT_UI_PORT).toBe(5174)
    const dir = makeTempDir()
    const resolved = resolveDevServerAddress('development', dir)
    expect(resolved).toEqual({ host: '127.0.0.1', port: 5174, baseURL: 'http://127.0.0.1:5174' })
  })
})

describe('resolveDevServerAddress ports', () => {
  it.each(['nope', '0', '-1', '1.5', '65536'])('rejects invalid port %s', (value) => {
    const dir = makeTempDir()
    process.env[PORT_KEY] = value
    expect(() => resolveDevServerAddress('development', dir)).toThrowError(/FORGETFUL_UI_PORT/)
  })

  it.each(['1', '5174', '65535'])('accepts valid port %s', (value) => {
    const dir = makeTempDir()
    process.env[PORT_KEY] = value
    const resolved = resolveDevServerAddress('development', dir)
    expect(resolved.port).toBe(Number(value))
  })

  it('keeps shell overrides working over the env file', () => {
    const dir = makeTempDir()
    writeEnv(dir, '.env.development.local', PORT_KEY, '5211')
    process.env[PORT_KEY] = '5222'
    const resolved = resolveDevServerAddress('development', dir)
    expect(resolved.port).toBe(5222)
  })

  it('uses the env file when the shell does not set a port', () => {
    const dir = makeTempDir()
    writeEnv(dir, '.env.development.local', PORT_KEY, '5211')
    const resolved = resolveDevServerAddress('development', dir)
    expect(resolved.port).toBe(5211)
  })
})

describe('resolveDevServerAddress hosts', () => {
  it('strips brackets for the bind address but keeps them in the URL', () => {
    const dir = makeTempDir()
    process.env[HOST_KEY] = '[::1]'
    const resolved = resolveDevServerAddress('development', dir)
    expect(resolved.host).toBe('::1')
    expect(resolved.baseURL).toBe(`http://[::1]:${resolved.port}`)
  })

  it('formats a bare IPv6 bind address as a bracketed URL', () => {
    const dir = makeTempDir()
    process.env[HOST_KEY] = '::1'
    const resolved = resolveDevServerAddress('development', dir)
    expect(resolved.host).toBe('::1')
    expect(resolved.baseURL).toBe(`http://[::1]:${resolved.port}`)
  })

  it('maps the wildcard bind address to loopback for the browser URL', () => {
    const dir = makeTempDir()
    process.env[HOST_KEY] = '0.0.0.0'
    const resolved = resolveDevServerAddress('development', dir)
    expect(resolved.host).toBe('0.0.0.0')
    expect(resolved.baseURL).toBe(`http://127.0.0.1:${resolved.port}`)
  })
})

describe('resolveDevServerAddress modes', () => {
  it('reads development and test env files separately', () => {
    const dir = makeTempDir()
    writeEnv(dir, '.env.development.local', PORT_KEY, '5211')
    writeEnv(dir, '.env.test.local', PORT_KEY, '5222')
    process.env.NODE_ENV = 'test'
    expect(resolveDevServerAddress('development', dir).port).toBe(5211)
    expect(resolveDevServerAddress('test', dir).port).toBe(5222)
    expect(resolveDevServerAddress(undefined, dir).port).toBe(5222)
  })

  it('starts the Playwright web server from the development address', () => {
    const config = readFileSync(join(process.cwd(), 'playwright.config.ts'), 'utf8')
    expect(config).toContain("resolveDevServerAddress('development')")
  })
})

describe('dev server reuse', () => {
  it('is off unless explicitly opted in', () => {
    expect(shouldReuseDevServer({})).toBe(false)
    expect(shouldReuseDevServer({ CI: '1' } as NodeJS.ProcessEnv)).toBe(false)
    expect(shouldReuseDevServer({ PLAYWRIGHT_REUSE_DEV_SERVER: '1' })).toBe(true)
  })

  it('requires an explicit opt-in in the Playwright config', () => {
    const config = readFileSync(join(process.cwd(), 'playwright.config.ts'), 'utf8')
    const resolver = readFileSync(join(process.cwd(), 'uiAddress.ts'), 'utf8')
    expect(config).toContain('shouldReuseDevServer')
    expect(resolver).toContain('PLAYWRIGHT_REUSE_DEV_SERVER')
    expect(config).not.toContain('reuseExistingServer: !process.env.CI')
  })
})

describe('shared resolver hygiene', () => {
  it('reads the merged file env instead of layering shell fallbacks', () => {
    const source = readFileSync(join(process.cwd(), 'uiAddress.ts'), 'utf8')
    expect(source).not.toContain('process.env.FORGETFUL_UI_HOST ||')
    expect(source).not.toContain('process.env.FORGETFUL_UI_PORT ||')
  })
})
