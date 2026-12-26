import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { graphHref, parseRoute } from '../../src/router'
import {
  type FetchStub,
  installFetchStub,
  jsonResponse,
  type RouteStub,
  type StubRequest,
} from '../helpers/fetchStub'
import { memory, project, subgraph } from '../helpers/synthetic'

// The real canvas needs a browser; Playwright covers it. These tests exercise
// the workspace controls around it.
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = (): void => {}
      unobserve = (): void => {}
      disconnect = (): void => {}
    },
  )
  window.localStorage.clear()
  window.history.replaceState(null, '', '/#/memories')
})

vi.mock('../../src/components/GraphCanvas', () => ({
  default: () => <div data-testid="graph-canvas" />,
}))

function commonRoutes(): RouteStub[] {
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
            rest_writes: false,
          },
        }),
    },
  ]
}

function focusedStubRoutes(handler: (request: StubRequest) => Response): RouteStub[] {
  return [
    ...commonRoutes(),
    { match: '/api/v1/graph/subgraph', handler },
    { match: '/api/v1/memories/101', handler: () => jsonResponse(memory(101)) },
    { match: '/api/v1/memories/102', handler: () => jsonResponse(memory(102)) },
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

function overviewMeta(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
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
    ...overrides,
  }
}

function memoryNode(id: number): Record<string, unknown> {
  return {
    id: `memory_${id}`,
    type: 'memory',
    label: `Memory ${id}`,
    data: { id, importance: 5 },
  }
}

function graphRequests(stub: FetchStub, pathname: string): StubRequest[] {
  return stub.requests.filter((request) => request.url.pathname === pathname)
}

describe('graph budget and cross-page URL state', () => {
  it('parses budget and cross-page parameters with today’s defaults', () => {
    const plain = parseRoute('#/graph')
    expect(plain.kind).toBe('graph')
    if (plain.kind !== 'graph') throw new Error('expected graph route')
    expect(plain.budget).toBeNull()
    expect(plain.crossPageEdges).toBe(true)

    const chosen = parseRoute('#/graph?budget=250&cross=0')
    if (chosen.kind !== 'graph') throw new Error('expected graph route')
    expect(chosen.budget).toBe(250)
    expect(chosen.crossPageEdges).toBe(false)

    const unlimited = parseRoute('#/graph?budget=all')
    if (unlimited.kind !== 'graph') throw new Error('expected graph route')
    expect(unlimited.budget).toBe('all')

    // Any in-range whole number is a budget, not only the old presets.
    const typed = parseRoute('#/graph?budget=999')
    if (typed.kind !== 'graph') throw new Error('expected graph route')
    expect(typed.budget).toBe(999)
    expect(typed.invalidBudgetParam).toBeNull()
    expect(plain.invalidBudgetParam).toBeNull()

    // Out-of-range values are carried verbatim for the control to refuse
    // in words, with the per-view default in effect meanwhile.
    for (const raw of ['0', '10001', 'abc', '-5', '2.5']) {
      const invalid = parseRoute(`#/graph?budget=${raw}`)
      if (invalid.kind !== 'graph') throw new Error('expected graph route')
      expect(invalid.budget).toBeNull()
      expect(invalid.invalidBudgetParam).toBe(raw)
    }
  })

  it('omits default budget and cross-page state from generated links', () => {
    expect(graphHref({})).toBe('#/graph')
    // Defaults are omitted: live on, in-view open, stream closed.
    expect(graphHref({ liveParam: true })).toBe('#/graph')
    expect(graphHref({ liveParam: false })).toBe('#/graph?live=0')
    expect(graphHref({ inViewParam: true })).toBe('#/graph')
    expect(graphHref({ inViewParam: false })).toBe('#/graph?inview=0')
    expect(graphHref({ streamParam: false })).toBe('#/graph')
    expect(graphHref({ streamParam: true })).toBe('#/graph?stream=1')
    expect(graphHref({ budget: 'all', crossPageEdges: false })).toBe('#/graph?budget=all&cross=0')
    expect(graphHref({ budget: 500, crossPageEdges: true })).toBe('#/graph?budget=500')
    // A typed out-of-range value is carried as entered, never rewritten.
    expect(graphHref({ budget: '999999' })).toBe('#/graph?budget=999999')
  })
})

describe('graph control cluster in the overview', () => {
  it('defaults to loading every memory page with cross-page links on', async () => {
    window.history.replaceState(null, '', '/#/graph?types=memory')
    const stub = installFetchStub([
      ...commonRoutes(),
      {
        match: '/api/v1/graph',
        handler: (request) =>
          jsonResponse({
            nodes: [memoryNode(1)],
            edges: [],
            meta: overviewMeta({
              memory_count: 1,
              total_memory_count: 1,
              offset: Number(request.url.searchParams.get('offset') ?? 0),
            }),
          }),
      },
    ])
    render(<App />)
    expect(await screen.findByText(/1 nodes/)).toBeInTheDocument()

    // No budget parameter: the previous load-all paging is the default,
    // not an explicit Unlimited choice, and the loud unlimited warning
    // stays off until Unlimited is pressed.
    // No Apply/Unlimited buttons sit beside the Budget control;
    // the placeholder names the empty (load-all) state instead.
    expect(screen.queryByRole('button', { name: 'Unlimited' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull()
    expect((screen.getByLabelText('Node budget') as HTMLInputElement).placeholder).toBe('Unlimited')
    expect(screen.getByLabelText('Node budget')).toHaveValue('')
    expect(screen.queryByText(/Unlimited requested/)).not.toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Cross-page links' })).toBeChecked()

    const requests = graphRequests(stub, '/api/v1/graph')
    // One compact probe (this stub answers paginated, so the loader
    // falls back), then the single paginated first page.
    expect(requests).toHaveLength(2)
    expect(requests[0]?.url.searchParams.get('projection')).toBe('compact')
    expect(requests[1]?.url.searchParams.get('cross_page_edges')).toBe('true')
  })

  it('stops overview paging at a finite budget instead of loading every page', async () => {
    window.history.replaceState(null, '', '/#/graph?types=memory&budget=100')
    const stub = installFetchStub([
      ...commonRoutes(),
      {
        match: '/api/v1/graph',
        handler: (request) => {
          const offset = Number(request.url.searchParams.get('offset') ?? 0)
          const firstId = offset + 1
          const nodes = Array.from({ length: 100 }, (_, index) => memoryNode(firstId + index))
          return jsonResponse({
            nodes,
            edges: [],
            meta: overviewMeta({
              memory_count: nodes.length,
              total_memory_count: 250,
              offset,
              has_more: offset === 0,
            }),
          })
        },
      },
    ])
    render(<App />)
    await waitFor(() => expect(screen.getByText(/100 nodes/)).toBeInTheDocument())
    expect(screen.getByLabelText('Node budget')).toHaveValue('100')
    // The second page exists on the stub but the budget stopped the loader.
    expect(graphRequests(stub, '/api/v1/graph')).toHaveLength(2) // compact probe + first page, then the budget stops paging
  })

  it('records budget and cross-page choices in the URL', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#/graph?types=memory')
    const stub = installFetchStub([
      ...commonRoutes(),
      {
        match: '/api/v1/graph',
        handler: (request) =>
          jsonResponse({
            nodes: [memoryNode(1)],
            edges: [],
            meta: overviewMeta({
              memory_count: 1,
              total_memory_count: 1,
              offset: Number(request.url.searchParams.get('offset') ?? 0),
            }),
          }),
      },
    ])
    render(<App />)
    expect(await screen.findByText(/1 nodes/)).toBeInTheDocument()

    const budgetInput = screen.getByLabelText('Node budget')
    await user.type(budgetInput, '250{enter}')
    await waitFor(() => expect(window.location.hash).toContain('budget=250'))

    // Cross-page keeping its meaning needs a paged load mode; the
    // compact projection always includes cross-page edges.
    await user.selectOptions(screen.getByLabelText('Load mode'), 'sequential')
    await waitFor(() => expect(window.location.hash).toContain('load=sequential'))
    await user.click(screen.getByRole('checkbox', { name: 'Cross-page links' }))
    await waitFor(() => expect(window.location.hash).toContain('cross=0'))
    await waitFor(() => {
      const requests = graphRequests(stub, '/api/v1/graph')
      expect(requests.at(-1)?.url.searchParams.get('cross_page_edges')).toBe('false')
    })
    expect(screen.getByRole('checkbox', { name: 'Cross-page links' })).not.toBeChecked()
    // The off state is flagged on the canvas itself, not only in the
    // completeness line at the bottom of the shell.
    expect(screen.getByText(/Cross-page links off:/)).toBeInTheDocument()
  })

  it('warns loudly when the unlimited budget is chosen explicitly', async () => {
    window.history.replaceState(null, '', '/#/graph?types=memory&budget=all')
    installFetchStub([
      ...commonRoutes(),
      {
        match: '/api/v1/graph',
        handler: (request) =>
          jsonResponse({
            nodes: [memoryNode(1)],
            edges: [],
            meta: overviewMeta({
              memory_count: 1,
              total_memory_count: 1,
              offset: Number(request.url.searchParams.get('offset') ?? 0),
            }),
          }),
      },
    ])
    render(<App />)
    expect(await screen.findByText(/1 nodes/)).toBeInTheDocument()
    expect(screen.getByText(/Unlimited requested/)).toBeInTheDocument()
  })
})

describe('graph control cluster in a focused neighbourhood', () => {
  it('requests unlimited by default in a focused neighbourhood', async () => {
    window.history.replaceState(null, '', '/#/graph?node=memory_101')
    const stub = installFetchStub(focusedStubRoutes(() => jsonResponse(subgraph())))
    render(<App />)
    expect(await screen.findByText(/Synthetic memory 101/)).toBeInTheDocument()
    expect(screen.getByLabelText('Node budget')).toHaveValue('')
    expect(screen.queryByText(/Unlimited requested/)).not.toBeInTheDocument()
    const requests = graphRequests(stub, '/api/v1/graph/subgraph')
    expect(requests.at(-1)?.url.searchParams.get('max_nodes')).toBe('100000')
  })

  it('sends the chosen finite budget and warns on unlimited', async () => {
    window.history.replaceState(null, '', '/#/graph?node=memory_101&budget=250')
    const stub = installFetchStub(focusedStubRoutes(() => jsonResponse(subgraph())))
    render(<App />)
    expect(await screen.findByText(/Synthetic memory 101/)).toBeInTheDocument()
    expect(
      graphRequests(stub, '/api/v1/graph/subgraph').at(-1)?.url.searchParams.get('max_nodes'),
    ).toBe('250')

    const user = userEvent.setup()
    const budgetInput = screen.getByLabelText('Node budget')
    await user.clear(budgetInput)
    await user.type(budgetInput, 'all{enter}')
    await waitFor(() => expect(window.location.hash).toContain('budget=all'))
    await waitFor(() => {
      expect(
        graphRequests(stub, '/api/v1/graph/subgraph').at(-1)?.url.searchParams.get('max_nodes'),
      ).toBe('100000')
    })
    expect(screen.getByText(/Unlimited requested/)).toBeInTheDocument()
  })
})

describe('graph completeness line', () => {
  function truncatedSubgraph() {
    const base = subgraph()
    return { ...base, meta: { ...base.meta, truncated: true } }
  }

  it('reports a truncated focused graph at the unlimited budget as server-capped', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true })
    window.history.replaceState(null, '', '/#/graph?node=memory_101')
    installFetchStub(focusedStubRoutes(() => jsonResponse(truncatedSubgraph())))
    render(<App />)
    expect(await screen.findByText(/4 nodes/)).toBeInTheDocument()
    expect(
      screen.getByText(/truncated at the node limit \(an unlimited budget\)/),
    ).toBeInTheDocument()
    expect(screen.getByText(/full neighbourhood size unknown/)).toBeInTheDocument()
    expect(screen.getByText(/the server still capped this view/)).toBeInTheDocument()
    expect(screen.queryByText(/smaller neighbourhood/)).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Raise node budget/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Load unlimited/ })).not.toBeInTheDocument()
  })

  it('states the unknown denominator even when the node limit was not reached', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true })
    window.history.replaceState(null, '', '/#/graph?node=memory_101')
    installFetchStub(focusedStubRoutes(() => jsonResponse(subgraph())))
    render(<App />)
    expect(await screen.findByText(/4 nodes/)).toBeInTheDocument()
    // No completeness sentence is synthesised when the server does not
    // report a denominator; the budget total still reads 4 nodes.
    expect(screen.queryByText(/neighbourhood size not reported/)).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Raise node budget/ })).not.toBeInTheDocument()
  })

  it('does not offer a larger budget once unlimited was still capped by the server', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true })
    window.history.replaceState(null, '', '/#/graph?node=memory_101&budget=all')
    installFetchStub(focusedStubRoutes(() => jsonResponse(truncatedSubgraph())))
    render(<App />)
    expect(await screen.findByText(/server still capped this view/)).toBeInTheDocument()
    expect(screen.getByText(/No larger budget is available/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Load unlimited/ })).not.toBeInTheDocument()
  })

  it('shows reported per-collection totals as ratios in the overview', async () => {
    window.history.replaceState(null, '', '/#/graph?types=memory,entity')
    installFetchStub([
      ...commonRoutes(),
      {
        match: '/api/v1/graph',
        handler: (request) =>
          jsonResponse({
            nodes: [
              memoryNode(1),
              {
                id: 'entity_9',
                type: 'entity',
                label: 'Overview entity',
                data: { id: 9, name: 'Overview entity', entity_type: 'System' },
              },
            ],
            edges: [],
            meta: overviewMeta({
              memory_count: 1,
              total_memory_count: 1,
              offset: Number(request.url.searchParams.get('offset') ?? 0),
              entity_count: 1,
              collection_limits: {
                mode: 'bounded',
                limit_per_type: 1,
                truncated: true,
                truncated_types: ['entity'],
                totals: { memory: 1, entity: 57 },
              },
            }),
          }),
      },
    ])
    render(<App />)
    await waitFor(() =>
      expect(screen.getByLabelText('Memory').closest('label')?.textContent).toContain('· 1'),
    )
    // Meta totals (not the one shown node) ride on the option at this layer.
    await waitFor(() =>
      expect(screen.getByLabelText('Include Entity').closest('label')?.textContent).toContain(
        '· 57',
      ),
    )
    expect(
      screen.getByText(/Entity results are capped by the API; some entities may be missing/),
    ).toBeInTheDocument()
  })

  it('says unknown where the overview response reports no denominator', async () => {
    window.history.replaceState(null, '', '/#/graph?types=entity')
    installFetchStub([
      ...commonRoutes(),
      {
        match: '/api/v1/graph',
        handler: (request) =>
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
            meta: overviewMeta({
              entity_count: 1,
              offset: Number(request.url.searchParams.get('offset') ?? 0),
              collection_limits: {
                mode: 'bounded',
                limit_per_type: 1,
                truncated: true,
                truncated_types: ['entity'],
              },
            }),
          }),
      },
    ])
    render(<App />)
    await waitFor(() =>
      expect(screen.getByLabelText('Include Entity').closest('label')?.textContent).toContain(
        '· 1',
      ),
    )
    expect(screen.getByText(/per-collection totals unknown/)).toBeInTheDocument()
  })

  it('shows the budget-stopped ratio with a raise action', async () => {
    window.history.replaceState(null, '', '/#/graph?types=memory&budget=100')
    installFetchStub([
      ...commonRoutes(),
      {
        match: '/api/v1/graph',
        handler: (request) => {
          const offset = Number(request.url.searchParams.get('offset') ?? 0)
          const nodes = Array.from({ length: 100 }, (_, index) => memoryNode(offset + index + 1))
          return jsonResponse({
            nodes,
            edges: [],
            meta: overviewMeta({
              memory_count: nodes.length,
              total_memory_count: 250,
              offset,
              has_more: offset === 0,
            }),
          })
        },
      },
    ])
    render(<App />)
    await waitFor(() => expect(screen.getByText(/100 nodes/)).toBeInTheDocument())
    expect(screen.getByText(/paging stopped at the 100 node budget/)).toBeInTheDocument()
    const raise = screen.getByRole('link', { name: 'Raise node budget to 250' })
    expect(raise.getAttribute('href')).toContain('budget=250')
  })

  it('notes that cross-page links are off in the completeness line', async () => {
    window.history.replaceState(null, '', '/#/graph?load=sequential&cross=0')
    installFetchStub([
      ...commonRoutes(),
      {
        match: '/api/v1/graph',
        handler: (request) =>
          jsonResponse({
            nodes: [memoryNode(1)],
            edges: [],
            meta: overviewMeta({
              memory_count: 1,
              total_memory_count: 1,
              offset: Number(request.url.searchParams.get('offset') ?? 0),
            }),
          }),
      },
    ])
    render(<App />)
    expect(await screen.findByText(/cross-page links are off/)).toBeInTheDocument()
  })
})

