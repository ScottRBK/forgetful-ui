import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { BoardTitle } from '../../src/screens/graph/clusters'
import { fitActivityPageSize } from '../../src/screens/graph/columns'
import { installEventSourceMock } from '../helpers/eventSourceMock'
import {
  deferred,
  installFetchStub,
  jsonResponse,
  type RouteStub,
  type StubRequest,
} from '../helpers/fetchStub'
import { memory, project, subgraph } from '../helpers/synthetic'

// The real canvas needs a browser; Playwright covers it. These tests exercise
// the shell around it: dock, browse lists, inspector and selection sync.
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
  window.localStorage.clear()
  window.history.replaceState(null, '', '/#/memories')
})

vi.mock('../../src/components/GraphCanvas', () => ({
  default: () => <div data-testid="graph-canvas" />,
}))

describe('board title truncation', () => {
  it('carries no fixed max-width cap and shows a real hover tooltip only when actually truncated', async () => {
    const { rerender } = render(<BoardTitle text="Graph around memory Synthetic graph memory" />)
    const el = screen.getByText('Graph around memory Synthetic graph memory')
    expect(el.className).not.toContain('max-w-[')
    // No native title attribute and no tooltip bubble while it fits.
    expect(el.getAttribute('title')).toBeNull()
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    Object.defineProperty(el, 'scrollWidth', { value: 320, configurable: true })
    Object.defineProperty(el, 'clientWidth', { value: 120, configurable: true })
    window.dispatchEvent(new Event('resize'))
    rerender(<BoardTitle text="Graph around memory Synthetic graph memory" />)
    await waitFor(() =>
      expect(screen.getByRole('tooltip')).toHaveTextContent(
        'Graph around memory Synthetic graph memory',
      ),
    )
    // The bubble is the hover reveal (group-hover), not a native title.
    expect(screen.getByRole('tooltip').className).toContain('group-hover:block')
    // The hover group must participate in pointer events: the board
    // top-bar root is pointer-events-none, so without this the
    // group-hover bubble can never appear.
    expect(el.parentElement?.className).toContain('pointer-events-auto')
    expect(el.getAttribute('title')).toBeNull()
  })
})

function commonRoutes(writes = false, sessions = false, activity = false): RouteStub[] {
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
            activity_stream: activity,
            rest_writes: writes,
            sessions,
          },
        }),
    },
  ]
}

function echoPage(request: StubRequest, key: string, rows: unknown[], total?: number) {
  return jsonResponse({
    [key]: rows,
    total: total ?? rows.length,
    limit: Number(request.url.searchParams.get('limit') ?? 20),
    offset: Number(request.url.searchParams.get('offset') ?? 0),
  })
}

const planFixture = {
  id: 55,
  title: 'Synthetic plan',
  goal: 'Synthetic plan goal.',
  context: 'Synthetic plan context.',
  status: 'active',
  project_id: 3,
  task_count: 0,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
}

