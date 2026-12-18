// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CHECKOUT_IDENTITY_PATH,
  checkoutIdentity,
  DEFAULT_UI_HOST,
  DEFAULT_UI_PORT,
  fetchCheckoutIdentity,
  identityRefusalMessage,
  resolveDevServerAddress,
  shouldReuseDevServer,
} from '../../uiAddress'

const HOST_KEY = 'FORGETFUL_UI_HOST'
const PORT_KEY = 'FORGETFUL_UI_PORT'
const ALLOW_NONLOOPBACK_KEY = 'FORGETFUL_UI_ALLOW_NONLOOPBACK_HOST'

let savedHost: string | undefined
let savedPort: string | undefined
let savedAllowNonLoopback: string | undefined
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
  savedAllowNonLoopback = process.env[ALLOW_NONLOOPBACK_KEY]
  savedNodeEnv = process.env.NODE_ENV
  delete process.env[HOST_KEY]
  delete process.env[PORT_KEY]
  delete process.env[ALLOW_NONLOOPBACK_KEY]
})

afterEach(() => {
  if (savedHost === undefined) delete process.env[HOST_KEY]
  else process.env[HOST_KEY] = savedHost
  if (savedPort === undefined) delete process.env[PORT_KEY]
  else process.env[PORT_KEY] = savedPort
  if (savedAllowNonLoopback === undefined) delete process.env[ALLOW_NONLOOPBACK_KEY]
  else process.env[ALLOW_NONLOOPBACK_KEY] = savedAllowNonLoopback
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

  it.each([
    ['127.0.0.1', '127.0.0.1', 'http://127.0.0.1'],
    ['127.0.0.2', '127.0.0.2', 'http://127.0.0.2'],
    ['::1', '::1', 'http://[::1]'],
    ['[::1]', '::1', 'http://[::1]'],
    ['0:0:0:0:0:0:0:1', '0:0:0:0:0:0:0:1', 'http://[0:0:0:0:0:0:0:1]'],
    ['localhost', 'localhost', 'http://localhost'],
  ] as const)('accepts loopback host %s', (input, expectedHost, expectedOrigin) => {
    const dir = makeTempDir()
    process.env[HOST_KEY] = input
    const resolved = resolveDevServerAddress('development', dir)
    expect(resolved.host).toBe(expectedHost)
    expect(resolved.baseURL).toBe(`${expectedOrigin}:${resolved.port}`)
  })

  it.each(['0.0.0.0', '::', '[::]', '[0.0.0.0]', '192.168.1.10', '10.0.0.5', '*'])(
    'rejects non-loopback host %s by default',
    (value) => {
      const dir = makeTempDir()
      process.env[HOST_KEY] = value
      expect(() => resolveDevServerAddress('development', dir)).toThrowError(/FORGETFUL_UI_HOST/)
      expect(() => resolveDevServerAddress('development', dir)).toThrowError(/loopback/)
    },
  )

  it('names the offending host and the deliberate opt-in in the error', () => {
    const dir = makeTempDir()
    process.env[HOST_KEY] = '192.168.1.10'
    let message = ''
    try {
      resolveDevServerAddress('development', dir)
    } catch (error) {
      message = error instanceof Error ? error.message : String(error)
    }
    expect(message).toContain('192.168.1.10')
    expect(message).toContain('FORGETFUL_UI_HOST')
    expect(message).toContain('loopback')
    expect(message).toContain('FORGETFUL_UI_ALLOW_NONLOOPBACK_HOST=1')
  })

  it('maps the wildcard bind address to loopback for the browser URL when allowed', () => {
    const dir = makeTempDir()
    process.env[HOST_KEY] = '0.0.0.0'
    process.env[ALLOW_NONLOOPBACK_KEY] = '1'
    const resolved = resolveDevServerAddress('development', dir)
    expect(resolved.host).toBe('0.0.0.0')
    expect(resolved.baseURL).toBe(`http://127.0.0.1:${resolved.port}`)
  })

  it('allows a LAN host only when non-loopback binding is explicitly opted in', () => {
    const dir = makeTempDir()
    process.env[HOST_KEY] = '192.168.1.10'
    process.env[ALLOW_NONLOOPBACK_KEY] = '1'
    const resolved = resolveDevServerAddress('development', dir)
    expect(resolved.host).toBe('192.168.1.10')
    expect(resolved.baseURL).toBe(`http://192.168.1.10:${resolved.port}`)
  })

  it.each(['0', 'true'])('still rejects a wildcard host when the opt-in is %s', (value) => {
    const dir = makeTempDir()
    process.env[HOST_KEY] = '0.0.0.0'
    process.env[ALLOW_NONLOOPBACK_KEY] = value
    expect(() => resolveDevServerAddress('development', dir)).toThrowError(/FORGETFUL_UI_HOST/)
  })

  it('allows a wildcard host opted in from the env file', () => {
    const dir = makeTempDir()
    writeFileSync(
      join(dir, '.env.development.local'),
      `${HOST_KEY}=0.0.0.0\n${ALLOW_NONLOOPBACK_KEY}=1\n`,
    )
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

  it('starts the Playwright web server from the development address', async () => {
    process.env[PORT_KEY] = '5311'
    vi.resetModules()
    const config = (await import('../../playwright.config')).default as {
      use?: { baseURL?: string }
      webServer?: { url?: string }
    }
    expect(config.use?.baseURL).toBe('http://127.0.0.1:5311')
    expect(config.webServer?.url).toBe('http://127.0.0.1:5311')
  })
})

describe('dev server reuse', () => {
  it('is off unless explicitly opted in', () => {
    expect(shouldReuseDevServer({})).toBe(false)
    expect(shouldReuseDevServer({ CI: '1' } as NodeJS.ProcessEnv)).toBe(false)
    expect(shouldReuseDevServer({ PLAYWRIGHT_REUSE_DEV_SERVER: '1' })).toBe(true)
  })

  it('requires an explicit opt-in in the Playwright config', async () => {
    type WebServerConfig = { reuseExistingServer?: boolean }
    delete process.env.PLAYWRIGHT_REUSE_DEV_SERVER
    vi.resetModules()
    const off = (await import('../../playwright.config')).default as {
      webServer?: WebServerConfig
    }
    expect(off.webServer?.reuseExistingServer).toBe(false)

    process.env.PLAYWRIGHT_REUSE_DEV_SERVER = '1'
    vi.resetModules()
    const on = (await import('../../playwright.config')).default as {
      webServer?: WebServerConfig
    }
    expect(on.webServer?.reuseExistingServer).toBe(true)
  })
})

describe('shared resolver hygiene', () => {
  it('reads the merged file env instead of layering shell fallbacks', () => {
    const dir = makeTempDir()
    writeEnv(dir, '.env.development.local', PORT_KEY, '5211')
    process.env[PORT_KEY] = '5311'
    // Shell wins over the file value in the one merged resolution.
    expect(resolveDevServerAddress('development', dir).port).toBe(5311)
    delete process.env[PORT_KEY]
    expect(resolveDevServerAddress('development', dir).port).toBe(5211)
  })
})

describe('checkout identity', () => {
  it('rejects a wildcard host even when non-loopback binding is opted in', () => {
    const dir = makeTempDir()
    process.env[HOST_KEY] = '*'
    process.env[ALLOW_NONLOOPBACK_KEY] = '1'
    expect(() => resolveDevServerAddress('development', dir)).toThrowError(/0\.0\.0\.0/)
  })

  it('names this checkout from inside the repository', () => {
    const identity = checkoutIdentity(process.cwd())
    // Always true, with or without git metadata: a root, and a commit that is
    // either a real hash or the documented unknown marker.
    expect(typeof identity.root).toBe('string')
    expect(identity.root.length).toBeGreaterThan(0)
    expect(identity.commit === 'unknown' || /^[0-9a-f]{40}$/.test(identity.commit)).toBe(true)

    // When git metadata is present here, resolution must find it exactly: a
    // wrong commit or root must fail loudly, not hide behind the fallback.
    // When git cannot answer at all (hermetic builds carry no .git), the
    // documented fallback is the only correct answer.
    let gitHead: string | null = null
    let gitRoot: string | null = null
    try {
      gitHead = execFileSync('git', ['-C', process.cwd(), 'rev-parse', 'HEAD'], {
        encoding: 'utf8',
      }).trim()
      gitRoot = execFileSync('git', ['-C', process.cwd(), 'rev-parse', '--show-toplevel'], {
        encoding: 'utf8',
      }).trim()
    } catch {
      gitHead = null
      gitRoot = null
    }
    if (gitHead !== null && gitRoot !== null) {
      expect(identity).toEqual({ root: gitRoot, commit: gitHead })
    } else {
      expect(identity).toEqual({ root: process.cwd(), commit: 'unknown' })
    }
  })

  it('falls back to the directory and an unknown commit outside a repository', () => {
    const dir = makeTempDir()
    expect(checkoutIdentity(dir)).toEqual({ root: dir, commit: 'unknown' })
  })

  it('exposes a dedicated identity path', () => {
    expect(CHECKOUT_IDENTITY_PATH).toBe('/__checkout_identity__')
  })
})

describe('checkout identity fetch classification', () => {
  const expected = { root: '/some/checkout', commit: 'a'.repeat(40) }
  const baseURL = 'http://127.0.0.1:5311'

  function stubFetch(response: Response): typeof fetch {
    return (async () => response) as typeof fetch
  }

  it('classifies an HTTP error status separately', async () => {
    const result = await fetchCheckoutIdentity(
      baseURL,
      stubFetch(new Response('nope', { status: 404 })),
    )
    expect(result).toEqual({ kind: 'http-error', status: 404 })
    const message = identityRefusalMessage(expected, baseURL, result)
    expect(message).toContain('HTTP 404')
    expect(message).toContain(baseURL)
    expect(message).toContain('Expected (this checkout)')
  })

  it('classifies the HTML SPA fallback as not an identity document', async () => {
    const result = await fetchCheckoutIdentity(
      baseURL,
      stubFetch(
        new Response('<!doctype html><html><title>Forgetful</title></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
      ),
    )
    expect(result.kind).toBe('not-identity-document')
    if (result.kind === 'not-identity-document') {
      expect(result.detail).toContain('application/json')
    }
    const message = identityRefusalMessage(expected, baseURL, result)
    expect(message).toContain('did not return an identity document')
    expect(message).toContain('older dev server or not this project')
    expect(message).toContain(baseURL)
  })

  it('classifies a JSON body of the wrong shape as not an identity document', async () => {
    const result = await fetchCheckoutIdentity(
      baseURL,
      stubFetch(
        new Response(JSON.stringify({ hello: 'world' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    )
    expect(result.kind).toBe('not-identity-document')
  })

  it('accepts a matching identity and names both sides on a mismatch', async () => {
    const matching = await fetchCheckoutIdentity(
      baseURL,
      stubFetch(
        new Response(JSON.stringify(expected), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    )
    expect(matching).toEqual({ kind: 'ok', identity: expected })
    expect(identityRefusalMessage(expected, baseURL, matching)).toBeNull()

    const foreign = { root: '/other/checkout', commit: 'b'.repeat(40) }
    const message = identityRefusalMessage(expected, baseURL, { kind: 'ok', identity: foreign })
    expect(message).toContain('belongs to a different checkout')
    expect(message).toContain(JSON.stringify(expected))
    expect(message).toContain(JSON.stringify(foreign))
  })
})

describe('wildcard and empty hosts', () => {
  it.each([
    ['0', 'http://127.0.0.1'],
    ['::0', 'http://[::1]'],
    ['0:0:0:0:0:0:0:0', 'http://[::1]'],
  ] as const)('maps wildcard host %s to a loopback URL when opted in', (value, expectedOrigin) => {
    const dir = makeTempDir()
    process.env[HOST_KEY] = value
    process.env[ALLOW_NONLOOPBACK_KEY] = '1'
    const resolved = resolveDevServerAddress('development', dir)
    expect(resolved.baseURL).toBe(`${expectedOrigin}:${resolved.port}`)
  })

  it.each([['   '], ['[]'], ['[  ]']] as const)('rejects empty host %j by name', (value) => {
    const dir = makeTempDir()
    process.env[HOST_KEY] = value
    process.env[ALLOW_NONLOOPBACK_KEY] = '1'
    expect(() => resolveDevServerAddress('development', dir)).toThrowError(/host is empty/)
  })
})
