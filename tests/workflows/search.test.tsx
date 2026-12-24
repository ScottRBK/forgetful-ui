import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import App from '../../src/App'
import { parseRoute } from '../../src/router'
import {
  echoPageResponse,
  installFetchStub,
  jsonResponse,
  pagedResponse,
  type RouteStub,
} from '../helpers/fetchStub'
import { memory, project } from '../helpers/synthetic'

// The standalone search page is gone: its address resolves to graph
// state (the memories panel with the query applied). Entity results
// from the old global search have no graph equivalent; the entities
// panel takes the same query on its own (covered below).
const connectionRoutes: RouteStub[] = [
  { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
  {
    match: '/api/v1/auth/info',
    handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
  },
  {
    match: '/api/v1/projects',
    handler: (request) => pagedResponse([project(7, 'Synthetic project')], request, 'projects'),
  },
]

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true })
  window.localStorage.clear()
})

describe('legacy search address', () => {
  it('parses to the search panel with the query as a graph parameter', () => {
    const route = parseRoute('#/search?q=acme')
    expect(route.kind).toBe('graph')
    if (route.kind !== 'graph') throw new Error('expected graph route')
    expect(route.browser).toBe('search')
    expect(route.q).toBe('acme')
    expect(route.focus).toBeNull()
  })

  it('opens the search panel filtered by the search query', async () => {
    window.history.replaceState(null, '', '/#/search?q=acme')
    const fetcher = installFetchStub([
      ...connectionRoutes,
      {
        match: '/api/v1/graph/subgraph',
        handler: () =>
          jsonResponse({
            nodes: [
              {
                id: 'memory_101',
                type: 'memory',
                label: 'Acme hit memory',
                depth: 0,
                data: { id: 101, title: 'Acme hit memory', importance: 5 },
              },
            ],
            edges: [],
            meta: { center_node_id: 'memory_101', depth: 1, truncated: false },
          }),
      },
      {
        match: '/api/v1/memories/101',
        handler: () => jsonResponse(memory(101, { title: 'Acme hit memory' })),
      },
      {
        match: '/api/v1/memories',
        handler: (request) =>
          echoPageResponse([memory(101, { title: 'Acme hit memory' })], request, 'memories', 1),
      },
      {
        match: '/api/v1/entities',
        handler: (request) => echoPageResponse([], request, 'entities', 0),
      },
    ])

    render(<App />)

    expect(await screen.findByRole('button', { name: /Acme hit memory/ })).toBeInTheDocument()
    expect(await screen.findByText('No entities match')).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'Graph canvas' })).toBeInTheDocument()
    const listRequest = fetcher.requests
      .filter((request) => request.url.pathname === '/api/v1/memories')
      .at(-1)
    expect(listRequest?.url.searchParams.get('q')).toBe('acme')
    await userEvent.click(screen.getByRole('button', { name: /Acme hit memory/ }))
    // In-place selection: no navigation, detail opens in the right column.
    expect(window.location.hash).not.toContain('node=memory_101')
    expect(await screen.findByRole('heading', { name: 'Acme hit memory' })).toBeInTheDocument()
  })

  it('updates the graph query when the panel search is submitted', async () => {
    window.history.replaceState(null, '', '/#/graph?browser=memories')
    installFetchStub([
      ...connectionRoutes,
      {
        match: '/api/v1/memories',
        handler: (request) =>
          echoPageResponse([memory(101, { title: 'Panel hit memory' })], request, 'memories', 1),
      },
    ])

    render(<App />)
    const user = userEvent.setup()
    const search = await screen.findByLabelText('Search memories')
    await user.type(search, 'beta')
    await user.click(screen.getByRole('button', { name: 'Apply search' }))

    await waitFor(() => {
      expect(window.location.hash).toContain('q=beta')
    })
    expect(window.location.hash).toContain('browser=memories')
    expect(await screen.findByRole('link', { name: 'Panel hit memory' })).toBeInTheDocument()
  })

  it('opens the entities panel filtered by q as the entity-search equivalent', async () => {
    window.history.replaceState(null, '', '/#/graph?browser=entities&q=acme')
    const fetcher = installFetchStub([
      ...connectionRoutes,
      {
        match: '/api/v1/entities',
        handler: (request) =>
          echoPageResponse(
            [
              {
                id: 9,
                name: 'Acme entity',
                entity_type: 'Organization',
                custom_type: null,
                notes: '',
                tags: [],
                aka: [],
                project_ids: [7],
                created_at: '2026-01-01T00:00:00Z',
                updated_at: '2026-01-02T00:00:00Z',
              },
            ],
            request,
            'entities',
            1,
          ),
      },
    ])

    render(<App />)

    expect(await screen.findByRole('link', { name: /Acme entity/ })).toBeInTheDocument()
    const listRequest = fetcher.requests
      .filter((request) => request.url.pathname === '/api/v1/entities')
      .at(-1)
    expect(listRequest?.url.searchParams.get('q')).toBe('acme')
  })
})