function shellRoutes(writes = false, sessions = false, activity = false): RouteStub[] {
  return [
    ...commonRoutes(writes, sessions, activity),
    {
      match: '/api/v1/graph',
      handler: (request) =>
        jsonResponse({
          nodes: [
            { id: 'memory_1', type: 'memory', label: 'Memory 1', data: { id: 1, importance: 5 } },
            {
              id: 'project_3',
              type: 'project',
              label: 'Synthetic project 3',
              data: { id: 3, name: 'Synthetic project 3', status: 'active' },
            },
          ],
          edges: [
            {
              id: 'memory_1_project_3',
              source: 'memory_1',
              target: 'project_3',
              type: 'memory_project',
              data: null,
            },
          ],
          meta: {
            memory_count: 1,
            total_memory_count: 1,
            offset: Number(request.url.searchParams.get('offset') ?? 0),
            limit: Number(request.url.searchParams.get('limit') ?? 100),
            has_more: false,
            entity_count: 0,
            project_count: 1,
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
      match: '/api/v1/graph/subgraph',
      handler: (request) => {
        if (request.url.searchParams.get('node_id') === 'memory_9') {
          return jsonResponse({
            nodes: [
              {
                id: 'memory_9',
                type: 'memory',
                label: 'Synthetic memory 9',
                depth: 0,
                data: { importance: 5, tags: [] },
              },
              {
                id: 'memory_101',
                type: 'memory',
                label: 'Synthetic memory 101',
                depth: 1,
                data: { importance: 5, tags: [] },
              },
            ],
            edges: [
              {
                id: 'memory_9_memory_101',
                source: 'memory_9',
                target: 'memory_101',
                type: 'memory_link',
                data: null,
              },
            ],
            meta: { truncated: false },
          })
        }
        if (request.url.searchParams.get('node_id') === 'project_3') {
          return jsonResponse({
            nodes: [
              {
                id: 'project_3',
                type: 'project',
                label: 'Synthetic project 3',
                depth: 0,
                data: { name: 'Synthetic project 3', status: 'active' },
              },
              {
                id: 'memory_101',
                type: 'memory',
                label: 'Synthetic memory 101',
                depth: 1,
                data: { importance: 5, tags: [] },
              },
            ],
            edges: [
              {
                id: 'memory_101_project_3',
                source: 'memory_101',
                target: 'project_3',
                type: 'memory_project',
                data: null,
              },
            ],
            meta: { truncated: false },
          })
        }
        if (request.url.searchParams.get('node_id') === 'memory_102') {
          return jsonResponse({
            nodes: [
              {
                id: 'memory_102',
                type: 'memory',
                label: 'Synthetic memory 102',
                depth: 0,
                data: { importance: 4, tags: [] },
              },
            ],
            edges: [],
            meta: { truncated: false },
          })
        }
        return jsonResponse(subgraph())
      },
    },
    {
      match: '/api/v1/memories',
      handler: (request) => {
        const offset = Number(request.url.searchParams.get('offset') ?? 0)
        const limit = Number(request.url.searchParams.get('limit') ?? 20)
        const scopedProject = request.url.searchParams.get('project_id')
        if (scopedProject !== null) {
          const only = memory(9, { project_ids: [Number(scopedProject)] })
          return jsonResponse({ memories: [only], total: 1, limit, offset })
        }
        const all = Array.from({ length: 25 }, (_, index) => memory(index + 1))
        return jsonResponse({
          memories: all.slice(offset, offset + limit),
          total: all.length,
          limit,
          offset,
        })
      },
    },
    {
      match: '/api/v1/projects',
      handler: (request) => echoPage(request, 'projects', [project(3, 'Synthetic project 3')]),
    },
    { match: '/api/v1/documents', handler: (request) => echoPage(request, 'documents', []) },
    { match: '/api/v1/files', handler: (request) => echoPage(request, 'files', []) },
    { match: '/api/v1/skills', handler: (request) => echoPage(request, 'skills', []) },
    { match: '/api/v1/entities', handler: (request) => echoPage(request, 'entities', []) },
    { match: '/api/v1/activity', handler: (request) => echoPage(request, 'events', []) },
    {
      match: '/api/v1/sessions',
      handler: (request) =>
        echoPage(
          request,
          'sessions',
          [
            {
              id: 5,
              title: 'Deep work session',
              cwd: '/tmp/deep-work',
              source_updated_at: '2026-01-02T10:00:00Z',
              agent: 'pi',
              project_ids: [3],
              prompt_preview: 'synthetic prompt',
            },
          ],
          1,
        ),
    },
    {
      match: '/api/v1/sessions/5',
      handler: () =>
        jsonResponse({
          id: 5,
          protocol_version: 1,
          source: { namespace: 'local', agent_name: 'pi', agent_version: '1' },
          info: { sessionId: 's5', cwd: '/tmp/deep-work' },
          project_ids: [3],
        }),
    },
    {
      match: '/api/v1/sessions/5/records',
      handler: () => jsonResponse({ records: [], next_cursor: null }),
    },
    {
      match: /^\/api\/v1\/memories\/\d+$/,
      handler: (request) => {
        const id = Number(request.url.pathname.split('/').at(-1))
        return jsonResponse(memory(id))
      },
    },
    {
      match: '/api/v1/projects/3',
      handler: () => jsonResponse(project(3, 'Synthetic project 3')),
    },
    {
      match: '/api/v1/entities/9',
      handler: () => jsonResponse({ id: 9, name: 'Synthetic entity', entity_type: 'System' }),
    },
    {
      match: '/api/v1/plans',
      handler: (request) => echoPage(request, 'plans', [planFixture]),
    },
    {
      match: '/api/v1/plans/55',
      handler: () => jsonResponse(planFixture),
    },
    { match: '/api/v1/tasks', handler: (request) => echoPage(request, 'tasks', []) },
  ]
}

describe('canvas-first shell (overview)', () => {
  it('renders dock and canvas with the memories panel hosted', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#/graph')
    installFetchStub(shellRoutes())
    render(<App />)
    expect(await screen.findByRole('region', { name: 'Graph canvas' })).toBeInTheDocument()
    // Bare overview: neither left surface is open, so the column is
    // not rendered; In this view sits in the right status region.
    expect(
      screen.queryByRole('complementary', { name: 'Collections dock' }),
    ).not.toBeInTheDocument()
    expect(await screen.findByTestId('graph-canvas')).toBeInTheDocument()
    // In-view list (from the loaded graph); the hosted panel mounts only
    // once a collection is chosen, so no screen fetches fire before that.
    expect(await screen.findByRole('button', { name: /Memory 1/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Toggle Memories panel' }))
    expect(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).toBeInTheDocument()
    expect(await screen.findByText('Synthetic memory 9')).toBeInTheDocument()
    // Plans keeps its board destination; status (incl. completeness)
    // lives in the In this view panel in the right status region.
    await user.click(screen.getByRole('button', { name: 'Toggle Plans panel' }))
    expect(await screen.findByRole('link', { name: /Synthetic plan/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Toggle Plans panel' }))
    // Closing Plans emptied the column; reopen it via Memories so the
    // in-panel node-type totals are back in the document.
    await user.click(screen.getByRole('button', { name: 'Toggle Memories panel' }))
    const inView = await screen.findByRole('region', { name: 'In this view' })
    expect(await within(inView).findByLabelText('Memory')).toBeInTheDocument()
    expect(within(inView).getByLabelText('Memory').closest('label')?.textContent).toContain('· 1')
  })

  it('opens a memory deep link on the graph with the panel pre-filtered', async () => {
    window.history.replaceState(null, '', '/#/memories/9')
    installFetchStub(shellRoutes())
    render(<App />)
    // Entry translation at render: the address keeps the deep link, the
    // canvas stays, and the memories panel opens on the record.
    expect(window.location.hash).toContain('#/memories/9')
    expect(await screen.findByRole('heading', { name: 'Synthetic memory 9' })).toBeInTheDocument()
    expect(await screen.findByTestId('graph-canvas')).toBeInTheDocument()
  })

  it('returns from a memory detail to the memories browser via its header back control', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#/graph?browser=memories')
    installFetchStub(shellRoutes())
    render(<App />)
    await user.click(await screen.findByRole('link', { name: 'Synthetic memory 1' }))
    expect(await screen.findByRole('heading', { name: 'Synthetic memory 1' })).toBeInTheDocument()
    // The canvas strip carries no back icon; the detail surface owns
    // the return to its browser.
    expect(screen.queryByRole('button', { name: 'Back to plan' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Back to Memories' }))
    expect(await screen.findByRole('link', { name: 'Synthetic memory 1' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Synthetic memory 1' })).not.toBeInTheDocument()
  })

  it('hosts the projects panel from a project deep link', async () => {
    window.history.replaceState(null, '', '/#/graph?node=project_3&browser=projects')
    installFetchStub(shellRoutes())
    render(<App />)
    expect(window.location.hash).toContain('node=project_3')
    // The focused project opens in the detail surface; closing it
    // restores the remembered projects browser with its row.
    expect(await screen.findByRole('heading', { name: 'Synthetic project 3' })).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Back to Projects' }))
    expect(await screen.findByRole('link', { name: /Synthetic project 3/ })).toBeInTheDocument()
    expect(await screen.findByTestId('graph-canvas')).toBeInTheDocument()
  })

  it('closes only the type panel via its toggle and reopens it', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#/graph')
    installFetchStub(shellRoutes())
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Toggle Memories panel' }))
    expect(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).toBeInTheDocument()
    expect(await screen.findByText('Synthetic memory 9')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Toggle Memories panel' }))
    // The left column is one surface: closing the browser closes the
    // column with it. In this view (right region) is untouched.
    expect(
      screen.queryByRole('complementary', { name: 'Collections dock' }),
    ).not.toBeInTheDocument()
    expect(screen.queryByText('Synthetic memory 9')).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'In this view' })).toBeInTheDocument()
    await waitFor(() => {
      const stored = window.localStorage.getItem('forgetful-ui.graph-layout') ?? ''
      expect(JSON.parse(stored).leftOpen).toBe(false)
    })
    await user.click(screen.getByRole('button', { name: 'Toggle Memories panel' }))
    expect(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).toBeInTheDocument()
    // In this view closes from its own bottom-right toggle.
    await user.click(screen.getByRole('button', { name: 'Toggle in this view panel' }))
    expect(screen.queryByRole('region', { name: 'In this view' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Toggle in this view panel' }))
    expect(await screen.findByRole('region', { name: 'In this view' })).toBeInTheDocument()
  })
})

describe('canvas-first shell (focused)', () => {
  it('keeps dock and inspector around a focused neighbourhood', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#/graph?node=memory_101')
    installFetchStub(shellRoutes())
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Toggle Memories panel' }))
    expect(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).toBeInTheDocument()
    expect(await screen.findByTestId('graph-canvas')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Synthetic memory 102/ }))
    expect(await screen.findByRole('heading', { name: 'Synthetic memory 102' })).toBeInTheDocument()
    expect(window.location.hash).toContain('node=memory_102')
  })

  it('edits a memory in the inspector without leaving the canvas', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#/graph?node=memory_101')
    installFetchStub(shellRoutes(true))
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Edit memory' }))
    expect(await screen.findByLabelText('Title')).toBeInTheDocument()
    expect(window.location.hash).toContain('#/graph')
    expect(window.location.hash).toContain('node=memory_101')
  })
})

describe('browse scope', () => {
  it('scopes the hosted memories panel to the focused project, with full corpus one select away', async () => {
    window.history.replaceState(null, '', '/#/graph?node=project_3')
    installFetchStub(shellRoutes())
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Toggle Memories panel' }))
    const projectFilter = await screen.findByLabelText('Project filter')
    await waitFor(() => expect(projectFilter).toHaveValue('3'))
    expect(await screen.findByText('Synthetic memory 9')).toBeInTheDocument()

    await user.selectOptions(projectFilter, '')
    expect(await screen.findByText('Synthetic memory 1')).toBeInTheDocument()
  })

  it('hosts the documents panel even when documents are filtered out of the graph view', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#/graph?types=memory,project')
    installFetchStub(shellRoutes())
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Toggle Documents panel' }))
    expect(screen.getByRole('button', { name: 'Toggle Documents panel' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).toBeInTheDocument()
  })

  it('hosts the entities panel which has no project filter to scope by', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#/graph?node=project_3')
    installFetchStub(shellRoutes())
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Toggle Entities panel' }))
    expect(screen.getByRole('button', { name: 'Toggle Entities panel' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.queryByLabelText('Project filter')).not.toBeInTheDocument()
  })
})

describe('status strip honesty', () => {
  it('shows loading instead of zero counts before the first load lands', async () => {
    const gate = deferred<Response>()
    window.history.replaceState(null, '', '/#/graph')
    installFetchStub([...commonRoutes(), { match: '/api/v1/graph', handler: () => gate.promise }])
    render(<App />)
    // No zero counts while loading: no node total beside the budget
    // and no workspace status line at all.
    await waitFor(() => expect(screen.queryByText(/Workspace status/)).not.toBeInTheDocument())
    expect(screen.queryByText(/0 nodes/)).not.toBeInTheDocument()
    expect(screen.queryByText(/0 memories/)).not.toBeInTheDocument()
    gate.resolve(
      jsonResponse({
        nodes: [
          { id: 'memory_1', type: 'memory', label: 'Memory 1', data: { id: 1, importance: 5 } },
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
    )
    expect(await screen.findByText(/1 nodes/)).toBeInTheDocument()
    expect(screen.queryByText(/Workspace status/)).not.toBeInTheDocument()
  })
})

describe('sessions browser mode', () => {
  it('hosts sessions in the browser only when discovery advertises them', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#/graph')
    installFetchStub(shellRoutes(false, true))
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Toggle Sessions panel' }))
    expect(await screen.findByText('Deep work session')).toBeInTheDocument()
  })

  it('hides sessions mode when discovery does not advertise it', async () => {
    window.history.replaceState(null, '', '/#/graph')
    installFetchStub(shellRoutes(false, false))
    render(<App />)
    await screen.findByRole('region', { name: 'Graph canvas' })
    expect(screen.queryByRole('button', { name: 'Toggle Sessions panel' })).not.toBeInTheDocument()
  })

  it('opens a session deep link into the browser panel', async () => {
    window.history.replaceState(null, '', '/#/graph?browser=sessions&browserId=5')
    installFetchStub(shellRoutes(false, true))
    render(<App />)
    // The deep-linked session opens in the detail surface (the stub
    // session carries no title, so the heading is its id form).
    expect(await screen.findByRole('heading', { name: 'Session #5' })).toBeInTheDocument()
    expect(window.location.hash).toContain('browserId=5')
  })
})

describe('timeline overlay', () => {
  it('opens in the left column on the graph-owned stream and closes with Escape', async () => {
    const user = userEvent.setup()
    const eventSource = installEventSourceMock()
    window.history.replaceState(null, '', '/#/graph')
    installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    await screen.findByRole('region', { name: 'Graph canvas' })
    await waitFor(() => expect(eventSource.instances).toHaveLength(1))

    const activityButton = screen.getByRole('button', { name: 'Toggle activity stream panel' })
    await user.click(activityButton)
    expect(await screen.findByText('No activity events')).toBeInTheDocument()
    // Opening the panel must not open a second socket.
    expect(eventSource.instances).toHaveLength(1)
    const source = eventSource.last()
    await act(async () => {
      source?.dispatch('open')
      source?.dispatch(
        'activity',
        JSON.stringify({
          seq: 41,
          entity_type: 'memory',
          entity_id: 902,
          action: 'created',
          snapshot: { title: 'Live overlay memory' },
          created_at: '2026-01-03T00:00:00Z',
        }),
      )
    })
    expect(await screen.findByText('created memory #902')).toBeInTheDocument()
    expect(eventSource.instances).toHaveLength(1)

    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByText('No activity events')).not.toBeInTheDocument())
    expect(activityButton).toHaveFocus()
  })

  it('refreshes the graph on activity after a debounce, without polling when idle', async () => {
    const user = userEvent.setup()
    const eventSource = installEventSourceMock()
    window.history.replaceState(null, '', '/#/graph')
    const stub = installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    await screen.findByRole('region', { name: 'Graph canvas' })
    const graphRequests = () =>
      stub.requests.filter((request) => request.url.pathname === '/api/v1/graph').length
    await user.click(await screen.findByRole('button', { name: /Memory 1/ }))
    expect(await screen.findByRole('heading', { name: 'Synthetic memory 1' })).toBeInTheDocument()
    const before = graphRequests()
    await new Promise((resolve) => setTimeout(resolve, 1700))
    expect(graphRequests()).toBe(before)

    const source = eventSource.last()
    await act(async () => {
      source?.dispatch('open')
      source?.dispatch(
        'activity',
        JSON.stringify({
          seq: 61,
          entity_type: 'memory',
          entity_id: 902,
          action: 'created',
          snapshot: { title: 'Live overlay memory' },
          created_at: '2026-01-03T00:00:00Z',
        }),
      )
    })
    const subgraphRequests = () =>
      stub.requests.filter((request) => request.url.pathname === '/api/v1/graph/subgraph').length
    await waitFor(() => expect(subgraphRequests()).toBe(1), { timeout: 4000 })
    // The patch fetched one bounded subgraph for the created record; the
    // overview itself was not reloaded.
    expect(graphRequests()).toBe(before)
    // Selection survived the patch untouched.
    expect(screen.getByRole('heading', { name: 'Synthetic memory 1' })).toBeInTheDocument()
  }, 15000)

  it('resyncs the overview when the stream reports a sequence gap', async () => {
    const eventSource = installEventSourceMock()
    window.history.replaceState(null, '', '/#/graph')
    const stub = installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    await screen.findByRole('region', { name: 'Graph canvas' })
    await waitFor(() => expect(eventSource.instances).toHaveLength(1))
    const source = eventSource.last()
    const graphRequests = () =>
      stub.requests.filter((request) => request.url.pathname === '/api/v1/graph').length
    await act(async () => {
      source?.dispatch('open')
      source?.dispatch(
        'activity',
        JSON.stringify({
          seq: 1,
          entity_type: 'memory',
          entity_id: 902,
          action: 'created',
          snapshot: { id: 902, title: 'Gap created memory', importance: 5 },
          created_at: '2026-01-03T00:00:00Z',
        }),
      )
    })
    await waitFor(
      () =>
        expect(
          stub.requests.filter((request) => request.url.pathname === '/api/v1/graph/subgraph')
            .length,
        ).toBeGreaterThan(0),
      { timeout: 6000 },
    )
    const before = graphRequests()
    await act(async () => {
      source?.dispatch(
        'activity',
        JSON.stringify({
          seq: 10,
          entity_type: 'memory',
          entity_id: 902,
          action: 'updated',
          snapshot: { id: 902, title: 'Gap renamed memory', importance: 5 },
          created_at: '2026-01-03T00:00:00Z',
        }),
      )
    })
    await waitFor(() => expect(graphRequests()).toBeGreaterThan(before), { timeout: 6000 })
  })

  it.each([
    ['memories', 'q=zzz-no-match'],
    ['projects', 'q=zzz-no-match'],
    ['documents', 'q=zzz-no-match'],
    ['code', 'q=zzz-no-match'],
    ['files', 'q=zzz-no-match'],
    ['skills', 'q=zzz-no-match'],
    ['entities', 'q=zzz-no-match'],
    ['plans', 'planStatus=draft'],
  ])('the %s browser filter leaves the graph unchanged', async (browser, query) => {
    window.history.replaceState(null, '', `/#/graph?browser=${browser}&${query}`)
    installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    expect(await screen.findByRole('button', { name: /Memory 1/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Synthetic project 3/ })).toBeInTheDocument()
    expect(screen.getByText(/2 nodes/)).toBeInTheDocument()
    expect(screen.queryByText(/hidden by the open panel filter/)).not.toBeInTheDocument()
  })

  it('typing in the memory browser search filters only the list', async () => {
    window.history.replaceState(null, '', '/#/graph?browser=memories')
    installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    const user = userEvent.setup()
    expect(await screen.findByRole('button', { name: /Memory 1/ })).toBeInTheDocument()
    const search = await screen.findByLabelText(/Search memories/i)
    await user.type(search, 'zzz-no-match')
    await user.keyboard('{Enter}')
    await waitFor(() => expect(window.location.hash).toContain('q=zzz-no-match'))
    expect(screen.getByRole('button', { name: /Memory 1/ })).toBeInTheDocument()
    expect(screen.getByText(/2 nodes/)).toBeInTheDocument()
  })

  it('memories browser search sends the active obsolete filter to the server', async () => {
    const seen: URL[] = []
    window.history.replaceState(null, '', '/#/graph?browser=memories&obsolete=only')
    installFetchStub([
      {
        match: '/api/v1/memories',
        handler: (request) => {
          seen.push(request.url)
          return echoPage(request, 'memories', [])
        },
      },
      ...shellRoutes(false, false, true),
    ])
    render(<App />)
    await screen.findByLabelText(/Search memories/i)
    await waitFor(() => expect(seen.length).toBeGreaterThan(0))
    // UI 'only' travels as the server wire value 'obsolete'.
    expect(seen.every((u) => u.searchParams.get('obsolete') === 'obsolete')).toBe(true)
  })

  it('memory browser search input fits its full placeholder and tooltips it', async () => {
    window.history.replaceState(null, '', '/#/graph?browser=memories')
    installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    const search = await screen.findByLabelText(/Search memories/i)
    expect(search).toHaveAttribute('placeholder', 'Search title, content, context')
    // Wide enough that the placeholder is not clipped where the
    // column allows, and hover reveals the full text regardless.
    expect(search.className).toContain('min-w-[13rem]')
    // .field caps inputs at max-width:200px; the search input opts
    // out so the full placeholder can show where the column allows.
    expect(search.className).toContain('max-w-none')
    expect(search).toHaveAttribute('title', 'Search title, content, context')
  })

  it('node detail header is a single type-aware heading with no duplicate badge or Open-in action', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#/graph')
    installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /Memory 1/ }))
    expect(await screen.findByRole('heading', { name: 'Memory detail' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Node detail' })).not.toBeInTheDocument()
    // No eyebrow repetition of the heading inside the body, no type
    // badge chip, and no Open-in action duplicating Focus neighbourhood.
    expect(screen.queryByText('Memory detail', { selector: 'p' })).not.toBeInTheDocument()
    expect(
      [...document.querySelectorAll('#detail-surface span')].some(
        (el) => el.textContent?.trim() === 'Memory',
      ),
    ).toBe(false)
    expect(screen.queryByRole('link', { name: 'Open in Memories' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Focus neighbourhood' })).toBeInTheDocument()
  })

  it('top bar lays out in three zones: title left, graph controls centered, tools right', async () => {
    window.history.replaceState(null, '', '/#/graph')
    installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    await screen.findByRole('region', { name: 'Graph canvas' })
    const zones = [...document.querySelectorAll('[data-topbar-zone]')].map((el) =>
      el.getAttribute('data-topbar-zone'),
    )
    expect(zones).toEqual(['title', 'controls', 'tools'])
    const title = screen.getByText('Graph overview')
    expect(title.closest('[data-topbar-zone]')?.getAttribute('data-topbar-zone')).toBe('title')
    const budget = screen.getByLabelText('Node budget')
    expect(budget.closest('[data-topbar-zone]')?.getAttribute('data-topbar-zone')).toBe('controls')
    const reset = screen.getByRole('button', { name: 'Reset layout' })
    expect(reset.closest('[data-topbar-zone]')?.getAttribute('data-topbar-zone')).toBe('tools')
  })

  it('shows created, updated and deleted live writes in the graph without a reload', async () => {
    const eventSource = installEventSourceMock()
    window.history.replaceState(null, '', '/#/graph')
    const _stub = installFetchStub([
      {
        match: '/api/v1/graph/subgraph',
        handler: (request) => {
          if (request.url.searchParams.get('node_id') === 'memory_902') {
            return jsonResponse({
              nodes: [
                {
                  id: 'memory_902',
                  type: 'memory',
                  label: 'Live created memory',
                  depth: 0,
                  data: { importance: 5 },
                },
                {
                  id: 'memory_1',
                  type: 'memory',
                  label: 'Memory 1',
                  depth: 1,
                  data: { importance: 5 },
                },
              ],
              edges: [
                {
                  id: 'e902',
                  source: 'memory_902',
                  target: 'memory_1',
                  type: 'memory_link',
                  data: null,
                },
              ],
              meta: { truncated: false },
            })
          }
          return jsonResponse({ error: 'unexpected subgraph' }, 404)
        },
      },
      {
        match: '/api/v1/memories/902',
        handler: () =>
          jsonResponse({
            id: 902,
            title: 'Live renamed memory',
            content: 'live',
            context: 'live',
            importance: 6,
            keywords: [],
            tags: [],
          }),
      },
      ...shellRoutes(false, false, true),
    ])
    render(<App />)
    await screen.findByRole('region', { name: 'Graph canvas' })
    await waitFor(() => expect(eventSource.instances).toHaveLength(1))
    const source = eventSource.last()
    let opened = false
    const dispatch = async (frame: Record<string, unknown>) => {
      await act(async () => {
        if (!opened) {
          opened = true
          source?.dispatch('open')
        }
        source?.dispatch('activity', JSON.stringify(frame))
      })
    }
    await dispatch({
      seq: 1,
      entity_type: 'memory',
      entity_id: 902,
      action: 'created',
      snapshot: { id: 902, title: 'Live created memory', importance: 5 },
      created_at: '2026-01-03T00:00:00Z',
    })
    expect(
      await screen.findByRole('button', { name: /Live created memory/ }, { timeout: 6000 }),
    ).toBeInTheDocument()
    await dispatch({
      seq: 2,
      entity_type: 'memory',
      entity_id: 902,
      action: 'updated',
      snapshot: { id: 902, title: 'Live renamed memory', importance: 6 },
      created_at: '2026-01-03T00:00:00Z',
    })
    expect(
      await screen.findByRole('button', { name: /Live renamed memory/ }, { timeout: 6000 }),
    ).toBeInTheDocument()
    await dispatch({
      seq: 3,
      entity_type: 'memory',
      entity_id: 902,
      action: 'deleted',
      snapshot: { id: 902, title: 'Live renamed memory' },
      created_at: '2026-01-03T00:00:00Z',
    })
    await waitFor(
      () =>
        expect(
          screen.queryByRole('button', { name: /Live renamed memory/ }),
        ).not.toBeInTheDocument(),
      { timeout: 6000 },
    )
  }, 15000)

  it('ignores reads and absent-entity updates instead of looping on its own loads', async () => {
    const eventSource = installEventSourceMock()
    window.history.replaceState(null, '', '/#/graph')
    const stub = installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    await screen.findByRole('region', { name: 'Graph canvas' })
    await waitFor(() => expect(eventSource.instances).toHaveLength(1))
    const source = eventSource.last()
    await act(async () => {
      source?.dispatch('open')
    })
    const graphRequests = () =>
      stub.requests.filter((request) => request.url.pathname === '/api/v1/graph').length
    const frame = (seq: number, action: string, entityType: string, entityId: number) => ({
      seq,
      entity_type: entityType,
      entity_id: entityId,
      action,
      snapshot: { ids: [1, 2, 3] },
      created_at: '2026-01-03T00:00:00Z',
    })
    const before = graphRequests()
    await act(async () => {
      source?.dispatch('activity', JSON.stringify(frame(71, 'queried', 'project', 0)))
      source?.dispatch('activity', JSON.stringify(frame(72, 'read', 'memory', 1)))
      source?.dispatch('activity', JSON.stringify(frame(73, 'updated', 'memory', 999)))
    })
    // Well past the debounce window: reads and absent-entity writes must
    // not have produced a single extra graph request.
    await new Promise((resolve) => setTimeout(resolve, 1800))
    expect(graphRequests()).toBe(before)

    const detailRequests = () =>
      stub.requests.filter((request) => request.url.pathname === '/api/v1/memories/1').length
    const detailBefore = detailRequests()
    await act(async () => {
      source?.dispatch('activity', JSON.stringify(frame(74, 'updated', 'memory', 1)))
    })
    await waitFor(() => expect(detailRequests()).toBe(detailBefore + 1), { timeout: 4000 })
    expect(graphRequests()).toBe(before)

    await act(async () => {
      source?.dispatch('activity', JSON.stringify(frame(75, 'deleted', 'memory', 1)))
    })
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /Memory 1/ })).not.toBeInTheDocument(),
    )
    expect(graphRequests()).toBe(before)
  }, 15000)
})

describe('realtime patching verbs', () => {
  async function renderLive(route: string, extra: RouteStub[] = []) {
    const eventSource = installEventSourceMock()
    window.history.replaceState(null, '', route)
    const stub = installFetchStub([...extra, ...shellRoutes(false, false, true)])
    render(<App />)
    await screen.findByRole('region', { name: 'Graph canvas' })
    await waitFor(() => expect(eventSource.instances).toHaveLength(1))
    const source = eventSource.last()
    await act(async () => {
      source?.dispatch('open')
    })
    return { stub, source }
  }

  it('updated patches the label in place from the snapshot without refetching', async () => {
    const { stub, source } = await renderLive('/#/graph')
    const graphRequests = () =>
      stub.requests.filter((request) => request.url.pathname === '/api/v1/graph').length
    const before = graphRequests()
    await act(async () => {
      source?.dispatch(
        'activity',
        JSON.stringify({
          seq: 81,
          entity_type: 'memory',
          entity_id: 1,
          action: 'updated',
          snapshot: { title: 'Renamed live memory', importance: 5 },
          created_at: '2026-01-03T00:00:00Z',
        }),
      )
    })
    expect(
      await screen.findByRole('button', { name: /Renamed live memory/ }, { timeout: 5000 }),
    ).toBeInTheDocument()
    expect(graphRequests()).toBe(before)
  }, 15000)

  it('created link adds the linked node and its edge', async () => {
    const { source } = await renderLive('/#/graph', [
      {
        match: '/api/v1/graph/subgraph',
        handler: (request) => {
          if (request.url.searchParams.get('node_id') !== 'memory_1') {
            return jsonResponse({ error: 'unexpected subgraph anchor' }, 500)
          }
          return jsonResponse({
            nodes: [
              {
                id: 'memory_101',
                type: 'memory',
                label: 'Synthetic memory 101',
                depth: 1,
                data: { importance: 5, tags: [] },
              },
            ],
            edges: [
              {
                id: 'memory_1_memory_101',
                source: 'memory_1',
                target: 'memory_101',
                type: 'memory_link',
                data: null,
              },
            ],
            meta: { truncated: false },
          })
        },
      },
    ])
    await act(async () => {
      source?.dispatch(
        'activity',
        JSON.stringify({
          seq: 82,
          entity_type: 'link',
          entity_id: 101,
          action: 'created',
          snapshot: { source_id: 1, target_id: 101 },
          created_at: '2026-01-03T00:00:00Z',
        }),
      )
    })
    expect(
      await screen.findByRole('button', { name: /Synthetic memory 101/ }, { timeout: 5000 }),
    ).toBeInTheDocument()
  }, 15000)

  it('deleted link drops the edge from the connections panel', async () => {
    const { source } = await renderLive('/#/graph')
    const dock = await screen.findByRole('region', { name: 'In this view' })
    expect(await within(dock).findByText(/Project membership/)).toBeInTheDocument()
    await act(async () => {
      source?.dispatch(
        'activity',
        JSON.stringify({
          seq: 83,
          entity_type: 'link',
          entity_id: 0,
          action: 'deleted',
          snapshot: { memory_id: 1, project_id: 3 },
          created_at: '2026-01-03T00:00:00Z',
        }),
      )
    })
    await waitFor(
      () =>
        expect(
          within(dock)
            .getByText(/Project membership/)
            .closest('label'),
        ).not.toHaveTextContent('·'),
      { timeout: 5000 },
    )
  }, 15000)

  it('out-of-scope creation increments Left out and offers to widen scope', async () => {
    const { source } = await renderLive('/#/graph?project=3')
    await act(async () => {
      source?.dispatch(
        'activity',
        JSON.stringify({
          seq: 84,
          entity_type: 'memory',
          entity_id: 902,
          action: 'created',
          snapshot: { title: 'Outside memory', project_ids: [8] },
          created_at: '2026-01-03T00:00:00Z',
        }),
      )
    })
    const dock = await screen.findByRole('region', { name: 'In this view' })
    expect(
      await within(dock).findByText(/Left out/, undefined, { timeout: 5000 }),
    ).toBeInTheDocument()
    await userEvent
      .setup()
      .click(await within(dock).findByRole('button', { name: 'Clear project filter' }))
    expect(window.location.hash).not.toContain('project=3')
  }, 15000)
})

describe('inspector delete', () => {
  it('offers the existing delete confirmation in the inspector', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#/graph')
    installFetchStub(shellRoutes(true))
    render(<App />)
    await screen.findByRole('region', { name: 'Graph canvas' })
    await user.click(
      await screen.findByRole('button', { name: /Synthetic project 3/ }, { timeout: 8000 }),
    )
    await user.click(await screen.findByRole('button', { name: 'Delete project' }))
    expect(
      await screen.findByText(/Delete project “Synthetic project 3” permanently/),
    ).toBeInTheDocument()
    expect(window.location.hash).toContain('#/graph')
  }, 15000)
})

describe('session inspector', () => {
  it('shows a deep-linked session in the inspector when the dock is closed', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '#/graph?browser=sessions&browserId=5')
    installFetchStub(shellRoutes(true, true))
    render(<App />)
    expect(
      await screen.findByRole('heading', { name: 'Session #5' }, { timeout: 8000 }),
    ).toBeInTheDocument()
    const dock = await screen.findByRole('complementary', { name: 'Collections dock' })
    expect(within(dock).getByRole('heading', { name: 'Session #5' })).toBeInTheDocument()
    expect(within(dock).getByRole('button', { name: /Delete session/ })).toBeInTheDocument()
    expect(within(dock).getByRole('button', { name: 'Edit session title' })).toBeInTheDocument()
    // Toggling Sessions swaps the detail surface for the browser list.
    await user.click(screen.getByRole('button', { name: 'Toggle Sessions panel' }))
    expect(
      await within(
        await screen.findByRole('complementary', { name: 'Collections dock' }),
      ).findByText('Deep work session'),
    ).toBeInTheDocument()
  }, 15000)
})

describe('cross-boundary panel survival', () => {
  it('restores the hosted panel filter across overview/focused changes', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '#/graph?browser=memories')
    installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    const search = await screen.findByLabelText('Search memories', {}, { timeout: 8000 })
    await user.click(search)
    await user.type(search, 'synth{Enter}')
    await waitFor(() => expect(window.location.hash).toContain('q=synth'))
    // Cross into the focused shell the way a panel navigation does
    // (hash change): the one left surface swaps to the detail.
    window.location.hash = '#/graph?node=memory_1&browser=memories&q=synth'
    await screen.findByRole('heading', { name: /Graph around/ })
    await user.click(await screen.findByRole('button', { name: 'Back to Memories' }))
    // Closing the detail restores the browser with its filter intact,
    // and focus returns to the panel's rail toggle.
    const restored = await screen.findByLabelText('Search memories')
    expect(restored).toHaveValue('synth')
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Toggle Memories panel' }),
    )
  }, 15000)
})

describe('browse selection', () => {
  it('selects a drawn browser row in place and writes browserId to the route', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '#/graph?browser=memories')
    const stub = installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    await screen.findByRole('region', { name: 'Graph canvas' })
    const _hashBefore = window.location.hash
    await user.click(
      await screen.findByRole('link', { name: 'Synthetic memory 1' }, { timeout: 8000 }),
    )
    expect(await screen.findByRole('heading', { name: 'Synthetic memory 1' })).toBeInTheDocument()
    expect(window.location.hash).toBe('#/graph?browser=memories&browserId=1')
    // Exactly one detail fetch: the inspector's. The hosted screen never
    // mounted its own detail view for the row.
    const detailRequests = stub.requests.filter(
      (request) => request.url.pathname === '/api/v1/memories/1',
    ).length
    expect(detailRequests).toBe(1)
  }, 15000)

  it('adds an undrawn browser row to the view and selects it in place', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '#/graph?browser=memories')
    installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    await screen.findByRole('region', { name: 'Graph canvas' })
    const _hashBefore = window.location.hash
    await user.click(
      await screen.findByRole('link', { name: 'Synthetic memory 2' }, { timeout: 8000 }),
    )
    expect(await screen.findByRole('heading', { name: 'Synthetic memory 2' })).toBeInTheDocument()
    expect(window.location.hash).toBe('#/graph?browser=memories&browserId=2')
  }, 15000)
})

