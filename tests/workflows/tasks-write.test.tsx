import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { resetSessionWriteMode } from '../../src/hooks/useWriteMode'
import { installFetchStub, jsonResponse, pagedResponse, type RouteStub } from '../helpers/fetchStub'
import { project } from '../helpers/synthetic'

const task = {
  id: 41,
  plan_id: 3,
  title: 'Synthetic task',
  description: 'A synthetic task.',
  state: 'todo',
  priority: 'P2',
  assigned_agent: null,
  version: 3,
  criteria: [],
  dependency_ids: [],
  confidence: 0.5,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
}

function capabilitiesRoute(restWrites: boolean | null) {
  return {
    match: '/.well-known',
    handler: () =>
      jsonResponse({
        schema_version: 1,
        capabilities: {
          planning: true,
          skills: true,
          files: true,
          activity_stream: false,
          ...(restWrites === null ? {} : { rest_writes: restWrites }),
        },
      }),
  }
}

function routes(extra: RouteStub[] = [], restWrites: boolean | null = true): RouteStub[] {
  let putDone = false
  return [
    ...extra,
    { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
    {
      match: '/api/v1/auth/info',
      handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
    },
    capabilitiesRoute(restWrites),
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
            plan_count: 1,
            task_count: 0,
            edge_count: 0,
          },
        }),
    },
    {
      match: '/api/v1/graph/subgraph',
      handler: (request) => {
        const nodeId = request.url.searchParams.get('node_id') ?? 'plan_3'
        return jsonResponse({
          nodes: [
            {
              id: nodeId,
              type: nodeId.split('_')[0],
              label: 'Synthetic plan',
              depth: 0,
              data: { id: Number(nodeId.split('_')[1] ?? 3) },
            },
          ],
          edges: [],
          meta: {
            center_node_id: nodeId,
            depth: 1,
            node_types: ['plan', 'task'],
            max_nodes: 100,
            edge_count: 0,
            truncated: false,
          },
        })
      },
    },
    {
      match: '/api/v1/projects',
      handler: (request) => pagedResponse([project(7, 'Synthetic project')], request, 'projects'),
    },
    {
      match: '/api/v1/projects/7',
      handler: () => jsonResponse(project(7, 'Synthetic project')),
    },
    {
      match: '/api/v1/plans',
      handler: (request) =>
        pagedResponse(
          [{ id: 3, goal: 'Selected plan', status: 'active', project_id: 7, task_count: 1 }],
          request,
          'plans',
        ),
    },
    {
      match: '/api/v1/plans/3',
      handler: () =>
        jsonResponse({
          id: 3,
          title: 'Selected plan',
          goal: 'Selected plan',
          status: 'active',
          project_id: 7,
          task_count: 1,
        }),
    },
    {
      match: '/api/v1/tasks',
      handler: (request) => {
        if (request.method === 'POST') return jsonResponse({ ...task, id: 42 }, 201)
        return jsonResponse({ tasks: [task], total: 1, limit: 100, offset: 0 })
      },
    },
    {
      match: '/api/v1/tasks/41',
      handler: (request) => {
        if (request.method === 'GET')
          return jsonResponse(putDone ? { ...task, version: 4, title: 'Retitled' } : task)
        if (request.method === 'PUT') {
          putDone = true
          return jsonResponse({ ...task, version: 4, title: 'Retitled' })
        }
        if (request.method === 'DELETE') return jsonResponse({ success: true, plugin_warnings: [] })
        return jsonResponse({ error: 'unexpected' }, 500)
      },
    },
  ]
}

function bodies(method: string): unknown[] {
  return vi
    .mocked(globalThis.fetch)
    .mock.calls.filter((call) => (call[1] as RequestInit | undefined)?.method === method)
    .map((call) => {
      const body = (call[1] as RequestInit | undefined)?.body
      return typeof body === 'string' ? (JSON.parse(body) as unknown) : undefined
    })
}

async function openTask() {
  window.history.replaceState(null, '', '/#/graph?node=task_41&browser=plans&browserId=3')
  render(<App />)
  expect(await screen.findByRole('heading', { name: 'Synthetic task' })).toBeInTheDocument()
}

