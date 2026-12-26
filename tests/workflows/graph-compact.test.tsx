import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import App from '../../src/App'
import { graphHref, graphRouteHref, parseRoute } from '../../src/router'
import { installFetchStub, jsonResponse, type RouteStub } from '../helpers/fetchStub'
import { memory, project } from '../helpers/synthetic'

function baseRoutes(extra: RouteStub[] = []): RouteStub[] {
  return [
    ...extra,
    { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
    {
      match: '/api/v1/auth/info',
      handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
    },
    {
      match: '/.well-known',
      handler: () =>
        jsonResponse({
          schema_version: 1,
          capabilities: { planning: true, skills: true, files: true, activity_stream: false },
        }),
    },
    {
      match: '/api/v1/projects',
      handler: () =>
        jsonResponse({
          projects: [project(7, 'Synthetic project')],
          total: 1,
          limit: 100,
          offset: 0,
        }),
    },
    {
      match: /^\/api\/v1\/memories\/\d+$/,
      handler: (request) => jsonResponse(memory(Number(request.url.pathname.split('/').at(-1)))),
    },
  ]
}

const compactMeta = (over: Record<string, unknown> = {}) => ({
  memory_count: 1,
  total_memory_count: 3,
  offset: 0,
  limit: 2,
  has_more: true,
  entity_count: 0,
  project_count: 1,
  document_count: 0,
  code_artifact_count: 0,
  file_count: 0,
  skill_count: 0,
  plan_count: 0,
  task_count: 0,
  edge_count: 1,
  projection: 'compact',
  sampled: true,
  truncated: true,
  max_nodes: 2,
  nodes_total: 4,
  edges_total: 2,
  totals: { memory: 3, project: 1 },
  collection_limits: {
    mode: 'bounded',
    limit_per_type: 2000,
    truncated: false,
    truncated_types: [],
    totals: { memory: 3, project: 1 },
  },
  ...over,
})

describe('compact graph projection', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('loads the overview in one compact request and reports the sample honestly', async () => {
    window.history.replaceState(null, '', '/#/graph')
    const fetcher = installFetchStub(
      baseRoutes([
        {
          match: '/api/v1/graph',
          handler: (request) => {
            const maxNodes = Number(request.url.searchParams.get('max_nodes') ?? 2)
            const all = [
              memory(101, { title: 'Compact memory one' }),
              memory(102, { title: 'Compact memory two' }),
              memory(103, { title: 'Compact memory three' }),
            ]
            const _kept = all.slice(0, Math.min(maxNodes, 2))
            if (maxNodes <= 2) {
              return jsonResponse({
                nodes: [
                  {
                    id: 'memory_101',
                    type: 'memory',
                    label: 'Compact memory one',
                    data: { importance: 5 },
                  },
                  { id: 'project_7', type: 'project', label: 'Synthetic project', data: {} },
                ],
                edges: [
                  { id: 'e1', source: 'memory_101', target: 'project_7', type: 'memory_project' },
                ],
                meta: compactMeta(),
              })
            }
            return jsonResponse({
              nodes: [
                ...all.map((m) => ({
                  id: `memory_${m.id}`,
                  type: 'memory',
                  label: m.title,
                  data: { importance: 5 },
                })),
                { id: 'project_7', type: 'project', label: 'Synthetic project', data: {} },
              ],
              edges: [
                { id: 'e1', source: 'memory_101', target: 'project_7', type: 'memory_project' },
              ],
              meta: compactMeta({
                sampled: false,
                truncated: false,
                has_more: false,
                max_nodes: maxNodes,
              }),
            })
          },
        },
      ]),
    )
    render(<App />)
    expect(await screen.findByText(/not complete — sampled view/)).toBeInTheDocument()
    expect(screen.getByText(/showing 2 of 4 nodes/)).toBeInTheDocument()
    expect(screen.queryByText(/· complete ·/)).not.toBeInTheDocument()
    const graphRequests = fetcher.requests.filter((r) => r.url.pathname === '/api/v1/graph')
    expect(graphRequests).toHaveLength(1)
    expect(graphRequests[0]?.url.searchParams.get('projection')).toBe('compact')

    await userEvent.setup().click(screen.getByRole('button', { name: 'Load more memories' }))
    await waitFor(() =>
      expect(fetcher.requests.filter((r) => r.url.pathname === '/api/v1/graph')).toHaveLength(2),
    )
    expect(await screen.findByText(/Compact memory three/)).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.queryByText(/not complete — sampled view/)).not.toBeInTheDocument(),
    )
  })

  it('falls back to the paginated walk when the server ignores the projection', async () => {
    window.history.replaceState(null, '', '/#/graph')
    const fetcher = installFetchStub(
      baseRoutes([
        {
          match: '/api/v1/graph',
          handler: (request) => {
            const offset = Number(request.url.searchParams.get('offset') ?? 0)
            return jsonResponse({
              nodes: [
                {
                  id: 'memory_101',
                  type: 'memory',
                  label: 'Paginated memory',
                  data: { id: 101, importance: 5 },
                },
              ],
              edges: [],
              meta: {
                memory_count: 1,
                total_memory_count: 1,
                offset,
                limit: Number(request.url.searchParams.get('limit') ?? 100),
                has_more: false,
                entity_count: 0,
                project_count: 0,
                document_count: 0,
                code_artifact_count: 0,
                file_count: 0,
                skill_count: 0,
                plan_count: 0,
                task_count: 0,
                edge_count: 0,
              },
            })
          },
        },
      ]),
    )
    render(<App />)
    expect(await screen.findByText(/Paginated memory/)).toBeInTheDocument()
    const graphRequests = fetcher.requests.filter((r) => r.url.pathname === '/api/v1/graph')
    // One compact probe, then the paginated first page.
    expect(graphRequests.length).toBeGreaterThanOrEqual(2)
    expect(graphRequests[0]?.url.searchParams.get('projection')).toBe('compact')
    expect(graphRequests[1]?.url.searchParams.get('projection')).toBeNull()
  })

  it('falls back to the paginated walk when the projection request is refused', async () => {
    window.history.replaceState(null, '', '/#/graph')
    const fetcher = installFetchStub(
      baseRoutes([
        {
          match: '/api/v1/graph',
          handler: (request) => {
            if (request.url.searchParams.get('projection') === 'compact') {
              return jsonResponse({ error: 'Invalid projection: compact' }, 400)
            }
            const offset = Number(request.url.searchParams.get('offset') ?? 0)
            return jsonResponse({
              nodes: [
                {
                  id: 'memory_101',
                  type: 'memory',
                  label: 'Fallback memory',
                  data: { id: 101, importance: 5 },
                },
              ],
              edges: [],
              meta: {
                memory_count: 1,
                total_memory_count: 1,
                offset,
                limit: Number(request.url.searchParams.get('limit') ?? 100),
                has_more: false,
                entity_count: 0,
                project_count: 0,
                document_count: 0,
                code_artifact_count: 0,
                file_count: 0,
                skill_count: 0,
                plan_count: 0,
                task_count: 0,
                edge_count: 0,
              },
            })
          },
        },
      ]),
    )
    render(<App />)
    expect(await screen.findByText(/Fallback memory/)).toBeInTheDocument()
    expect(fetcher.requests.filter((r) => r.url.pathname === '/api/v1/graph')).toHaveLength(2)
  })
})