describe('collapsible navigation and the graph landing flag', () => {
  function landingRoutes(): RouteStub[] {
    return [
      ...commonRoutes(),
      {
        match: '/api/v1/graph',
        handler: (request) =>
          jsonResponse({
            nodes: [memoryNode(1)],
            edges: [],
            meta: overviewMeta({
              memory_count: 1,
              total_memory_count: 1,
              offset: Number(request.url.searchParams.get('offset') ?? 0),
            }),
          }),
      },
      {
        match: '/api/v1/memories',
        handler: (request) =>
          jsonResponse({
            memories: [memory(1)],
            total: 1,
            limit: Number(request.url.searchParams.get('limit') ?? 20),
            offset: Number(request.url.searchParams.get('offset') ?? 0),
          }),
      },
      {
        match: '/api/v1/projects',
        handler: (request) =>
          jsonResponse({
            projects: [],
            total: 0,
            limit: Number(request.url.searchParams.get('limit') ?? 20),
            offset: Number(request.url.searchParams.get('offset') ?? 0),
          }),
      },
    ]
  }

  it('parses a legacy landing link to the graph without changing the bare-route parse', () => {
    const flagged = parseRoute('#/?landing=graph')
    expect(flagged.kind).toBe('graph')
    if (flagged.kind === 'graph') expect(flagged.focuses).toEqual([])
    // A bare address parses straight to the graph now (no memories kind).
    expect(parseRoute('#/').kind).toBe('graph')
    expect(parseRoute('').kind).toBe('graph')
  })

  it('collapses navigation to a remembered icon rail', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#/memories')
    installFetchStub(landingRoutes())
    const first = render(<App />)
    expect(await screen.findByRole('table', { name: 'Memories' })).toBeInTheDocument()
    const aside = screen.getByRole('navigation', { name: 'Main navigation' }).closest('aside')
    expect(aside?.className).toContain('md:w-[232px]')
    const toggle = screen.getByRole('button', { name: 'Collapse navigation' })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')

    await user.click(toggle)
    await waitFor(() => expect(window.localStorage.getItem('forgetful-ui.nav-collapsed')).toBe('1'))
    expect(screen.getByRole('button', { name: 'Expand navigation' })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
    expect(aside?.className).toContain('md:w-[68px]')
    // Rail links keep their accessible names even though only icons show.
    expect(screen.getByRole('button', { name: 'Toggle Memories panel' })).toBeInTheDocument()
    first.unmount()

    render(<App />)
    expect(await screen.findByRole('table', { name: 'Memories' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Expand navigation' })).toBeInTheDocument()
  })

  it('lands on the graph from a bare address', async () => {
    window.history.replaceState(null, '', '/#/')
    installFetchStub(landingRoutes())
    render(<App />)
    expect(await screen.findByRole('region', { name: 'Graph canvas' })).toBeInTheDocument()
  })
})

describe('typed node budget', () => {
  it('sends a typed non-preset value to the focused request', async () => {
    window.history.replaceState(null, '', '/#/graph?node=memory_101&budget=247')
    const stub = installFetchStub(focusedStubRoutes(() => jsonResponse(subgraph())))
    render(<App />)
    expect(await screen.findByRole('heading', { name: /Synthetic memory 101/ })).toBeInTheDocument()
    expect(screen.getByLabelText('Node budget')).toHaveValue('247')
    expect(
      graphRequests(stub, '/api/v1/graph/subgraph').at(-1)?.url.searchParams.get('max_nodes'),
    ).toBe('247')
  })

  it('refuses an out-of-range typed value in words and keeps the default in effect', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#/graph?types=memory&budget=999999')
    const stub = installFetchStub([
      ...commonRoutes(),
      {
        match: '/api/v1/graph',
        handler: (request) =>
          jsonResponse({
            nodes: [memoryNode(1)],
            edges: [],
            meta: overviewMeta({
              memory_count: 1,
              total_memory_count: 1,
              offset: Number(request.url.searchParams.get('offset') ?? 0),
            }),
          }),
      },
    ])
    render(<App />)
    expect(await screen.findByText(/1 nodes/)).toBeInTheDocument()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/999999.*out of range/)
    expect(alert).toHaveTextContent(/1 to 10,000/)
    expect(alert).toHaveTextContent(/default budget is in effect/)
    const input = screen.getByLabelText('Node budget')
    expect(input).toHaveValue('999999')
    expect(input).toHaveAttribute('aria-invalid', 'true')
    // The typed value was not rewritten to a preset in the address bar.
    expect(window.location.hash).toContain('budget=999999')

    await user.clear(input)
    await user.type(input, '300{enter}')
    await waitFor(() => expect(window.location.hash).toContain('budget=300'))
    await waitFor(() => expect(screen.queryByText(/is out of range/)).not.toBeInTheDocument())
    expect(graphRequests(stub, '/api/v1/graph').length).toBeGreaterThan(0)
  })
})