describe('url surface model', () => {
  it('opens a record detail from a bare browserId deep link with no browser', async () => {
    window.history.replaceState(null, '', '/#/graph?browserId=1')
    installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Synthetic memory 1' })).toBeInTheDocument()
  })

  it('opens detail in front of its browser when both parameters are present, and closing clears browserId', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#/graph?browser=memories&browserId=1')
    installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Synthetic memory 1' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Back to Memories' }))
    expect(await screen.findByLabelText('Search memories')).toBeInTheDocument()
    expect(window.location.hash).toContain('browser=memories')
    expect(window.location.hash).not.toContain('browserId')
  })

  it('names a typed id addressed inside the wrong collection instead of falling back', async () => {
    window.history.replaceState(null, '', '/#/graph?browser=memories&browserId=entity_9')
    installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    expect(
      await screen.findByText(/entity id was requested inside a memory detail/, undefined, {
        timeout: 8000,
      }),
    ).toBeInTheDocument()
  }, 15000)

  it('steps detail to browser to overview on Back and retraces on Forward', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#/graph')
    installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    await screen.findByRole('region', { name: 'Graph canvas' })
    await user.click(await screen.findByRole('button', { name: 'Toggle Memories panel' }))
    expect(await screen.findByLabelText('Search memories')).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Synthetic memory 1' }))
    expect(await screen.findByRole('heading', { name: 'Synthetic memory 1' })).toBeInTheDocument()
    window.history.back()
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Synthetic memory 1' })).not.toBeInTheDocument(),
    )
    expect(await screen.findByLabelText('Search memories')).toBeInTheDocument()
    window.history.back()
    await waitFor(() =>
      expect(
        screen.queryByRole('complementary', { name: 'Collections dock' }),
      ).not.toBeInTheDocument(),
    )
    window.history.forward()
    expect(await screen.findByLabelText('Search memories')).toBeInTheDocument()
    window.history.forward()
    expect(await screen.findByRole('heading', { name: 'Synthetic memory 1' })).toBeInTheDocument()
  }, 15000)

  it('opens the correct detail for a project node clicked while a stale browser value is present', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#/graph?browser=memories')
    installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /Synthetic project 3/ }))
    expect(await screen.findByRole('heading', { name: 'Synthetic project 3' })).toBeInTheDocument()
    expect(window.location.hash).toContain('browser=projects')
    expect(window.location.hash).toContain('browserId=3')
  })
})