describe('overview load modes', () => {
  const pagedCorpus = (total: number) =>
    Array.from({ length: total }, (_, i) => ({
      id: `memory_${1000 + i}`,
      type: 'memory',
      label: `Paged memory ${i}`,
      data: { id: 1000 + i, importance: 5 },
    }))

  function pagedHandler(total: number, tracker: { inFlight: number; max: number }) {
    const corpus = pagedCorpus(total)
    return async (request: { url: URL }) => {
      tracker.inFlight += 1
      tracker.max = Math.max(tracker.max, tracker.inFlight)
      await new Promise((resolve) => setTimeout(resolve, 25))
      tracker.inFlight -= 1
      const offset = Number(request.url.searchParams.get('offset') ?? 0)
      const limit = Number(request.url.searchParams.get('limit') ?? 100)
      const slice = corpus.slice(offset, offset + limit)
      return jsonResponse({
        nodes: slice,
        edges: [],
        meta: {
          memory_count: slice.length,
          total_memory_count: total,
          offset,
          limit: slice.length,
          has_more: offset + limit < total,
          entity_count: 0,
          project_count: 0,
          document_count: 0,
          code_artifact_count: 0,
          file_count: 0,
          skill_count: 0,
          plan_count: 0,
          task_count: 0,
          edge_count: 0,
        },
      })
    }
  }

  const graphOffsets = (fetcher: ReturnType<typeof installFetchStub>) =>
    fetcher.requests
      .filter(
        (r) => r.url.pathname === '/api/v1/graph' && r.url.searchParams.get('projection') === null,
      )
      .map((r) => Number(r.url.searchParams.get('offset') ?? 0))

  it('sequential mode pages one at a time in offset order', async () => {
    window.history.replaceState(null, '', '/#/graph?load=sequential')
    const tracker = { inFlight: 0, max: 0 }
    const fetcher = installFetchStub(
      baseRoutes([{ match: '/api/v1/graph', handler: pagedHandler(450, tracker) }]),
    )
    render(<App />)
    expect(await screen.findByText(/Paged memory 449/)).toBeInTheDocument()
    expect(graphOffsets(fetcher)).toEqual([0, 100, 200, 300, 400])
    expect(tracker.max).toBe(1)
  })

  it('parallel mode honours the batch size as the in-flight cap', async () => {
    window.history.replaceState(null, '', '/#/graph?load=parallel&batch=2')
    const tracker = { inFlight: 0, max: 0 }
    const fetcher = installFetchStub(
      baseRoutes([{ match: '/api/v1/graph', handler: pagedHandler(450, tracker) }]),
    )
    render(<App />)
    expect(await screen.findByText(/Paged memory 449/)).toBeInTheDocument()
    expect(graphOffsets(fetcher).sort((a, b) => a - b)).toEqual([0, 100, 200, 300, 400])
    expect(tracker.max).toBe(2)
  })

  it('parallel batch of four keeps four pages in flight', async () => {
    window.history.replaceState(null, '', '/#/graph?load=parallel&batch=4')
    const tracker = { inFlight: 0, max: 0 }
    installFetchStub(baseRoutes([{ match: '/api/v1/graph', handler: pagedHandler(450, tracker) }]))
    render(<App />)
    expect(await screen.findByText(/Paged memory 449/)).toBeInTheDocument()
    expect(tracker.max).toBe(4)
  })

  it('toggling cross-page in a paged mode does not change the request pattern', async () => {
    const run = async (hash: string) => {
      window.history.replaceState(null, '', hash)
      const tracker = { inFlight: 0, max: 0 }
      const fetcher = installFetchStub(
        baseRoutes([{ match: '/api/v1/graph', handler: pagedHandler(250, tracker) }]),
      )
      const { unmount } = render(<App />)
      expect(await screen.findByText(/Paged memory 249/)).toBeInTheDocument()
      const offsets = graphOffsets(fetcher)
      const count = fetcher.requests.filter((r) => r.url.pathname === '/api/v1/graph').length
      unmount()
      return { offsets, count, max: tracker.max }
    }
    const on = await run('/#/graph?load=sequential')
    const off = await run('/#/graph?load=sequential&cross=0')
    expect(off).toEqual(on)
  })

  it('forces cross-page on and disabled under the compact projection', async () => {
    window.history.replaceState(null, '', '/#/graph?cross=0')
    installFetchStub(
      baseRoutes([
        {
          match: '/api/v1/graph',
          handler: () =>
            jsonResponse({
              nodes: [
                {
                  id: 'memory_101',
                  type: 'memory',
                  label: 'Compact forced memory',
                  data: { id: 101, importance: 5 },
                },
              ],
              edges: [],
              meta: compactMeta({ sampled: false, truncated: false, has_more: false }),
            }),
        },
      ]),
    )
    render(<App />)
    expect(await screen.findByText(/Compact forced memory/)).toBeInTheDocument()
    const boxes = screen.getAllByLabelText('Cross-page links')
    expect(boxes.length).toBeGreaterThan(0)
    for (const box of boxes) {
      expect(box).toBeDisabled()
      expect(box).toBeChecked()
    }
  })

  it('says so in the interface when compact falls back to the walk', async () => {
    window.history.replaceState(null, '', '/#/graph')
    installFetchStub(
      baseRoutes([
        {
          match: '/api/v1/graph',
          handler: (request) => {
            const offset = Number(request.url.searchParams.get('offset') ?? 0)
            return jsonResponse({
              nodes: [
                {
                  id: 'memory_101',
                  type: 'memory',
                  label: 'Walk fallback memory',
                  data: { id: 101, importance: 5 },
                },
              ],
              edges: [],
              meta: {
                memory_count: 1,
                total_memory_count: 1,
                offset,
                limit: Number(request.url.searchParams.get('limit') ?? 100),
                has_more: false,
                entity_count: 0,
                project_count: 0,
                document_count: 0,
                code_artifact_count: 0,
                file_count: 0,
                skill_count: 0,
                plan_count: 0,
                task_count: 0,
                edge_count: 0,
              },
            })
          },
        },
      ]),
    )
    render(<App />)
    expect(
      await screen.findByText(/compact projection unavailable from this server/),
    ).toBeInTheDocument()
  })
})

