import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import {
  deferred,
  type FetchStub,
  installFetchStub,
  jsonResponse,
  type RouteStub,
} from '../helpers/fetchStub'
import { memory, project, subgraph } from '../helpers/synthetic'

// jsdom has no ResizeObserver; workflow tests mock the canvas or never need dimensions.
beforeEach(() => {
  // Desktop pushing geometry (>=1280px): these suites exercise the
  // pushing-column layout, not the narrow sheet layout.
  Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = (): void => {}
      unobserve = (): void => {}
      disconnect = (): void => {}
    },
  )
})

// The real canvas needs a browser; these tests exercise the node selection and
// link panel around it. Playwright covers the canvas itself.
vi.mock('../../src/components/GraphCanvas', () => ({
  default: () => <div data-testid="graph-canvas" />,
}))

function focusedGraphRoutes(restWrites: boolean, linked: { ids: number[] }) {
  const current101 = () => memory(101, { linked_memory_ids: linked.ids })
  return [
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
          capabilities: {
            planning: true,
            skills: true,
            files: true,
            activity_stream: false,
            rest_writes: restWrites,
          },
        }),
    },
    { match: '/api/v1/graph/subgraph', handler: () => jsonResponse(subgraph()) },
    {
      match: '/api/v1/memories/101/links/102',
      handler: () => {
        linked.ids = []
        return jsonResponse({ success: true })
      },
    },
    {
      match: '/api/v1/memories/101/links',
      handler: () => {
        linked.ids = [102]
        return jsonResponse({ linked_ids: [102] })
      },
    },
    {
      match: '/api/v1/memories/101',
      handler: () => jsonResponse(current101()),
    },
    {
      match: '/api/v1/memories/102',
      handler: () => jsonResponse(memory(102)),
    },
    {
      match: '/api/v1/projects/7',
      handler: () => jsonResponse(project(7, 'Synthetic project')),
    },
    {
      match: '/api/v1/entities/9',
      handler: () => jsonResponse({ id: 9, name: 'Synthetic entity', entity_type: 'System' }),
    },
  ]
}

function postBodiesTo(pathname: string): unknown[] {
  return vi
    .mocked(globalThis.fetch)
    .mock.calls.filter((call) => {
      const url = new URL(String(call[0]), window.location.origin)
      const init = call[1] as RequestInit | undefined
      return url.pathname === pathname && init?.method === 'POST'
    })
    .map((call) => {
      const body = (call[1] as RequestInit | undefined)?.body
      return typeof body === 'string' ? (JSON.parse(body) as unknown) : undefined
    })
}