describe('activity fit', () => {
  it('fits as many rows as the measured list holds, uncapped', () => {
    expect(fitActivityPageSize(430, 30)).toBe(14)
    expect(fitActivityPageSize(860, 30)).toBe(28)
    expect(fitActivityPageSize(29, 30)).toBe(1)
    expect(fitActivityPageSize(0, 30)).toBe(1)
    expect(fitActivityPageSize(430, 0)).toBe(1)
  })
})

describe('bare browserId resolution', () => {
  it('rewrites a unique bare id to its canonical collection in the url', async () => {
    window.history.replaceState(null, '', '/#/graph?browserId=1')
    installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    await waitFor(() => expect(window.location.hash).toContain('browser=memories'))
    expect(window.location.hash).toContain('browserId=1')
  })

  it('shows a neutral resolving state for a bare id, never a wrong-type surface', async () => {
    window.history.replaceState(null, '', '/#/graph?browserId=424242')
    installFetchStub([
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
      {
        match: '/api/v1/memories/424242',
        handler: () => new Promise(() => {}),
      },
      ...shellRoutes(false, false, true),
    ])
    render(<App />)
    expect(await screen.findByText(/Resolving record/)).toBeInTheDocument()
    expect(screen.queryByText(/Wrong record type/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Select a record to see its detail/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Select a record to see its node detail/)).not.toBeInTheDocument()
  })

  it('never resolves a bare id to a session; it probes every collection instead', async () => {
    window.history.replaceState(null, '', '/#/graph?browserId=133&types=memory,plan')
    installFetchStub([
      {
        match: '/api/v1/memories/133',
        handler: () => jsonResponse({ error: 'Memory not found' }, 404),
      },
      ...shellRoutes(false, true),
    ])
    render(<App />)
    expect(
      await screen.findByText(/No record with id 133 exists in any collection/),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Session not found/)).not.toBeInTheDocument()
    expect(screen.queryByText(/SESSION DETAIL/i)).not.toBeInTheDocument()
    expect(window.location.hash).toContain('browserId=133')
    expect(window.location.hash).not.toContain('browser=')
  })

  it('resolves a bare id only when exactly one record in the view carries it', async () => {
    window.history.replaceState(null, '', '/#/graph?browserId=1')
    installFetchStub(shellRoutes(false, true))
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Synthetic memory 1' })).toBeInTheDocument()
    expect(screen.queryByText(/Session not found/)).not.toBeInTheDocument()
  })

  it('names a missing plan addressed by browser=plans&browserId instead of opening the browser silently', async () => {
    window.history.replaceState(null, '', '/#/graph?browser=plans&browserId=1335')
    installFetchStub([
      ...shellRoutes(false, false, true),
      {
        match: '/api/v1/plans/1335',
        handler: () => jsonResponse({ error: 'Plan not found' }, 404),
      },
    ])
    render(<App />)
    expect(await screen.findByText(/No plan with id 1335/)).toBeInTheDocument()
  })
})

