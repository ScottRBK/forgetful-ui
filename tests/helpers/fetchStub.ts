import { vi } from 'vitest'

export interface StubRequest {
  url: URL
  method: string
  signal: AbortSignal | null
  body: string | null
}

export type StubHandler = (request: StubRequest) => Response | Promise<Response>

export interface RouteStub {
  match: RegExp | string
  handler: StubHandler
}

export interface FetchStub {
  requests: StubRequest[]
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

export function installFetchStub(routes: RouteStub[]): FetchStub {
  const requests: StubRequest[] = []

  const stub = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const url = new URL(rawUrl, window.location.origin)
    const request: StubRequest = {
      url,
      method: init?.method ?? 'GET',
      signal: init?.signal ?? null,
      body: typeof init?.body === 'string' ? init.body : null,
    }
    requests.push(request)

    // Default neighbourhood answer for suites that never stubbed the
    // graph endpoint: the detail surface now reaches records through
    // the focused graph, so a one-node subgraph centred on the
    // requested record keeps those suites on the same record fetch
    // they already stub. Explicit subgraph routes still win (they
    // are searched first).
    const subgraphFallback: RouteStub =
      url.pathname === '/api/v1/graph/subgraph'
        ? {
            match: '/api/v1/graph/subgraph',
            handler: (request) => {
              const nodeId = request.url.searchParams.get('node_id') ?? 'memory_1'
              const cut = nodeId.lastIndexOf('_')
              const type = cut > 0 ? nodeId.slice(0, cut) : 'memory'
              const id = cut > 0 ? nodeId.slice(cut + 1) : '1'
              return jsonResponse({
                nodes: [{ id: nodeId, type, label: `Record ${id}`, depth: 0, data: {} }],
                edges: [],
                meta: {
                  center_node_id: nodeId,
                  depth: 1,
                  node_types: [type],
                  max_nodes: 25,
                  edge_count: 0,
                  truncated: false,
                },
              })
            },
          }
        : (null as unknown as RouteStub)
    const route = [...routes, ...(subgraphFallback ? [subgraphFallback] : [])].find((candidate) =>
      typeof candidate.match === 'string'
        ? url.pathname === candidate.match
        : candidate.match.test(url.pathname),
    )

    if (!route) {
      throw new Error(`Unexpected fetch: ${request.method} ${url.pathname}${url.search}`)
    }

    return route.handler(request)
  })

  vi.stubGlobal('fetch', stub)
  return { requests }
}

export function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

export function pagedResponse<T>(items: T[], request: StubRequest, key: string): Response {
  const limit = Number(request.url.searchParams.get('limit') ?? 20)
  const offset = Number(request.url.searchParams.get('offset') ?? 0)
  return jsonResponse({
    [key]: items.slice(offset, offset + limit),
    total: items.length,
    limit,
    offset,
  })
}

/** Returns the given rows with pagination metadata echoed from the request URL. */
export function echoPageResponse<T>(
  items: T[],
  request: StubRequest,
  key: string,
  total?: number,
): Response {
  const limit = Number(request.url.searchParams.get('limit') ?? 20)
  const offset = Number(request.url.searchParams.get('offset') ?? 0)
  return jsonResponse({
    [key]: items,
    total: total ?? items.length,
    limit,
    offset,
  })
}