describe('load-mode switching during an active load', () => {
  it('cancels the previous mode load when the mode changes mid-flight via the address', async () => {
    window.history.replaceState(null, '', '/#/graph')
    let compactSignal: AbortSignal | null = null
    const fetcher = installFetchStub(
      baseRoutes([
        {
          match: '/api/v1/graph',
          handler: async (request: { url: URL; signal: AbortSignal | null }) => {
            if (request.url.searchParams.get('projection') === 'compact') {
              compactSignal = request.signal
              await new Promise((resolve) => setTimeout(resolve, 500))
              return jsonResponse({
                nodes: [
                  {
                    id: 'memory_201',
                    type: 'memory',
                    label: 'Compact late memory',
                    data: { id: 201, importance: 5 },
                  },
                ],
                edges: [],
                meta: compactMeta({
                  memory_count: 1,
                  total_memory_count: 1,
                  sampled: false,
                  truncated: false,
                  has_more: false,
                }),
              })
            }
            const offset = Number(request.url.searchParams.get('offset') ?? 0)
            return jsonResponse({
              nodes: [
                {
                  id: 'memory_202',
                  type: 'memory',
                  label: 'Sequential switched memory',
                  data: { id: 202, importance: 5 },
                },
              ],
              edges: [],
              meta: {
                memory_count: 1,
                total_memory_count: 1,
                offset,
                limit: Number(request.url.searchParams.get('limit') ?? 100),
                has_more: false,
                entity_count: 0,
                project_count: 0,
                document_count: 0,
                code_artifact_count: 0,
                file_count: 0,
                skill_count: 0,
                plan_count: 0,
                task_count: 0,
                edge_count: 0,
              },
            })
          },
        },
      ]),
    )
    render(<App />)
    // The compact probe is in flight when the address switches mode
    // (the combobox is disabled during a load; this is the same
    // transition a back/forward or pasted link makes).
    await waitFor(() =>
      expect(
        fetcher.requests.some(
          (r) =>
            r.url.pathname === '/api/v1/graph' &&
            r.url.searchParams.get('projection') === 'compact',
        ),
      ).toBe(true),
    )
    await act(async () => {
      window.location.hash = '/graph?load=sequential'
    })
    expect(
      await screen.findByRole('button', { name: /Sequential switched memory/ }),
    ).toBeInTheDocument()
    // The abandoned compact load was cancelled, not merely ignored:
    // its transport signal is aborted, and its late answer never
    // reaches the graph.
    await waitFor(() => expect(compactSignal?.aborted).toBe(true))
    await new Promise((resolve) => setTimeout(resolve, 600))
    expect(screen.queryByRole('button', { name: /Compact late memory/ })).toBeNull()
    expect(screen.getByLabelText('Load mode')).toHaveValue('sequential')
  })
})