describe('ambiguous and missing addressed records', () => {
  const ambiguousRoutes = () => [
    {
      match: '/api/v1/memories/133',
      handler: () =>
        jsonResponse({
          id: 133,
          title: 'Ambiguous memory',
          content: 'c',
          context: 'c',
          importance: 5,
          keywords: [],
          tags: [],
          project_id: 7,
        }),
    },
    {
      match: '/api/v1/graph',
      handler: () => {
        return jsonResponse({
          nodes: [
            {
              id: 'memory_133',
              type: 'memory',
              label: 'Ambiguous memory',
              data: { importance: 5 },
            },
            {
              id: 'plan_133',
              type: 'plan',
              label: 'Ambiguous plan',
              data: { id: 133, name: 'Ambiguous plan', status: 'active' },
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
            plan_count: 1,
            task_count: 0,
            edge_count: 0,
          },
        })
      },
    },
    {
      match: '/api/v1/plans/133',
      handler: () =>
        jsonResponse({
          id: 133,
          title: 'Ambiguous plan',
          goal: 'Ambiguous goal.',
          status: 'active',
          project_id: null,
          task_count: 0,
        }),
    },
    ...shellRoutes(false, false, true),
  ]

  it('lists ambiguous bare-id candidates for the operator to pick, then rewrites the url', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#/graph?browserId=133&types=memory,plan')
    installFetchStub(ambiguousRoutes())
    render(<App />)
    expect(
      await screen.findByRole('button', { name: /Ambiguous memory \(memory #133\)/ }),
    ).toBeInTheDocument()
    expect(
      await screen.findByRole('button', { name: /Ambiguous plan \(plan #133\)/ }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Ambiguous plan \(plan #133\)/ }))
    expect(window.location.hash).toContain('browser=plans')
    expect(window.location.hash).toContain('browserId=133')
    expect(await screen.findByRole('heading', { name: 'Ambiguous plan' })).toBeInTheDocument()
  })

  it('regression: clicking a plan whose id collides with a task opens the plan directly, no disambiguation', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#/graph?types=memory,project,plan,task')
    installFetchStub([
      {
        match: '/api/v1/graph',
        handler: () =>
          jsonResponse({
            nodes: [
              {
                id: 'plan_55',
                type: 'plan',
                label: 'Synthetic plan',
                data: { id: 55, title: 'Synthetic plan', status: 'active', project_id: 3 },
              },
              {
                id: 'task_55',
                type: 'task',
                label: 'Synthetic task',
                data: { id: 55, plan_id: 55, title: 'Synthetic task', state: 'todo' },
              },
              { id: 'memory_1', type: 'memory', label: 'Memory 1', data: { id: 1, importance: 5 } },
              {
                id: 'project_3',
                type: 'project',
                label: 'Synthetic project 3',
                data: { id: 3, name: 'Synthetic project 3', status: 'active' },
              },
            ],
            edges: [
              { id: 'e1', source: 'plan_55', target: 'task_55', type: 'plan_task' },
              { id: 'e2', source: 'memory_1', target: 'project_3', type: 'memory_project' },
            ],
            meta: {
              memory_count: 1,
              total_memory_count: 1,
              offset: 0,
              limit: 100,
              has_more: false,
              entity_count: 0,
              project_count: 1,
              document_count: 0,
              code_artifact_count: 0,
              file_count: 0,
              skill_count: 0,
              plan_count: 1,
              task_count: 1,
              edge_count: 2,
            },
          }),
      },
      {
        match: '/api/v1/tasks/55',
        handler: () =>
          jsonResponse({
            id: 55,
            plan_id: 55,
            title: 'Synthetic task',
            state: 'todo',
            description: 'Synthetic task description.',
            criteria: [],
          }),
      },
      ...shellRoutes(false, false, true),
    ])
    render(<App />)
    // A direct click carries the node type: plan and task share id
    // 55 in this view, yet the plan opens straight away.
    await user.click(await screen.findByRole('button', { name: /Synthetic plan/ }))
    expect(await screen.findByRole('heading', { name: 'Synthetic plan' })).toBeInTheDocument()
    expect(screen.queryByText('Which record did you mean?')).not.toBeInTheDocument()
    expect(window.location.hash).toContain('browserId=55')
    expect(window.location.hash).not.toContain('browserId=plan_')
    // And the colliding task opens straight away too.
    await user.click(screen.getByRole('button', { name: /Synthetic task/ }))
    expect(await screen.findByRole('heading', { name: 'Synthetic task' })).toBeInTheDocument()
    expect(screen.queryByText('Which record did you mean?')).not.toBeInTheDocument()
    expect(window.location.hash).toContain('browserId=55')
    expect(window.location.hash).toContain('planAnchor=55')
    expect(window.location.hash).not.toContain('browserId=task_')
  })

  it('bare plans browserId with type context resolves straight to the plan, no prefix, no disambiguation', async () => {
    window.history.replaceState(
      null,
      '',
      '/#/graph?browser=plans&browserId=55&types=memory,project,plan,task',
    )
    installFetchStub([
      {
        match: '/api/v1/graph',
        handler: () =>
          jsonResponse({
            nodes: [
              {
                id: 'plan_55',
                type: 'plan',
                label: 'Synthetic plan',
                data: { id: 55, title: 'Synthetic plan', status: 'active', project_id: 3 },
              },
              {
                id: 'task_55',
                type: 'task',
                label: 'Synthetic task',
                data: { id: 55, plan_id: 55, title: 'Synthetic task', state: 'todo' },
              },
              { id: 'memory_1', type: 'memory', label: 'Memory 1', data: { id: 1, importance: 5 } },
              {
                id: 'project_3',
                type: 'project',
                label: 'Synthetic project 3',
                data: { id: 3, name: 'Synthetic project 3', status: 'active' },
              },
            ],
            edges: [
              { id: 'e1', source: 'plan_55', target: 'task_55', type: 'plan_task' },
              { id: 'e2', source: 'memory_1', target: 'project_3', type: 'memory_project' },
            ],
            meta: {
              memory_count: 1,
              total_memory_count: 1,
              offset: 0,
              limit: 100,
              has_more: false,
              entity_count: 0,
              project_count: 1,
              document_count: 0,
              code_artifact_count: 0,
              file_count: 0,
              skill_count: 0,
              plan_count: 1,
              task_count: 1,
              edge_count: 2,
            },
          }),
      },
      {
        match: '/api/v1/tasks/55',
        handler: () =>
          jsonResponse({
            id: 55,
            plan_id: 55,
            title: 'Synthetic task',
            state: 'todo',
            description: 'Synthetic task description.',
            criteria: [],
          }),
      },
      ...shellRoutes(false, false, true),
    ])
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Synthetic plan' })).toBeInTheDocument()
    expect(screen.queryByText('Which record did you mean?')).not.toBeInTheDocument()
    expect(window.location.hash).not.toContain('browserId=plan_')
  })

  it('names a missing memory addressed by browser=memories&browserId', async () => {
    window.history.replaceState(null, '', '/#/graph?browser=memories&browserId=133123')
    installFetchStub([
      {
        match: '/api/v1/memories/133123',
        handler: () => jsonResponse({ error: 'Memory not found' }, 404),
      },
      ...shellRoutes(false, false, true),
    ])
    render(<App />)
    expect(await screen.findByText(/No memory with id 133123/)).toBeInTheDocument()
    expect(screen.queryByText(/Select a record to see its detail/)).not.toBeInTheDocument()
  })

  it('names a missing entity addressed by browser=entities&browserId', async () => {
    window.history.replaceState(null, '', '/#/graph?browser=entities&browserId=133123')
    installFetchStub([
      ...shellRoutes(false, false, true),
      {
        match: '/api/v1/entities/133123',
        handler: () => jsonResponse({ error: 'Entity not found' }, 404),
      },
    ])
    render(<App />)
    expect(await screen.findByText(/No entity with id 133123/)).toBeInTheDocument()
  })
})

describe('panel architecture', () => {
  it('persists panel state across reloads', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '#/graph?browser=memories')
    installFetchStub(shellRoutes(false, false, true))
    const view = render(<App />)
    await screen.findByRole('region', { name: 'Graph canvas' })
    expect(await screen.findByText('Synthetic memory 9')).toBeInTheDocument()
    const stored = () =>
      JSON.parse(window.localStorage.getItem('forgetful-ui.graph-layout') ?? '{}') as {
        leftOpen?: boolean
        streamOpen?: boolean
      }
    await user.click(screen.getByRole('button', { name: 'Toggle activity stream panel' }))
    expect(await screen.findByText('No activity events')).toBeInTheDocument()
    expect(stored().streamOpen).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Toggle Memories panel' }))
    // Closing Memories closes the one left surface with it.
    expect(stored().leftOpen).toBe(false)
    expect(
      screen.queryByRole('complementary', { name: 'Collections dock' }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'In this view' })).toBeInTheDocument()

    view.unmount()
    render(<App />)
    await screen.findByRole('region', { name: 'Graph canvas' })
    expect(stored().leftOpen).toBe(false)
    expect(stored().streamOpen).toBe(true)
    // Closing the panel cleared browser= from the address, so the
    // panel stays closed after reload; the persisted stream is open.
    expect(
      screen.queryByRole('complementary', { name: 'Collections dock' }),
    ).not.toBeInTheDocument()
    expect(await screen.findByText('No activity events')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Toggle Memories panel' }))
    expect(await screen.findByText('Synthetic memory 9')).toBeInTheDocument()
  }, 15000)
})

describe('top line surface', () => {
  it('controls reach the canvas section itself without a card ancestor', async () => {
    window.history.replaceState(null, '', '/#/graph')
    installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    await screen.findByRole('region', { name: 'Graph canvas' })
    const controls = [
      screen.getByLabelText('Node budget'),
      screen.getByRole('checkbox', { name: /Cross-page/ }),
      screen.getByRole('button', { name: 'Toggle in this view panel' }),
      screen.getByRole('button', { name: 'Reset layout' }),
      screen.getByRole('button', { name: /Refresh overview/ }),
      screen.getByRole('button', { name: /Stream state/ }),
    ]
    const canvasSection = screen.getByRole('region', { name: 'Graph canvas' })
    for (const control of controls) {
      let node: HTMLElement | null = control
      let reachedSection = false
      while (node) {
        const tokens = (node.className?.toString().split(/\s+/) ?? []).filter(Boolean)
        const isCard =
          tokens.includes('bg-surface-raised') &&
          tokens.some((token) => token.startsWith('rounded')) &&
          tokens.some((token) => token === 'border' || token.startsWith('border-'))
        expect(isCard).toBe(false)
        if (node === canvasSection) {
          reachedSection = true
          break
        }
        node = node.parentElement
      }
      expect(reachedSection).toBe(true)
    }
  }, 15000)
})

describe('sheet layout below the breakpoint', () => {
  it('only one sheet is open at a time and Escape dismisses the top one', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true })
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#/graph')
    installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    await screen.findByRole('region', { name: 'Graph canvas' })
    await user.click(await screen.findByRole('button', { name: 'Toggle Memories panel' }))
    expect(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).toBeInTheDocument()
    // Selecting a row swaps the left sheet from browser to detail.
    await user.click(screen.getByRole('link', { name: 'Synthetic memory 1' }))
    expect(await screen.findByRole('heading', { name: 'Synthetic memory 1' })).toBeInTheDocument()
    expect(screen.queryByText('Synthetic memory 9')).not.toBeInTheDocument()
    // Escape closes the detail surface and restores the browser sheet.
    await user.keyboard('{Escape}')
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Synthetic memory 1' })).not.toBeInTheDocument(),
    )
    expect(await screen.findByText('Synthetic memory 9')).toBeInTheDocument()
    // Opening the stream sheet keeps the left sheet closed.
    await user.click(screen.getByRole('button', { name: 'Toggle activity stream panel' }))
    expect(await screen.findByText('No activity events')).toBeInTheDocument()
    expect(
      screen.queryByRole('complementary', { name: 'Collections dock' }),
    ).not.toBeInTheDocument()
    // Opening a type sheet closes the stream sheet.
    await user.click(screen.getByRole('button', { name: 'Toggle Memories panel' }))
    expect(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).toBeInTheDocument()
    expect(screen.queryByText('No activity events')).not.toBeInTheDocument()
  }, 15000)
})

