import { render, screen, waitFor, within } from '@testing-library/react'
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

describe('graph search obsolete indicator', () => {
  it('marks obsolete memory hits with the same Obsolete indicator as the memory browser', async () => {
    // q drives the rs32 panel; sq + graphObsolete=all drive the
    // projection-layer panel (which filters obsolete hits by default).
    window.history.replaceState(
      null,
      '',
      '/#/graph?browser=search&q=acme&sq=acme&types=memory&graphObsolete=all&obsolete=all',
    )
    const memoryRequests: URL[] = []
    installFetchStub([
      ...connectionRoutes,
      {
        match: '/api/v1/memories',
        handler: (request) => {
          memoryRequests.push(request.url)
          return echoPageResponse(
            [
              memory(101, { title: 'Acme obsolete hit', is_obsolete: true }),
              memory(102, { title: 'Acme fresh hit', is_obsolete: false }),
            ],
            request,
            'memories',
            2,
          )
        },
      },
    ])
    render(<App />)
    const obsoleteHit = await screen.findByRole('button', { name: /Acme obsolete hit/ })
    // The indicator rides on the obsolete hit row itself, with the
    // memory browser's copper styling, and not on the fresh hit.
    expect(within(obsoleteHit).getByText('Obsolete').className).toContain('text-copper')
    expect(
      within(screen.getByRole('button', { name: /Acme fresh hit/ })).queryByText('Obsolete'),
    ).not.toBeInTheDocument()
    // The active obsolete filter rides the request to the server.
    expect(memoryRequests.length).toBeGreaterThan(0)
    expect(memoryRequests.every((u) => u.searchParams.get('obsolete') === 'all')).toBe(true)
  })
})