describe('multi-anchor focus in the address', () => {
  it('parses repeated node parameters into a focus set', () => {
    const route = parseRoute('#/graph?node=memory_101&node=project_7&depth=2')
    expect(route.kind).toBe('graph')
    if (route.kind !== 'graph') throw new Error('expected a graph route')
    expect(route.focuses).toEqual([
      { type: 'memory', id: 101 },
      { type: 'project', id: 7 },
    ])
    expect(route.depth).toBe(2)
  })

  it('keeps single-node and legacy memory addresses working, deduped', () => {
    const single = parseRoute('#/graph?node=memory_101')
    if (single.kind !== 'graph') throw new Error('expected a graph route')
    expect(single.focuses).toEqual([{ type: 'memory', id: 101 }])
    const legacy = parseRoute('#/graph?memory=9')
    if (legacy.kind !== 'graph') throw new Error('expected a graph route')
    expect(legacy.focuses).toEqual([{ type: 'memory', id: 9 }])
    const dupe = parseRoute('#/graph?node=memory_101&node=memory_101&node=bad')
    if (dupe.kind !== 'graph') throw new Error('expected a graph route')
    expect(dupe.focuses).toEqual([{ type: 'memory', id: 101 }])
    const overview = parseRoute('#/graph')
    if (overview.kind !== 'graph') throw new Error('expected a graph route')
    expect(overview.focuses).toEqual([])
  })

  it('serialises a focus set as repeated node parameters and round-trips', () => {
    const href = graphHref({
      focuses: [
        { type: 'memory', id: 101 },
        { type: 'project', id: 7 },
      ],
      depth: 2,
    })
    expect(href).toContain('node=memory_101')
    expect(href).toContain('node=project_7')
    const roundTripped = parseRoute(href)
    if (roundTripped.kind !== 'graph') throw new Error('expected a graph route')
    expect(roundTripped.focuses).toEqual([
      { type: 'memory', id: 101 },
      { type: 'project', id: 7 },
    ])
    expect(roundTripped.depth).toBe(2)
    // Clearing the set drops every node parameter.
    const overview = parseRoute('#/graph?node=memory_101&node=project_7')
    if (overview.kind !== 'graph') throw new Error('expected a graph route')
    const cleared = graphRouteHref(overview, { focuses: [] })
    expect(cleared).not.toContain('node=')
  })
})