describe('layout storage migration', () => {
  it('migrates only the v4 key forward and deletes the legacy keys', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true })
    window.localStorage.setItem(
      'forgetful-ui.graph-layout-v4',
      JSON.stringify({
        leftOpen: false,
        leftWidth: 300,
        rightWidth: 200,
        streamOpen: true,
        streamPct: 40,
        inViewOpen: true,
        inViewPct: 40,
      }),
    )
    window.localStorage.setItem('forgetful-ui.graph-layout-v1', JSON.stringify({ leftOpen: true }))
    window.localStorage.setItem('forgetful-ui.dock-collapsed', '1')
    window.history.replaceState(null, '', '#/graph')
    installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    await screen.findByRole('region', { name: 'Graph canvas' })
    const stored = JSON.parse(window.localStorage.getItem('forgetful-ui.graph-layout') ?? '{}') as {
      version?: number
      leftWidth?: number
      streamOpen?: boolean
    }
    expect(stored.version).toBe(2)
    // Widths clamp to the scaled floor/cap at this viewport
    // (floor 280, cap 40% = 409 at 1024px, so 300 survives).
    expect(stored.leftWidth).toBe(300)
    expect(stored.streamOpen).toBe(true)
    expect(window.localStorage.getItem('forgetful-ui.graph-layout-v4')).toBeNull()
    expect(window.localStorage.getItem('forgetful-ui.graph-layout-v1')).toBeNull()
    expect(window.localStorage.getItem('forgetful-ui.dock-collapsed')).toBeNull()
  }, 15000)
})