describe('Task write mode', () => {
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
    resetSessionWriteMode()
  })

  it('creates a task in the selected plan with no version field', async () => {
    window.history.replaceState(null, '', '/#/graph?node=plan_3&browser=plans&browserId=3')
    installFetchStub(routes())
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Open task board' }))
    // Creation lives in the plans browser now, not the board: close
    // the plan detail to reveal the browser, then create from there.
    await user.click(screen.getByRole('button', { name: 'Back to plans browser' }))
    await user.click(await screen.findByRole('button', { name: 'New task' }))
    await user.type(screen.getByLabelText('Title'), 'Created task')
    await user.type(screen.getByLabelText('Criteria (one per line)'), 'First criterion\nSecond')
    await user.click(screen.getByRole('button', { name: 'Create task' }))
    await waitFor(() => expect(bodies('POST')).toHaveLength(1))
    const body = bodies('POST')[0] as Record<string, unknown>
    expect(body).toMatchObject({
      title: 'Created task',
      plan_id: 3,
      priority: 'P2',
      criteria: [{ description: 'First criterion' }, { description: 'Second' }],
    })
    expect(body).not.toHaveProperty('version')
    expect(body).not.toHaveProperty('state')
  })

  it('edits only changed fields and never sends plan or state', async () => {
    installFetchStub(routes())
    await openTask()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit task' }))
    await user.clear(screen.getByLabelText('Title'))
    await user.type(screen.getByLabelText('Title'), 'Retitled')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(bodies('PUT')).toEqual([{ title: 'Retitled' }])
  })

  it('shows a conflict and sends no update when updated_at changed before save', async () => {
    const moved = {
      ...task,
      updated_at: '2026-01-03T00:00:00Z',
      title: 'Intervening title.',
    }
    let serverMoved = false
    installFetchStub(
      routes([
        {
          match: '/api/v1/tasks/41',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(serverMoved ? moved : task)
            if (request.method === 'PUT') return jsonResponse({ ...task, title: 'Stale retitle' })
            return jsonResponse({ error: 'unexpected' }, 500)
          },
        },
      ]),
    )
    await openTask()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit task' }))
    await user.clear(screen.getByLabelText('Title'))
    await user.type(screen.getByLabelText('Title'), 'Stale retitle')
    serverMoved = true
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    const conflictAlert = await screen.findByRole('alert')
    expect(conflictAlert).toHaveTextContent('Someone else changed this task since you opened it.')
    expect(screen.getByLabelText('Title')).toHaveValue('Stale retitle')
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()
    expect(bodies('PUT')).toEqual([])
  })

  it('claims a task for a named agent with the current version', async () => {
    let claimed = false
    installFetchStub(
      routes([
        {
          match: '/api/v1/tasks/41/claim',
          handler: () => {
            claimed = true
            return jsonResponse({ ...task, version: 4, assigned_agent: 'agent-7', state: 'doing' })
          },
        },
        {
          match: '/api/v1/tasks/41',
          handler: (request) => {
            if (request.method === 'GET') {
              return jsonResponse(
                claimed ? { ...task, version: 4, assigned_agent: 'agent-7', state: 'doing' } : task,
              )
            }
            return jsonResponse({ error: 'unexpected' }, 500)
          },
        },
      ]),
    )
    await openTask()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Agent id'), 'agent-7')
    await user.click(screen.getByRole('button', { name: 'Claim task' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(bodies('POST')).toEqual([{ agent_id: 'agent-7', version: 3 }])
    expect(bodies('POST')).toHaveLength(1)
  })

  it('shows a conflict and does not retry when the claim version is stale', async () => {
    installFetchStub(
      routes([
        {
          match: '/api/v1/tasks/41/claim',
          handler: () =>
            jsonResponse(
              { error: 'Version mismatch: expected 3, got 4. Task was modified by another agent.' },
              409,
            ),
        },
      ]),
    )
    await openTask()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Agent id'), 'agent-7')
    await user.click(screen.getByRole('button', { name: 'Claim task' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Someone else changed this task')
    expect(screen.getByLabelText('Agent id')).toHaveValue('agent-7')
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()
    expect(bodies('POST')).toEqual([{ agent_id: 'agent-7', version: 3 }])
  })

  it('sends the version on transition and conflicts honestly on a stale token', async () => {
    let transitions = 0
    installFetchStub(
      routes([
        {
          match: '/api/v1/tasks/41/transition',
          handler: () => {
            transitions += 1
            if (transitions === 1) {
              return jsonResponse(
                {
                  error: 'Version mismatch: expected 3, got 4. Task was modified by another agent.',
                },
                409,
              )
            }
            return jsonResponse({ ...task, version: 5, state: 'doing' })
          },
        },
      ]),
    )
    await openTask()
    const user = userEvent.setup()
    await user.selectOptions(screen.getByLabelText('Task state'), 'doing')
    await user.click(screen.getByRole('button', { name: 'Save state' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Someone else changed this task')
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()
    expect(bodies('POST')).toEqual([{ state: 'doing', version: 3 }])
  })

  it('renders dependency titles from one batched resolve, with the number secondary and a bare-number fallback', async () => {
    const withDeps = { ...task, dependency_ids: [42, 43] }
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/tasks/resolve',
          handler: (request) =>
            jsonResponse({
              tasks: (request.url.searchParams.get('ids') ?? '')
                .split(',')
                .filter(Boolean)
                .map(Number)
                .filter((id) => id === 42)
                .map((id) => ({ id, title: 'Blocker task' })),
            }),
        },
        {
          match: '/api/v1/tasks/41',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(withDeps)
            return jsonResponse({ error: 'unexpected' }, 500)
          },
        },
      ]),
    )
    await openTask()
    // The title renders in both the read-only Dependencies field and the
    // manage-dependencies list, so it is no longer unique on the page.
    expect((await screen.findAllByText('Blocker task')).length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('#42').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('43', { exact: true }).length).toBeGreaterThanOrEqual(1)
    const resolveRequests = fetcher.requests.filter(
      (r) => r.url.pathname === '/api/v1/tasks/resolve',
    )
    expect(resolveRequests).toHaveLength(1)
    expect(resolveRequests[0]?.url.searchParams.get('ids')).toBe('42,43')
    expect(fetcher.requests.filter((r) => r.url.pathname === '/api/v1/tasks/42')).toHaveLength(0)
  })

  it('adds a dependency with a resolved picker label and refreshes the version for the next transition', async () => {
    let deps: number[] = []
    let versionNow = 3
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/tasks/resolve',
          handler: (request) =>
            jsonResponse({
              tasks: (request.url.searchParams.get('ids') ?? '')
                .split(',')
                .filter(Boolean)
                .map(Number)
                .filter((id) => id === 42)
                .map((id) => ({ id, title: 'Blocker task' })),
            }),
        },
        {
          match: '/api/v1/tasks/41/dependencies',
          handler: () => {
            deps = [42]
            versionNow = 4
            return jsonResponse(
              { id: 1, task_id: 41, depends_on_task_id: 42, created_at: '2026-01-03T00:00:00Z' },
              201,
            )
          },
        },
        {
          match: '/api/v1/tasks/41/transition',
          handler: () => jsonResponse({ ...task, version: 5, state: 'doing' }),
        },
        {
          match: '/api/v1/tasks/41',
          handler: (request) => {
            if (request.method === 'GET')
              return jsonResponse({ ...task, dependency_ids: deps, version: versionNow })
            return jsonResponse({ error: 'unexpected' }, 500)
          },
        },
      ]),
    )
    await openTask()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Dependency task id'), '42')
    expect(await screen.findByText(/Blocker task/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Add dependency' }))
    await waitFor(() =>
      expect(
        fetcher.requests.filter(
          (r) => r.method === 'POST' && r.url.pathname === '/api/v1/tasks/41/dependencies',
        ),
      ).toHaveLength(1),
    )
    const addBodies = fetcher.requests
      .filter((r) => r.url.pathname === '/api/v1/tasks/41/dependencies')
      .map((r) => JSON.parse(r.body ?? '{}') as unknown)
    expect(addBodies).toEqual([{ depends_on_task_id: 42 }])
    // The manage list resolves the title; the read-only field uses the
    // summary-based chips, and this stub's summaries have no task 42, so it
    // falls back to the bare id chip there.
    expect(await screen.findAllByText(/Blocker task/)).toHaveLength(1)
    expect(screen.getAllByText('#42').length).toBeGreaterThanOrEqual(2)
    // The refreshed detail carries the new version, so the next transition
    // sends it instead of the token the add invalidated.
    await user.selectOptions(screen.getByLabelText('Task state'), 'doing')
    await user.click(screen.getByRole('button', { name: 'Save state' }))
    await waitFor(() =>
      expect(
        fetcher.requests.some(
          (r) => r.method === 'POST' && r.url.pathname === '/api/v1/tasks/41/transition',
        ),
      ).toBe(true),
    )
    const transitionBodies = fetcher.requests
      .filter((r) => r.url.pathname === '/api/v1/tasks/41/transition')
      .map((r) => JSON.parse(r.body ?? '{}') as unknown)
    expect(transitionBodies).toEqual([{ state: 'doing', version: 4 }])
  })

  it('removes a dependency and refreshes the version for the next transition', async () => {
    let deps: number[] = [42]
    let versionNow = 3
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/tasks/resolve',
          handler: () => jsonResponse({ tasks: [{ id: 42, title: 'Blocker task' }] }),
        },
        {
          match: '/api/v1/tasks/41/dependencies/42',
          handler: () => {
            deps = []
            versionNow = 4
            return jsonResponse({ success: true, plugin_warnings: [] })
          },
        },
        {
          match: '/api/v1/tasks/41/transition',
          handler: () => jsonResponse({ ...task, version: 5, state: 'doing' }),
        },
        {
          match: '/api/v1/tasks/41',
          handler: (request) => {
            if (request.method === 'GET')
              return jsonResponse({ ...task, dependency_ids: deps, version: versionNow })
            return jsonResponse({ error: 'unexpected' }, 500)
          },
        },
      ]),
    )
    await openTask()
    const user = userEvent.setup()
    expect((await screen.findAllByText(/Blocker task/)).length).toBeGreaterThanOrEqual(1)
    await user.click(screen.getByRole('button', { name: /Remove dependency/ }))
    await waitFor(() =>
      expect(
        fetcher.requests.filter(
          (r) => r.method === 'DELETE' && r.url.pathname === '/api/v1/tasks/41/dependencies/42',
        ),
      ).toHaveLength(1),
    )
    await waitFor(() => expect(screen.queryByText(/Blocker task/)).not.toBeInTheDocument())
    await user.selectOptions(screen.getByLabelText('Task state'), 'doing')
    await user.click(screen.getByRole('button', { name: 'Save state' }))
    await waitFor(() =>
      expect(
        fetcher.requests.some(
          (r) => r.method === 'POST' && r.url.pathname === '/api/v1/tasks/41/transition',
        ),
      ).toBe(true),
    )
    const transitionBodies = fetcher.requests
      .filter((r) => r.url.pathname === '/api/v1/tasks/41/transition')
      .map((r) => JSON.parse(r.body ?? '{}') as unknown)
    expect(transitionBodies).toEqual([{ state: 'doing', version: 4 }])
  })

  it('deletes only after its own permanent-delete confirmation', async () => {
    const fetcher = installFetchStub(routes())
    await openTask()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Delete task' }))
    expect(screen.getByText(/permanently.*cannot be undone/i)).toBeInTheDocument()
    expect(fetcher.requests.filter((r) => r.method === 'DELETE')).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Delete permanently' }))
    await waitFor(() =>
      expect(fetcher.requests.filter((r) => r.method === 'DELETE')).toHaveLength(1),
    )
  })

  it('offers no write controls when writes are not advertised', async () => {
    installFetchStub(routes([], false))
    await openTask()
    expect(screen.queryByRole('button', { name: 'Edit task' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete task' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New task' })).not.toBeInTheDocument()
  })

  it('moves the board card after a transition without remounting', async () => {
    let boardState = 'todo'
    let detailState = 'todo'
    let detailVersion = 3
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/tasks',
          handler: () =>
            jsonResponse({
              tasks: [{ ...task, state: boardState }],
              total: 1,
              limit: 100,
              offset: 0,
            }),
        },
        {
          match: '/api/v1/tasks/41',
          handler: (request) => {
            if (request.method === 'GET') {
              return jsonResponse({ ...task, state: detailState, version: detailVersion })
            }
            return jsonResponse({ error: 'unexpected' }, 500)
          },
        },
        {
          match: '/api/v1/tasks/41/transition',
          handler: () => {
            boardState = 'doing'
            detailState = 'doing'
            detailVersion = 4
            return jsonResponse({ ...task, version: 4, state: 'doing' })
          },
        },
      ]),
    )
    await openTask()
    const user = userEvent.setup()

    await user.selectOptions(screen.getByLabelText('Task state'), 'doing')
    await user.click(screen.getByRole('button', { name: 'Save state' }))

    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    // The board lives on the canvas; open it to see the card move.
    await user.click(screen.getByRole('button', { name: 'Back to plan' }))
    await user.click(await screen.findByRole('button', { name: 'Open task board' }))
    await waitFor(
      () => {
        const doingColumn = document.querySelector('[data-board-column="doing"]')
        expect(doingColumn?.textContent).toContain('Synthetic task')
        const todoColumn = document.querySelector('[data-board-column="todo"]')
        expect(todoColumn?.textContent ?? '').not.toContain('Synthetic task')
      },
      { timeout: 5000 },
    )
    expect(
      fetcher.requests.filter((r) => r.url.pathname === '/api/v1/tasks' && r.method === 'GET')
        .length,
    ).toBeGreaterThanOrEqual(2)
  }, 15000)
})