describe('Graph overview route', () => {
  it('loads an empty overview without requesting a focused graph', async () => {
    window.history.replaceState(null, '', '/#/graph')
    const fetchStub = installFetchStub([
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
        match: '/api/v1/graph',
        handler: () =>
          jsonResponse({
            nodes: [],
            edges: [],
            meta: {
              memory_count: 0,
              total_memory_count: 0,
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

    expect(await screen.findByRole('region', { name: 'Graph canvas' })).toBeInTheDocument()
    expect(await screen.findByText('No graph records')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Back to memories' })).not.toBeInTheDocument()
    expect(
      fetchStub.requests.some((request) => request.url.pathname === '/api/v1/graph/subgraph'),
    ).toBe(false)
  })

  it('warns when the response says the entity collection was truncated', async () => {
    window.history.replaceState(null, '', '/#/graph?types=entity')
    installFetchStub([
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
        match: '/api/v1/graph',
        handler: () =>
          jsonResponse({
            nodes: [
              {
                id: 'entity_9',
                type: 'entity',
                label: 'Overview entity',
                data: { id: 9, name: 'Overview entity', entity_type: 'System' },
              },
              {
                id: 'entity_10',
                type: 'entity',
                label: 'Second entity',
                data: { id: 10, name: 'Second entity', entity_type: 'System' },
              },
            ],
            edges: [],
            meta: {
              memory_count: 0,
              total_memory_count: 0,
              offset: 0,
              limit: 100,
              has_more: false,
              entity_count: 2,
              project_count: 0,
              document_count: 0,
              code_artifact_count: 0,
              file_count: 0,
              skill_count: 0,
              plan_count: 0,
              task_count: 0,
              edge_count: 0,
              collection_limits: {
                mode: 'bounded',
                limit_per_type: 2,
                truncated: true,
                truncated_types: ['entity'],
              },
            },
          }),
      },
    ])
    render(<App />)
    expect(await screen.findByRole('region', { name: 'Graph canvas' })).toBeInTheDocument()
    expect(await screen.findByText('Overview entity')).toBeInTheDocument()
    expect(
      screen.getByText(/Entity results are capped by the API; some entities may be missing/),
    ).toBeInTheDocument()
  })

  it('requests cross-page edges on every overview page', async () => {
    window.history.replaceState(null, '', '/#/graph?types=memory')
    const fetchStub = installFetchStub([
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
        match: '/api/v1/graph',
        handler: (request) => {
          const offset = Number(request.url.searchParams.get('offset') ?? '0')
          const id = offset + 1
          return jsonResponse({
            nodes: [
              {
                id: `memory_${id}`,
                type: 'memory',
                label: `Memory ${id}`,
                data: { id, importance: 5 },
              },
            ],
            edges: [],
            meta: {
              memory_count: 1,
              total_memory_count: 2,
              offset,
              limit: 100,
              has_more: offset === 0,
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
    ])
    render(<App />)
    expect(await screen.findByText(/2 memories/)).toBeInTheDocument()
    const graphRequests = fetchStub.requests.filter(
      (request) => request.url.pathname === '/api/v1/graph',
    )
    expect(graphRequests.map((request) => request.url.searchParams.get('offset'))).toEqual([
      '0',
      '1',
    ])
    for (const request of graphRequests) {
      expect(request.url.searchParams.get('cross_page_edges')).toBe('true')
    }
  })

  it('does not warn when the response says nothing was truncated', async () => {
    window.history.replaceState(null, '', '/#/graph?types=entity')
    installFetchStub([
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
        match: '/api/v1/graph',
        handler: () =>
          jsonResponse({
            nodes: [
              {
                id: 'entity_9',
                type: 'entity',
                label: 'Overview entity',
                data: { id: 9, name: 'Overview entity', entity_type: 'System' },
              },
            ],
            edges: [],
            meta: {
              memory_count: 0,
              total_memory_count: 0,
              offset: 0,
              limit: 100,
              has_more: false,
              entity_count: 1,
              project_count: 0,
              document_count: 0,
              code_artifact_count: 0,
              file_count: 0,
              skill_count: 0,
              plan_count: 0,
              task_count: 0,
              edge_count: 0,
              collection_limits: {
                mode: 'bounded',
                limit_per_type: 1000,
                truncated: false,
              },
            },
          }),
      },
    ])
    render(<App />)
    expect(await screen.findByRole('region', { name: 'Graph canvas' })).toBeInTheDocument()
    expect(await screen.findByText('Overview entity')).toBeInTheDocument()
    expect(screen.queryByText(/Entity results are capped/)).not.toBeInTheDocument()
  })

  it('falls back to the count threshold when the response carries no truncation signal', async () => {
    window.history.replaceState(null, '', '/#/graph?types=entity')
    installFetchStub([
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
        match: '/api/v1/graph',
        handler: () =>
          jsonResponse({
            nodes: [
              {
                id: 'entity_9',
                type: 'entity',
                label: 'Overview entity',
                data: { id: 9, name: 'Overview entity', entity_type: 'System' },
              },
            ],
            edges: [],
            meta: {
              memory_count: 0,
              total_memory_count: 0,
              offset: 0,
              limit: 100,
              has_more: false,
              entity_count: 10000,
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
    expect(await screen.findByRole('region', { name: 'Graph canvas' })).toBeInTheDocument()
    expect(await screen.findByText('Overview entity')).toBeInTheDocument()
    expect(
      screen.getByText(/Entity results are capped by the API; some entities may be missing/),
    ).toBeInTheDocument()
  })

  it('names documents when only the document collection was truncated', async () => {
    window.history.replaceState(null, '', '/#/graph?types=entity,document')
    installFetchStub([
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
        match: '/api/v1/graph',
        handler: () =>
          jsonResponse({
            nodes: [
              {
                id: 'entity_9',
                type: 'entity',
                label: 'Overview entity',
                data: { id: 9, name: 'Overview entity', entity_type: 'System' },
              },
              {
                id: 'document_5',
                type: 'document',
                label: 'Overview document',
                data: { id: 5, title: 'Overview document' },
              },
            ],
            edges: [],
            meta: {
              memory_count: 0,
              total_memory_count: 0,
              offset: 0,
              limit: 100,
              has_more: false,
              entity_count: 1,
              project_count: 0,
              document_count: 1,
              code_artifact_count: 0,
              file_count: 0,
              skill_count: 0,
              plan_count: 0,
              task_count: 0,
              edge_count: 0,
              collection_limits: {
                mode: 'bounded',
                limit_per_type: 20,
                truncated: true,
                truncated_types: ['document'],
              },
            },
          }),
      },
    ])
    render(<App />)
    expect(await screen.findByRole('region', { name: 'Graph canvas' })).toBeInTheDocument()
    expect(await screen.findByText('Overview entity')).toBeInTheDocument()
    expect(
      screen.getByText(/Document results are capped by the API; some documents may be missing/),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Entity results are capped/)).not.toBeInTheDocument()
  })

  it('names every truncated collection when several were capped', async () => {
    window.history.replaceState(null, '', '/#/graph?types=entity,document')
    installFetchStub([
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
        match: '/api/v1/graph',
        handler: () =>
          jsonResponse({
            nodes: [
              {
                id: 'entity_9',
                type: 'entity',
                label: 'Overview entity',
                data: { id: 9, name: 'Overview entity', entity_type: 'System' },
              },
            ],
            edges: [],
            meta: {
              memory_count: 0,
              total_memory_count: 0,
              offset: 0,
              limit: 100,
              has_more: false,
              entity_count: 1,
              project_count: 0,
              document_count: 0,
              code_artifact_count: 0,
              file_count: 0,
              skill_count: 0,
              plan_count: 0,
              task_count: 0,
              edge_count: 0,
              collection_limits: {
                mode: 'bounded',
                limit_per_type: 20,
                truncated: true,
                truncated_types: ['entity', 'document'],
              },
            },
          }),
      },
    ])
    render(<App />)
    expect(await screen.findByRole('region', { name: 'Graph canvas' })).toBeInTheDocument()
    expect(await screen.findByText('Overview entity')).toBeInTheDocument()
    expect(
      screen.getByText(
        /Entities and documents results are capped by the API; some entities and documents may be missing/,
      ),
    ).toBeInTheDocument()
  })

  it('does not render the stale memory-links banner on the overview', async () => {
    window.history.replaceState(null, '', '/#/graph?types=entity,document')
    installFetchStub([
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
        match: '/api/v1/graph',
        handler: () =>
          jsonResponse({
            nodes: [
              {
                id: 'entity_9',
                type: 'entity',
                label: 'Overview entity',
                data: { id: 9, name: 'Overview entity', entity_type: 'System' },
              },
            ],
            edges: [],
            meta: {
              memory_count: 0,
              total_memory_count: 0,
              offset: 0,
              limit: 100,
              has_more: false,
              entity_count: 1,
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
    expect(await screen.findByRole('region', { name: 'Graph canvas' })).toBeInTheDocument()
    expect(await screen.findByText('Overview entity')).toBeInTheDocument()
    expect(
      screen.queryByText(/Some connections between memories may be missing/),
    ).not.toBeInTheDocument()
    expect(screen.queryByText(/Forgetful #221/)).not.toBeInTheDocument()
  })

  it('requests cross-page edges on every overview page', async () => {
    window.history.replaceState(null, '', '/#/graph?types=memory')
    const fetchStub = installFetchStub([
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
        match: '/api/v1/graph',
        handler: (request) => {
          const offset = Number(request.url.searchParams.get('offset') ?? '0')
          const id = offset + 1
          return jsonResponse({
            nodes: [
              {
                id: `memory_${id}`,
                type: 'memory',
                label: `Memory ${id}`,
                data: { id, importance: 5 },
              },
            ],
            edges: [],
            meta: {
              memory_count: 1,
              total_memory_count: 2,
              offset,
              limit: 100,
              has_more: offset === 0,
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
    ])
    render(<App />)
    // Bounded first load: one sampled page, the rest is deliberate.
    expect(await screen.findByText(/2 nodes/)).toBeInTheDocument()
    const graphRequests = fetchStub.requests.filter(
      (request) => request.url.pathname === '/api/v1/graph',
    )
    expect(graphRequests.map((request) => request.url.searchParams.get('offset'))).toEqual([
      '0',
      '1',
    ])
    for (const request of graphRequests) {
      expect(request.url.searchParams.get('cross_page_edges')).toBe('true')
    }
  })

  it('shows a memory link whose endpoints are on different pages when the server sends it', async () => {
    window.history.replaceState(null, '', '/#/graph?types=memory')
    installFetchStub([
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
        // Server-faithful stub: like the real endpoint, the cross-page edge is
        // emitted (incident to this page) only when cross_page_edges=true.
        match: '/api/v1/graph',
        handler: (request) => {
          const offset = Number(request.url.searchParams.get('offset') ?? '0')
          const id = offset + 1
          const crossPage =
            request.url.searchParams.get('cross_page_edges') === 'true' && offset === 1
          return jsonResponse({
            nodes: [
              {
                id: `memory_${id}`,
                type: 'memory',
                label: `Memory ${id}`,
                data: { id, importance: 5 },
              },
            ],
            edges: crossPage
              ? [
                  {
                    id: 'memory_1_memory_2',
                    source: 'memory_1',
                    target: 'memory_2',
                    type: 'memory_link',
                  },
                ]
              : [],
            meta: {
              memory_count: 1,
              total_memory_count: 2,
              offset,
              limit: 100,
              has_more: offset === 0,
              entity_count: 0,
              project_count: 0,
              document_count: 0,
              code_artifact_count: 0,
              file_count: 0,
              skill_count: 0,
              plan_count: 0,
              task_count: 0,
              edge_count: crossPage ? 1 : 0,
            },
          })
        },
      },
    ])
    render(<App />)
    expect(await screen.findByText(/2 nodes/)).toBeInTheDocument()
    expect(await screen.findByText(/1 edge/)).toBeInTheDocument()
  })

  it('sends cross_page_edges=false and says links are page-scoped when the shared link turned them off', async () => {
    window.history.replaceState(null, '', '/#/graph?types=memory&cross=0')
    const fetchStub = installFetchStub([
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
        match: '/api/v1/graph',
        handler: () =>
          jsonResponse({
            nodes: [
              {
                id: 'memory_1',
                type: 'memory',
                label: 'Memory 1',
                data: { id: 1, importance: 5 },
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
    expect(await screen.findByText(/1 nodes/)).toBeInTheDocument()
    expect(screen.getByText(/cross-page links are off/)).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Cross-page links' })).not.toBeChecked()
    const graphRequests = fetchStub.requests.filter(
      (request) => request.url.pathname === '/api/v1/graph',
    )
    expect(graphRequests.length).toBeGreaterThan(0)
    for (const request of graphRequests) {
      expect(request.url.searchParams.get('cross_page_edges')).toBe('false')
    }
  })

  it('turning Cross-page links off writes cross=0 to the URL and stops requesting them', async () => {
    window.history.replaceState(null, '', '/#/graph?types=memory')
    const fetchStub = installFetchStub([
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
        match: '/api/v1/graph',
        handler: () =>
          jsonResponse({
            nodes: [
              {
                id: 'memory_1',
                type: 'memory',
                label: 'Memory 1',
                data: { id: 1, importance: 5 },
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
    expect(await screen.findByText(/1 nodes/)).toBeInTheDocument()
    const toggle = screen.getByRole('checkbox', { name: 'Cross-page links' })
    expect(toggle).toBeChecked()
    const user = userEvent.setup()
    await user.click(toggle)
    await waitFor(() => {
      expect(window.location.hash).toContain('cross=0')
    })
    await waitFor(() => {
      expect(
        fetchStub.requests.some(
          (request) =>
            request.url.pathname === '/api/v1/graph' &&
            request.url.searchParams.get('cross_page_edges') === 'false',
        ),
      ).toBe(true)
    })
  })

  it('focuses an entity node from the overview', async () => {
    window.history.replaceState(null, '', '/#/graph?types=entity')
    const fetcher = installFetchStub([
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
        match: '/api/v1/graph',
        handler: () =>
          jsonResponse({
            nodes: [
              {
                id: 'memory_1',
                type: 'memory',
                label: 'Overview memory',
                data: { id: 1, importance: 5 },
              },
              {
                id: 'entity_9',
                type: 'entity',
                label: 'Overview entity',
                data: { id: 9, name: 'Overview entity', entity_type: 'System' },
              },
            ],
            edges: [
              {
                id: 'entity_9_memory_1',
                source: 'entity_9',
                target: 'memory_1',
                type: 'entity_memory',
              },
            ],
            meta: {
              memory_count: 1,
              total_memory_count: 1,
              offset: 0,
              limit: 100,
              has_more: false,
              entity_count: 1,
              project_count: 0,
              document_count: 0,
              code_artifact_count: 0,
              file_count: 0,
              skill_count: 0,
              plan_count: 0,
              task_count: 0,
              edge_count: 1,
            },
          }),
      },
      {
        match: '/api/v1/entities/9',
        handler: () =>
          jsonResponse({
            id: 9,
            name: 'Overview entity',
            entity_type: 'System',
            notes: 'Entity opened from the graph.',
          }),
      },
      {
        match: '/api/v1/graph/subgraph',
        handler: () =>
          jsonResponse({
            nodes: [
              {
                id: 'entity_9',
                type: 'entity',
                label: 'Overview entity',
                depth: 0,
                data: { id: 9, name: 'Overview entity', entity_type: 'System' },
              },
            ],
            edges: [],
            meta: {
              center_node_id: 'entity_9',
              depth: 1,
              node_types: [],
              max_nodes: 100,
              edge_count: 0,
              truncated: false,
            },
          }),
      },
    ])

    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Overview entity/ }))

    const focus = await screen.findByRole('link', { name: 'Focus neighbourhood' })
    expect(focus).toHaveAttribute(
      'href',
      '#/graph?node=entity_9&types=memory%2Cproject%2Centity&browser=entities&browserId=9',
    )
    expect(
      fetcher.requests.some((request) => request.url.pathname === '/api/v1/graph/subgraph'),
    ).toBe(false)

    await user.click(focus)
    expect(await screen.findByRole('heading', { name: 'Graph around entity #9' })).toBeVisible()
    const subgraph = subgraphRequest(fetcher)
    expect(subgraph?.url.searchParams.get('node_id')).toBe('entity_9')
    expect(await screen.findByText('Entity opened from the graph.')).toBeInTheDocument()
  })

  it('focuses a node from a canonical node reference', async () => {
    window.history.replaceState(null, '', '/#/graph?node=entity_9')
    const fetcher = installFetchStub(graphFocusRoutes())

    render(<App />)

    expect(await screen.findByRole('heading', { name: 'Graph around entity #9' })).toBeVisible()
    await waitFor(() => {
      expect(subgraphRequest(fetcher)).toBeDefined()
    })
    expect(subgraphRequest(fetcher)?.url.searchParams.get('node_id')).toBe('entity_9')
    expect(screen.queryByRole('link', { name: 'Back to memories' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Depth 2' })).toHaveAttribute(
      'href',
      '#/graph?node=entity_9&depth=2',
    )
  })

  it('still accepts the memory parameter on older links', async () => {
    window.history.replaceState(null, '', '/#/graph?memory=5')
    const fetcher = installFetchStub(graphFocusRoutes())

    render(<App />)

    expect(await screen.findByRole('heading', { name: 'Graph around memory #5' })).toBeVisible()
    await waitFor(() => {
      expect(subgraphRequest(fetcher)).toBeDefined()
    })
    expect(subgraphRequest(fetcher)?.url.searchParams.get('node_id')).toBe('memory_5')
    expect(screen.queryByRole('link', { name: 'Back to memory' })).not.toBeInTheDocument()
  })
})

const taskSubgraph = {
  nodes: [
    {
      id: 'task_7',
      type: 'task',
      label: 'Synthetic task',
      depth: 0,
      data: { id: 7, title: 'Synthetic task', state: 'todo' },
    },
  ],
  edges: [],
  meta: {
    center_node_id: 'task_7',
    depth: 1,
    node_types: [],
    max_nodes: 100,
    edge_count: 0,
    truncated: false,
  },
}

// A feature-gated centre needs only the shell routes and the discovery document;
// the subgraph route exists so a stray request would be visible in the requests.
function gatedCentreRoutes(discovery: Promise<Response>): RouteStub[] {
  return [
    { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
    {
      match: '/api/v1/auth/info',
      handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
    },
    { match: '/.well-known', handler: () => discovery },
    { match: '/api/v1/graph/subgraph', handler: () => jsonResponse(taskSubgraph) },
  ]
}

// An overview that contains the entity the filter test walks through.
function graphOverviewFocusRoutes(): RouteStub[] {
  return [
    {
      match: '/api/v1/graph',
      handler: () =>
        jsonResponse({
          nodes: [
            {
              id: 'entity_9',
              type: 'entity',
              label: 'Overview entity',
              data: { id: 9, name: 'Overview entity', entity_type: 'System' },
            },
            {
              id: 'memory_5',
              type: 'memory',
              label: 'Linked memory',
              data: { id: 5, importance: 4 },
            },
            {
              id: 'project_7',
              type: 'project',
              label: 'Synthetic project',
              data: { id: 7, name: 'Synthetic project', project_type: 'development' },
            },
          ],
          edges: [
            {
              id: 'entity_9_memory_5',
              source: 'entity_9',
              target: 'memory_5',
              type: 'entity_memory',
            },
            {
              id: 'entity_9_project_7',
              source: 'entity_9',
              target: 'project_7',
              type: 'project_entity',
            },
          ],
          meta: {
            memory_count: 1,
            total_memory_count: 1,
            offset: 0,
            limit: 100,
            has_more: false,
            entity_count: 1,
            project_count: 0,
            document_count: 0,
            code_artifact_count: 0,
            file_count: 0,
            skill_count: 0,
            plan_count: 0,
            task_count: 0,
            edge_count: 2,
          },
        }),
    },
    ...graphFocusRoutes(),
  ]
}

function subgraphRequest(fetcher: FetchStub) {
  return fetcher.requests.find((request) => request.url.pathname === '/api/v1/graph/subgraph')
}

// A focused view needs the subgraph, the centre record, and the shell routes.
function graphFocusRoutes(): RouteStub[] {
  return [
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
      match: '/api/v1/graph/subgraph',
      handler: () =>
        jsonResponse({
          nodes: [
            {
              id: 'entity_9',
              type: 'entity',
              label: 'Overview entity',
              depth: 0,
              data: { id: 9, name: 'Overview entity', entity_type: 'System' },
            },
            {
              id: 'memory_5',
              type: 'memory',
              label: 'Linked memory',
              depth: 1,
              data: { id: 5, importance: 4 },
            },
          ],
          edges: [],
          meta: {
            center_node_id: 'entity_9',
            depth: 1,
            node_types: [],
            max_nodes: 100,
            edge_count: 0,
            truncated: false,
          },
        }),
    },
    {
      match: /^\/api\/v1\/entities\/\d+$/,
      handler: () =>
        jsonResponse({ id: 9, name: 'Overview entity', entity_type: 'System', notes: null }),
    },
    {
      match: /^\/api\/v1\/memories\/\d+$/,
      handler: () =>
        jsonResponse({
          id: 5,
          title: 'Linked memory',
          content: 'Content.',
          importance: 4,
          tags: [],
        }),
    },
  ]
}

describe('Focused graph', () => {
  const filters = {
    page: '2',
    sort: 'importance',
    order: 'asc',
    project: '7',
    importance: '4',
    max: '8',
    q: 'needle',
    from: '2026-01-01T00:00:00.000Z',
    to: '2026-06-01T00:00:00.000Z',
  }
  const listQuery = new URLSearchParams(filters).toString()

  function hashParams(href: string): URLSearchParams {
    return new URLSearchParams(href.split('?')[1] ?? '')
  }

  it('carries memory filters from the overview through Focus to every link', async () => {
    // Start at a filtered overview, so the chain under test is the one a reader
    // actually walks: overview -> select a node -> Focus neighbourhood -> links.
    window.history.replaceState(null, '', `/#/graph?types=entity&${listQuery}`)
    installFetchStub(graphOverviewFocusRoutes())

    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Overview entity/ }))

    const focus = await screen.findByRole('link', { name: 'Focus neighbourhood' })
    const focusParams = hashParams(focus.getAttribute('href') ?? '')
    for (const [key, value] of Object.entries(filters)) {
      expect(focusParams.get(key), `Focus ${key}`).toBe(value)
    }

    await user.click(focus)
    await screen.findByRole('heading', { name: 'Graph around entity #9' })

    for (const name of ['Return to graph', 'Depth 2']) {
      const href = screen.getByRole('link', { name }).getAttribute('href') ?? ''
      const params = hashParams(href)
      for (const [key, value] of Object.entries(filters)) {
        expect(params.get(key), `${name} ${key}`).toBe(value)
      }
    }
  })

  it('holds a feature-gated centre until discovery answers, then keeps the filter links', async () => {
    const discovery = deferred<Response>()
    const fetcher = installFetchStub(gatedCentreRoutes(discovery.promise))
    window.history.replaceState(null, '', `/#/graph?node=task_7&${listQuery}`)

    render(<App />)

    // While discovery is pending the graph request has not been made, so there
    // is nothing to render a "not found" panel from.
    expect(
      await screen.findByText(/Checking whether task graphs are available/),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Check again' })).toBeDisabled()
    expect(subgraphRequest(fetcher)).toBeUndefined()
    expect(screen.queryByText(/Task not found/)).not.toBeInTheDocument()

    discovery.resolve(
      jsonResponse({
        schema_version: 1,
        capabilities: { planning: false, skills: true, files: true, activity_stream: false },
      }),
    )

    expect(
      await screen.findByText(/Task graph is not available on this instance/),
    ).toBeInTheDocument()
    expect(subgraphRequest(fetcher)).toBeUndefined()
    expect(screen.getByRole('button', { name: 'Check again' })).toBeEnabled()

    // The back-to-memories escape hatch is gone from the interface, so only the
    // overview link remains to carry the active filters forward.
    expect(screen.queryByRole('link', { name: 'Back to memories' })).not.toBeInTheDocument()
    const carrying = screen.getAllByRole('link', { name: 'Return to graph' }).filter((link) => {
      const params = hashParams(link.getAttribute('href') ?? '')
      return Object.entries(filters).every(([key, value]) => params.getAll(key).includes(value))
    })
    expect(carrying.length, 'an overview link carries the active filters').toBeGreaterThan(0)
  })

  it('does not start a second discovery from Check again while discovery is pending', async () => {
    const discovery = deferred<Response>()
    let discoveryCalls = 0
    const fetcher = installFetchStub([
      { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
      {
        match: '/api/v1/auth/info',
        handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
      },
      {
        match: '/.well-known',
        handler: () => {
          discoveryCalls += 1
          if (discoveryCalls === 1) return discovery.promise
          return jsonResponse({
            schema_version: 1,
            capabilities: { planning: false, skills: true, files: true, activity_stream: false },
          })
        },
      },
      { match: '/api/v1/graph/subgraph', handler: () => jsonResponse(taskSubgraph) },
    ])
    window.history.replaceState(null, '', '/#/graph?node=task_7')

    render(<App />)

    expect(
      await screen.findByText(/Checking whether task graphs are available/),
    ).toBeInTheDocument()
    const retry = screen.getByRole('button', { name: 'Check again' })
    expect(retry).toBeDisabled()
    fireEvent.click(retry)
    expect(discoveryCalls).toBe(1)
    expect(subgraphRequest(fetcher)).toBeUndefined()

    discovery.resolve(
      jsonResponse({
        schema_version: 1,
        capabilities: { planning: false, skills: true, files: true, activity_stream: false },
      }),
    )
    await screen.findByText(/Task graph is not available on this instance/)
    expect(retry).toBeEnabled()

    fireEvent.click(retry)
    await waitFor(() => {
      expect(discoveryCalls).toBe(2)
    })
    await screen.findByText(/Task graph is not available on this instance/)
    expect(subgraphRequest(fetcher)).toBeUndefined()
  })

  it('does not duplicate filter parameters across a second Focus follow', async () => {
    window.history.replaceState(null, '', `/#/graph?types=entity&${listQuery}`)
    installFetchStub(graphOverviewFocusRoutes())

    render(<App />)
    const user = userEvent.setup()

    async function selectAndFollowFocus(): Promise<void> {
      // Selection persists across the Overview return, and clicking the
      // selected node again now closes its detail, so only click when
      // the inspector is not already open on it.
      if (screen.queryByRole('link', { name: 'Focus neighbourhood' }) === null) {
        await user.click(await screen.findByRole('button', { name: /Overview entity/ }))
      }
      const focus = await screen.findByRole('link', { name: 'Focus neighbourhood' })
      const focusParams = hashParams(focus.getAttribute('href') ?? '')
      for (const [key, value] of Object.entries(filters)) {
        expect(focusParams.getAll(key), `Focus ${key}`).toEqual([value])
      }
      await user.click(focus)
      await screen.findByRole('heading', { name: 'Graph around entity #9' })
    }

    await selectAndFollowFocus()
    await user.click(screen.getByRole('link', { name: 'Return to graph' }))
    await screen.findByRole('region', { name: 'Graph canvas' })
    await selectAndFollowFocus()

    const finalParams = hashParams(window.location.hash)
    for (const [key, value] of Object.entries(filters)) {
      expect(finalParams.getAll(key), `final ${key}`).toEqual([value])
    }
    expect(finalParams.getAll('node')).toEqual(['entity_9'])
    expect(finalParams.getAll('types')).toHaveLength(1)

    for (const name of ['Return to graph', 'Depth 2']) {
      const href = screen.getByRole('link', { name }).getAttribute('href') ?? ''
      const params = hashParams(href)
      for (const [key, value] of Object.entries(filters)) {
        expect(params.getAll(key), `${name} ${key}`).toEqual([value])
      }
    }

    const depthParams = hashParams(
      screen.getByRole('link', { name: 'Depth 2' }).getAttribute('href') ?? '',
    )
    expect(depthParams.getAll('node'), 'Depth 2 node').toEqual(['entity_9'])
    expect(depthParams.getAll('types'), 'Depth 2 types').toHaveLength(1)
  })

  it('allows the graph read when discovery finishes without an answer', async () => {
    const fetcher = installFetchStub([
      { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
      {
        match: '/api/v1/auth/info',
        handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
      },
      { match: '/.well-known', handler: () => jsonResponse({ error: 'nope' }, 500) },
      { match: '/api/v1/graph/subgraph', handler: () => jsonResponse(taskSubgraph) },
    ])
    window.history.replaceState(null, '', '/#/graph?node=task_7')

    render(<App />)

    expect(await screen.findByRole('heading', { name: 'Graph around task #7' })).toBeInTheDocument()
    await waitFor(() => {
      expect(subgraphRequest(fetcher)).toBeDefined()
    })
  })

  it('resets the selection when the centre changes', async () => {
    window.history.replaceState(null, '', '/#/graph?node=memory_5')
    const fetcher = installFetchStub([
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
        match: '/api/v1/graph/subgraph',
        handler: (request) => {
          const nodeId = request.url.searchParams.get('node_id')
          const centre =
            nodeId === 'entity_9'
              ? {
                  id: 'entity_9',
                  type: 'entity',
                  label: 'Second centre',
                  depth: 0,
                  data: { id: 9, name: 'Second centre', entity_type: 'System' },
                }
              : {
                  id: 'memory_5',
                  type: 'memory',
                  label: 'First centre',
                  depth: 0,
                  data: { id: 5, importance: 4 },
                }
          return jsonResponse({
            nodes: [
              centre,
              {
                id: nodeId === 'entity_9' ? 'memory_5' : 'entity_9',
                type: nodeId === 'entity_9' ? 'memory' : 'entity',
                label: 'Neighbour',
                depth: 1,
                data: { id: nodeId === 'entity_9' ? 5 : 9, importance: 4 },
              },
            ],
            edges: [],
            meta: {
              center_node_id: String(nodeId),
              depth: 1,
              node_types: [],
              max_nodes: 100,
              edge_count: 0,
              truncated: false,
            },
          })
        },
      },
      {
        match: '/api/v1/memories/5',
        handler: () =>
          jsonResponse({ id: 5, title: 'First centre', content: 'Content.', importance: 4 }),
      },
      {
        match: '/api/v1/entities/9',
        handler: () =>
          jsonResponse({ id: 9, name: 'Second centre', entity_type: 'System', notes: null }),
      },
    ])

    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Graph around memory #5' })).toBeVisible()
    await waitFor(() => {
      expect(
        fetcher.requests.some((request) => request.url.pathname === '/api/v1/memories/5'),
      ).toBe(true)
    })

    window.location.hash = '#/graph?node=entity_9'
    expect(await screen.findByRole('heading', { name: 'Graph around entity #9' })).toBeVisible()
    await waitFor(() => {
      expect(
        fetcher.requests.some((request) => request.url.pathname === '/api/v1/entities/9'),
      ).toBe(true)
    })
  })

  it('does not ask for a graph of a type the instance disables', async () => {
    window.history.replaceState(null, '', '/#/graph?node=task_7')
    const fetcher = installFetchStub([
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
            capabilities: { planning: false, skills: true, files: true, activity_stream: false },
          }),
      },
      {
        match: '/api/v1/graph/subgraph',
        handler: () => jsonResponse({ nodes: [], edges: [], meta: {} }),
      },
    ])

    render(<App />)

    expect(await screen.findByText(/not available on this instance/i)).toBeInTheDocument()
    expect(subgraphRequest(fetcher)).toBeUndefined()
  })

  it('fails when the response does not include the centre', async () => {
    window.history.replaceState(null, '', '/#/graph?node=file_12')
    installFetchStub([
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
        match: '/api/v1/graph/subgraph',
        handler: () =>
          jsonResponse({
            nodes: [
              {
                id: 'memory_5',
                type: 'memory',
                label: 'Neighbour only',
                depth: 1,
                data: { id: 5, importance: 4 },
              },
            ],
            edges: [],
            meta: {
              center_node_id: 'file_12',
              depth: 1,
              node_types: [],
              max_nodes: 100,
              edge_count: 0,
              truncated: false,
            },
          }),
      },
    ])

    render(<App />)

    const alerts = await screen.findAllByRole('alert')
    expect(alerts.some((alert) => /file #12/i.test(alert.textContent ?? ''))).toBe(true)
    expect(screen.getAllByRole('button', { name: 'Retry' }).length).toBeGreaterThan(0)
  })
})

describe('Graph linking', () => {
  it('links and unlinks from a selected memory node, and not from other node types', async () => {
    const linked = { ids: [] as number[] }
    const fetcher = installFetchStub(focusedGraphRoutes(true, linked))
    window.history.replaceState(null, '', '/#/graph?memory=101')
    render(<App />)
    expect(
      await screen.findByRole('heading', { name: 'Graph around memory #101' }),
    ).toBeInTheDocument()

    const user = userEvent.setup()
    // The centre node starts selected, and it is a memory: the link panel is here.
    const linkInput = await screen.findByLabelText('Link memory ids')
    await user.type(linkInput, '102')
    await user.click(screen.getByRole('button', { name: 'Review' }))
    await user.click(screen.getByRole('button', { name: 'Add link' }))

    expect(await screen.findByText('Linked 102.')).toBeInTheDocument()
    expect(postBodiesTo('/api/v1/memories/101/links')).toEqual([{ related_ids: [102] }])

    // The refreshed detail lists the new link, and unlinking works here too.
    const remove = await screen.findByRole('button', { name: 'Remove' })
    await user.click(remove)
    await user.click(screen.getByRole('button', { name: 'Confirm remove' }))
    await waitFor(() => {
      expect(
        fetcher.requests.some(
          (request) =>
            request.method === 'DELETE' &&
            request.url.pathname === '/api/v1/memories/101/links/102',
        ),
      ).toBe(true)
    })

    // A project node cannot be linked, so no affordance appears for it.
    await user.click(screen.getByRole('button', { name: /Synthetic project/ }))
    expect(await screen.findByRole('heading', { name: 'Synthetic project' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Link memory ids')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Synthetic entity/ }))
    expect(await screen.findByRole('heading', { name: 'Synthetic entity' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Link memory ids')).not.toBeInTheDocument()
  })

  it('refreshes the graph after linking while keeping the selection', async () => {
    const linked = { ids: [] as number[] }
    const fetcher = installFetchStub(focusedGraphRoutes(true, linked))
    window.history.replaceState(null, '', '/#/graph?memory=101')
    render(<App />)
    expect(
      await screen.findByRole('heading', { name: 'Graph around memory #101' }),
    ).toBeInTheDocument()
    const subgraphCount = () =>
      fetcher.requests.filter((r) => r.url.pathname === '/api/v1/graph/subgraph').length
    await waitFor(() => expect(subgraphCount()).toBeGreaterThanOrEqual(1))
    const before = subgraphCount()

    const user = userEvent.setup()
    const linkInput = await screen.findByLabelText('Link memory ids')
    await user.type(linkInput, '102')
    await user.click(screen.getByRole('button', { name: 'Review' }))
    await user.click(screen.getByRole('button', { name: 'Add link' }))
    expect(await screen.findByText('Linked 102.')).toBeInTheDocument()

    // The subgraph itself refetches (edges change), not only the detail.
    await waitFor(() => expect(subgraphCount()).toBeGreaterThan(before))
    // The centre node stays selected: its detail and link panel remain.
    expect(await screen.findByRole('heading', { name: 'Synthetic memory 101' })).toBeInTheDocument()
    expect(screen.getByLabelText('Link memory ids')).toBeInTheDocument()
  })

  it('shows no link panel on a memory node when writes are not advertised', async () => {
    const linked = { ids: [] as number[] }
    installFetchStub(focusedGraphRoutes(false, linked))
    window.history.replaceState(null, '', '/#/graph?memory=101')
    render(<App />)
    expect(
      await screen.findByRole('heading', { name: 'Graph around memory #101' }),
    ).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Synthetic memory 101' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Link memory ids')).not.toBeInTheDocument()
  })
})