describe('in-view status panel', () => {
  it('shows the status breakdown in the panel with no disclosure toggle', async () => {
    window.history.replaceState(null, '', '/#/graph')
    installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    await screen.findByRole('region', { name: 'Graph canvas' })
    const panel = await screen.findByRole('region', { name: 'In this view' })
    // Connection state lives only on the stream badge, not as a panel row.
    expect(within(panel).queryByText('Connection', { exact: true })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Stream state:/ })).toBeInTheDocument()
    // Budget and hidden-type/group state are read off their controls,
    // so the panel no longer repeats them as default/none rows.
    expect(within(panel).queryByText('Node budget')).not.toBeInTheDocument()
    expect(within(panel).queryByText('Hidden node types')).not.toBeInTheDocument()
    expect(within(panel).queryByText('Hidden connection groups')).not.toBeInTheDocument()
    // The one-line workspace status is deleted: totals live on the
    // controls, so the panel carries no status sentence at all here.
    expect(screen.queryByText(/Workspace status:/)).not.toBeInTheDocument()
  }, 15000)
})

describe('capability status in the rail', () => {
  const rail = () => document.querySelector('aside') as HTMLElement

  it('offers retry in the rail when discovery is unknown, and the in-view panel stays silent', async () => {
    const user = userEvent.setup()
    let attempts = 0
    window.history.replaceState(null, '', '/#/graph')
    installFetchStub([
      {
        match: '/.well-known',
        handler: () => {
          attempts += 1
          return attempts === 1
            ? jsonResponse({ error: 'discovery down' }, 500)
            : jsonResponse({
                schema_version: 1,
                capabilities: {
                  planning: true,
                  skills: true,
                  files: true,
                  activity_stream: false,
                  rest_writes: false,
                  sessions: false,
                },
              })
        },
      },
      ...shellRoutes(false, false, true),
    ])
    render(<App />)
    const panel = await screen.findByRole('region', { name: 'In this view' })
    expect(within(panel).queryByText(/Optional features status unknown/)).not.toBeInTheDocument()
    expect(within(panel).queryByText(/Capabilities/)).not.toBeInTheDocument()
    await user.click(await within(rail()).findByRole('button', { name: 'Retry discovery' }))
    await waitFor(() =>
      expect(
        within(rail()).queryByRole('button', { name: 'Retry discovery' }),
      ).not.toBeInTheDocument(),
    )
    expect(within(rail()).getByText('Activity stream')).toBeInTheDocument()
  })

  it('lists explicitly disabled features in the rail without a retry', async () => {
    window.history.replaceState(null, '', '/#/graph')
    installFetchStub([
      {
        match: '/.well-known',
        handler: () =>
          jsonResponse({
            schema_version: 1,
            capabilities: {
              planning: false,
              skills: true,
              files: true,
              activity_stream: false,
              rest_writes: false,
              sessions: false,
            },
          }),
      },
      ...shellRoutes(false, false, true),
    ])
    render(<App />)
    await screen.findByRole('region', { name: 'In this view' })
    expect(await within(rail()).findByText('Capabilities')).toBeInTheDocument()
    const rowText = (label: string) =>
      [...rail().querySelectorAll('li')].find((li) => li.textContent?.includes(label))?.textContent
    await waitFor(() => expect(rowText('Planning')).toContain('Off'))
    expect(rowText('Activity stream')).toContain('Off')
    expect(rowText('Skills')).toContain('On')
    expect(
      within(rail()).queryByRole('button', { name: 'Retry discovery' }),
    ).not.toBeInTheDocument()
  })

  it('lists every gated feature on a healthy instance in the rail', async () => {
    window.history.replaceState(null, '', '/#/graph')
    installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    await screen.findByRole('region', { name: 'In this view' })
    const rowText = (label: string) =>
      [...rail().querySelectorAll('li')].find((li) => li.textContent?.includes(label))?.textContent
    await waitFor(() => expect(rowText('Planning')).toContain('On'))
    expect(rowText('Skills')).toContain('On')
    expect(rowText('Files')).toContain('On')
    expect(rowText('Activity stream')).toContain('On')
    expect(rowText('Write mode')).toBeTruthy()
  })
})