describe('legacy search address', () => {
  it('parses to the search panel with the query as a graph parameter', () => {
    const route = parseRoute('#/search?q=acme')
    expect(route.kind).toBe('graph')
    if (route.kind !== 'graph') throw new Error('expected graph route')
    expect(route.browser).toBe('search')
    expect(route.searchQ).toBe('acme')
    expect(route.q).toBeNull()
    expect(route.focus).toBeNull()
  })

  it('keeps graph search sq separate from the memories browser q', async () => {
    window.history.replaceState(null, '', '/#/graph?browser=memories&q=alpha&load=sequential')
    installFetchStub([
      ...connectionRoutes,
      {
        match: '/api/v1/memories',
        handler: (request) =>
          echoPageResponse([memory(101, { title: 'Alpha memory' })], request, 'memories', 1),
      },
      {
        match: '/api/v1/graph',
        handler: () =>
          jsonResponse({
            nodes: [
              {
                id: 'memory_101',
                type: 'memory',
                label: 'Alpha memory',
                data: { id: 101, importance: 5 },
              },
            ],
            edges: [],
            meta: {
              memory_count: 1,
              total_memory_count: 1,
              offset: 0,
              limit: 100,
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
          }),
      },
    ])
    render(<App />)
    const user = userEvent.setup()
    await screen.findByRole('region', { name: 'Graph canvas' })
    // Shell adaptation at this layer: open the panel from the top-bar
    // search tool (the / shortcut retargets to graph search in the
    // loader layer above).
    await user.click(screen.getByRole('button', { name: 'Open search' }))
    const search = await screen.findByLabelText('Search selected node types')
    await user.type(search, 'beta')
    await user.keyboard('{Enter}')
    await waitFor(() => expect(window.location.hash).toContain('sq=beta'))
    expect(window.location.hash).toContain('q=alpha')
    await user.click(screen.getByRole('button', { name: 'Close Search panel' }))
    await waitFor(() => expect(window.location.hash).not.toContain('sq='))
    expect(window.location.hash).not.toContain('browser=search')
    // The memories browser query survives untouched.
    expect(window.location.hash).toContain('q=alpha')
  })

  it('searches only the selected node types', async () => {
    window.history.replaceState(null, '', '/#/graph?browser=search&sq=acme&types=memory')
    const fetcher = installFetchStub([
      ...connectionRoutes,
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
    expect(screen.queryByRole('heading', { name: 'Entities' })).not.toBeInTheDocument()
    expect(fetcher.requests.some((request) => request.url.pathname === '/api/v1/entities')).toBe(
      false,
    )
  })

  it('graph search memory hits follow graphObsolete=only', async () => {
    window.history.replaceState(
      null,
      '',
      '/#/graph?browser=search&sq=acme&types=memory&graphObsolete=only',
    )
    const fetcher = installFetchStub([
      ...connectionRoutes,
      {
        match: '/api/v1/memories',
        handler: (request) =>
          echoPageResponse(
            [
              memory(101, { title: 'Acme live memory', is_obsolete: false }),
              memory(102, { title: 'Acme retired memory', is_obsolete: true }),
            ],
            request,
            'memories',
            2,
          ),
      },
    ])
    render(<App />)
    expect(await screen.findByRole('button', { name: /Acme retired memory/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Acme live memory/ })).not.toBeInTheDocument()
    const memoryRequest = fetcher.requests.find(
      (request) => request.url.pathname === '/api/v1/memories',
    )
    expect(memoryRequest?.url.searchParams.get('include_obsolete')).toBe('true')
  })

  it('searches every selected type, grouped with totals', async () => {
    window.history.replaceState(
      null,
      '',
      '/#/graph?browser=search&sq=acme&types=memory,project,entity,document,code_artifact,file,skill,plan,task',
    )
    installFetchStub([
      {
        match: '/api/v1/projects',
        handler: (request) =>
          echoPageResponse([project(7, 'Acme project')], request, 'projects', 1),
      },
      ...connectionRoutes,
      {
        match: '/api/v1/memories',
        handler: (request) =>
          echoPageResponse([memory(101, { title: 'Acme hit memory' })], request, 'memories', 1),
      },
      {
        match: '/api/v1/entities',
        handler: (request) => echoPageResponse([], request, 'entities', 0),
      },
      {
        match: '/api/v1/documents',
        handler: (request) =>
          echoPageResponse(
            [{ id: 201, title: 'Acme document', document_type: 'note' }],
            request,
            'documents',
            1,
          ),
      },
      {
        match: '/api/v1/code-artifacts',
        handler: (request) =>
          echoPageResponse(
            [{ id: 301, title: 'Acme code', language: 'TypeScript' }],
            request,
            'code_artifacts',
            1,
          ),
      },
      {
        match: '/api/v1/files',
        handler: (request) =>
          echoPageResponse(
            [{ id: 401, filename: 'acme.txt', mime_type: 'text/plain' }],
            request,
            'files',
            1,
          ),
      },
      {
        match: '/api/v1/skills',
        handler: (request) =>
          echoPageResponse([{ id: 501, name: 'Acme skill', importance: 5 }], request, 'skills', 1),
      },
      {
        match: '/api/v1/plans',
        handler: (request) =>
          echoPageResponse(
            [{ id: 55, title: 'Acme plan', status: 'active', project_id: 7 }],
            request,
            'plans',
            1,
          ),
      },
      {
        match: '/api/v1/tasks',
        handler: (request) =>
          echoPageResponse(
            [{ id: 66, title: 'Acme task', state: 'todo', plan_id: 55 }],
            request,
            'tasks',
            1,
          ),
      },
    ])
    render(<App />)
    expect(await screen.findByRole('button', { name: /Acme hit memory/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Acme project/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Acme document/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Acme code/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /acme\.txt/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Acme skill/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Acme plan/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Acme task/ })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /Entities \(0\)/ })).toBeInTheDocument()
  })

  it('opens the search panel filtered by the search query', async () => {
    window.history.replaceState(null, '', '/#/search?q=acme&types=memory,entity')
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