describe('canonical compact addresses', () => {
  it('omits load and cross entirely for the compact default', () => {
    expect(graphHref({ loadMode: 'compact', crossPageEdges: false })).toBe('#/graph')
    expect(graphHref({ loadMode: 'sequential', crossPageEdges: false })).toBe(
      '#/graph?cross=0&load=sequential',
    )
    expect(graphHref({ loadMode: 'parallel', batchSize: 6 })).toBe('#/graph?load=parallel')
    expect(graphHref({ loadMode: 'parallel', batchSize: 3 })).toBe('#/graph?load=parallel&batch=3')
  })

  const mixedHandler = (request: { url: URL }) => {
    if (request.url.searchParams.get('projection') === 'compact') {
      return jsonResponse({
        nodes: [
          {
            id: 'memory_101',
            type: 'memory',
            label: 'Compact canonical memory',
            data: { id: 101, importance: 5 },
          },
        ],
        edges: [],
        meta: compactMeta({ sampled: false, truncated: false, has_more: false }),
      })
    }
    const offset = Number(request.url.searchParams.get('offset') ?? 0)
    return jsonResponse({
      nodes: [
        {
          id: 'memory_101',
          type: 'memory',
          label: 'Compact canonical memory',
          data: { id: 101, importance: 5 },
        },
      ],
      edges: [],
      meta: {
        memory_count: 1,
        total_memory_count: 1,
        offset,
        limit: Number(request.url.searchParams.get('limit') ?? 100),
        has_more: false,
        entity_count: 0,
        project_count: 0,
        document_count: 0,
        code_artifact_count: 0,
        file_count: 0,
        skill_count: 0,
        plan_count: 0,
        task_count: 0,
        edge_count: 0,
      },
    })
  }

  it('switching from sequential with cross=0 to compact clears both parameters', async () => {
    window.history.replaceState(null, '', '/#/graph?load=sequential&cross=0')
    installFetchStub(baseRoutes([{ match: '/api/v1/graph', handler: mixedHandler }]))
    render(<App />)
    expect(await screen.findByText(/Compact canonical memory/)).toBeInTheDocument()
    const user = userEvent.setup()
    await user.selectOptions(screen.getByLabelText('Load mode'), 'compact')
    await waitFor(() => expect(window.location.hash).not.toContain('load='))
    expect(window.location.hash).not.toContain('cross=')
  })

  it('canonicalizes an explicit load=compact&cross=0 address on load', async () => {
    window.history.replaceState(null, '', '/#/graph?load=compact&cross=0')
    installFetchStub(baseRoutes([{ match: '/api/v1/graph', handler: mixedHandler }]))
    render(<App />)
    expect(await screen.findByText(/Compact canonical memory/)).toBeInTheDocument()
    await waitFor(() => expect(window.location.hash).not.toContain('load='))
    expect(window.location.hash).not.toContain('cross=')
  })
})