describe('reset does not strand selection', () => {
  it('keeps selection across reset and toggles detail by re-clicking the node', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#/graph')
    installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    await screen.findByRole('region', { name: 'Graph canvas' })
    const nodeButton = await screen.findByRole('button', { name: /Memory 1/ })
    await user.click(nodeButton)
    expect(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reset layout' }))
    // Selection is not layout: the detail surface stays open across reset.
    expect(screen.getByRole('complementary', { name: 'Collections dock' })).toBeInTheDocument()
    await user.click(nodeButton)
    // Toggling off clears browserId; the memories browser that was
    // opened behind the detail by the selection write shows again.
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Synthetic memory 1' })).not.toBeInTheDocument(),
    )
    expect(await screen.findByLabelText('Search memories')).toBeInTheDocument()
    await user.click(nodeButton)
    expect(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).toBeInTheDocument()
  }, 15000)
})

describe('rail pin control', () => {
  it('uses panel placement iconography distinct from the collapse chevrons', async () => {
    window.history.replaceState(null, '', '/#/graph')
    installFetchStub(shellRoutes())
    render(<App />)
    await screen.findByRole('region', { name: 'Graph canvas' })
    const pin = screen.getByRole('button', { name: 'Pin navigation to right edge' })
    const collapse = screen.getByRole('button', { name: 'Collapse navigation' })
    // Pinning reads as side placement (a panel rectangle), collapsing
    // reads as direction of travel (a chevron): the glyphs must differ.
    expect(pin.querySelector('rect')).not.toBeNull()
    expect(collapse.querySelector('rect')).toBeNull()
    expect(pin.getAttribute('title')).toContain('right edge')
  })
})

describe('live updates switch, focus detail affordance and panel chrome', () => {
  it('turns live updates off in the rail and writes live=0, then back on', async () => {
    installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Turn off live updates' }))
    expect(window.location.hash).toContain('live=0')
    expect(screen.getByRole('button', { name: 'Turn on live updates' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    await user.click(screen.getByRole('button', { name: 'Turn on live updates' }))
    // On is the default: the parameter leaves the address.
    expect(window.location.hash).not.toContain('live=')
  })

  it('shows the stream as paused while live updates are off', async () => {
    window.history.replaceState(null, '', '/#/graph?live=0')
    installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    expect(await screen.findByRole('button', { name: /Stream state: Paused/ })).toBeInTheDocument()
  })

  it('moves the focus when another node is picked while focussed', async () => {
    window.history.replaceState(null, '', '/#/graph?node=memory_101')
    installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    const user = userEvent.setup()
    for (let attempt = 0; attempt < 3; attempt++) {
      if (screen.queryByRole('region', { name: 'In this view' }) !== null) break
      await user.click(await screen.findByRole('button', { name: 'Toggle in this view panel' }))
    }
    expect(await screen.findByRole('region', { name: 'In this view' })).toBeInTheDocument()
    const neighbourRow = await screen.findByRole('button', { name: /Synthetic memory 102/ })
    await user.click(neighbourRow)
    await waitFor(() => expect(window.location.hash).toContain('node=memory_102'))
    expect(window.location.hash).toContain('browserId=102')
    expect(window.location.hash).not.toContain('node=memory_101&')
  })

  it('closes the in-view panel with the icon chrome and writes only the non-default inview state', async () => {
    window.history.replaceState(null, '', '/#/graph')
    installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    const user = userEvent.setup()
    const close = await screen.findByRole('button', { name: 'Close In this view panel' })
    expect(close.querySelector('svg')).not.toBeNull()
    await user.click(close)
    // Closed is non-default (in-view defaults open), so it is written.
    expect(window.location.hash).toContain('inview=0')
    await user.click(screen.getByRole('button', { name: 'Toggle in this view panel' }))
    // Open is the default: the parameter leaves the address.
    expect(window.location.hash).not.toContain('inview=')
  })

  it('patches an open task board from task activity without refetching', async () => {
    const eventSource = installEventSourceMock()
    window.history.replaceState(
      null,
      '',
      '/#/graph?node=plan_55&browser=plans&browserId=55&board=55',
    )
    const stub = installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    expect(await screen.findByRole('region', { name: 'Task board' })).toBeInTheDocument()
    const taskRequests = () =>
      stub.requests.filter((request) => request.url.pathname === '/api/v1/tasks').length
    await waitFor(() => expect(taskRequests()).toBeGreaterThan(0))
    const before = taskRequests()
    const source = eventSource.last()
    await act(async () => {
      source?.dispatch('open')
      source?.dispatch(
        'activity',
        JSON.stringify({
          seq: 71,
          entity_type: 'task',
          entity_id: 66,
          action: 'updated',
          snapshot: { id: 66, plan_id: 55, title: 'Board task', state: 'done' },
          created_at: '2026-01-03T00:00:00Z',
        }),
      )
    })
    // The board patches from the payload itself: the card appears
    // with no manual reload and no further /tasks requests.
    const stage = document.querySelector('[data-plan-stage]') as HTMLElement
    expect(await within(stage).findByRole('button', { name: /Board task/ })).toBeInTheDocument()
    expect(taskRequests()).toBe(before)
  })

  it('opens no socket and refetches nothing while live updates are off', async () => {
    const eventSource = installEventSourceMock()
    window.history.replaceState(null, '', '/#/graph?live=0&node=plan_55&browserId=55&board=55')
    const stub = installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    expect(await screen.findByRole('region', { name: 'Task board' })).toBeInTheDocument()
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(eventSource.instances).toHaveLength(0)
    const taskRequests = () =>
      stub.requests.filter((request) => request.url.pathname === '/api/v1/tasks').length
    const before = taskRequests()
    await new Promise((resolve) => setTimeout(resolve, 1700))
    expect(taskRequests()).toBe(before)
  })

  it('reopens a closed focussed detail from the canvas chrome, writing browserId', async () => {
    window.history.replaceState(null, '', '/#/graph?node=memory_101')
    installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Close detail' }))
    const show = await screen.findByRole('button', { name: /Show memory #101 detail/ })
    await user.click(show)
    expect(window.location.hash).toContain('browserId=101')
    expect(await screen.findByRole('heading', { name: 'Synthetic memory 101' })).toBeInTheDocument()
  })
})

describe('stage-2 chrome behaviours', () => {
  it('hides canvas annotations while the task board eclipses the canvas', async () => {
    window.history.replaceState(
      null,
      '',
      '/#/graph?node=plan_55&browser=plans&browserId=55&board=55',
    )
    installFetchStub(shellRoutes(false, false, false))
    render(<App />)
    expect(await screen.findByRole('region', { name: 'Task board' })).toBeInTheDocument()
    // The canvas host carries the annotation-hidden marker while eclipsed,
    // so no node labels or focused-node rings paint over the board.
    await waitFor(
      () => expect(document.querySelector('[data-hide-annotations="true"]')).not.toBeNull(),
      { timeout: 30_000 },
    )
  }, 40000)

  it('advertises no Esc instruction in the board header', async () => {
    window.history.replaceState(
      null,
      '',
      '/#/graph?node=plan_55&browser=plans&browserId=55&board=55',
    )
    installFetchStub(shellRoutes(false, false, false))
    render(<App />)
    expect(await screen.findByRole('region', { name: 'Task board' })).toBeInTheDocument()
    expect(screen.queryByText('Esc to close')).toBeNull()
    expect(document.body.textContent).not.toContain('Esc to close')
  })

  it('Escape closes the most recently opened surface first', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1600, configurable: true })
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#/graph')
    installFetchStub(shellRoutes(false, false, true))
    render(<App />)
    await screen.findByRole('region', { name: 'Graph canvas' })
    // Open the activity stream first.
    await user.click(await screen.findByRole('button', { name: 'Toggle activity stream panel' }))
    expect(await screen.findByText('No activity events')).toBeInTheDocument()
    // Then open the memories browser and select a row: the detail surface
    // is now the most recently opened surface.
    await user.click(screen.getByRole('button', { name: 'Toggle Memories panel' }))
    await user.click(await screen.findByRole('link', { name: 'Synthetic memory 1' }))
    expect(await screen.findByRole('heading', { name: 'Synthetic memory 1' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    // Escape dismisses the detail (most recent), not the stream.
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Synthetic memory 1' })).not.toBeInTheDocument(),
    )
    expect(screen.getByText('No activity events')).toBeInTheDocument()
  }, 15000)
})
