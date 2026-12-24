import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { resetSessionWriteMode } from '../../src/hooks/useWriteMode'
import { installFetchStub, jsonResponse, pagedResponse, type RouteStub } from '../helpers/fetchStub'
import { project } from '../helpers/synthetic'

const plan = {
  id: 3,
  title: 'Selected plan',
  goal: 'Ship the thing',
  context: 'Context.',
  status: 'active',
  project_id: 7,
  task_count: 0,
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
      handler: (request) => {
        if (request.method === 'POST') return jsonResponse({ ...plan, id: 9 }, 201)
        return pagedResponse([plan], request, 'plans')
      },
    },
    {
      match: '/api/v1/plans/3',
      handler: (request) => {
        if (request.method === 'GET') return jsonResponse(plan)
        if (request.method === 'PUT') return jsonResponse({ ...plan, title: 'Retitled plan' })
        if (request.method === 'DELETE') return jsonResponse({ success: true, plugin_warnings: [] })
        return jsonResponse({ error: 'unexpected' }, 500)
      },
    },
    {
      match: '/api/v1/tasks',
      handler: () => jsonResponse({ tasks: [], total: 0, limit: 100, offset: 0 }),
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

async function openPlan() {
  window.history.replaceState(null, '', '/#/graph?node=plan_3&browser=plans&browserId=3')
  render(<App />)
  expect(await screen.findByRole('heading', { name: 'Selected plan' })).toBeInTheDocument()
}

describe('Plan write mode', () => {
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

  it('issues no task title resolve requests when planning is disabled', async () => {
    const fetcher = installFetchStub(
      routes([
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
                rest_writes: true,
              },
            }),
        },
        {
          match: '/api/v1/tasks/resolve',
          handler: () => jsonResponse({ tasks: [{ id: 42, title: 'Should not be fetched' }] }),
        },
      ]),
    )
    window.history.replaceState(null, '', '/#/graph?node=task_41&browser=plans&browserId=3')
    render(<App />)
    // The gated task detail surface opens first; closing it restores
    // the plans browser, whose unavailable notice explains the gate.
    // Neither surface resolves task titles while planning is off.
    expect(await screen.findByText('Task detail')).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Close Task detail panel' }))
    expect(await screen.findByText('Planning is unavailable')).toBeInTheDocument()
    expect(fetcher.requests.filter((r) => r.url.pathname === '/api/v1/tasks/resolve')).toHaveLength(
      0,
    )
  })

  it('creates a plan with its required project and no version field', async () => {
    window.history.replaceState(null, '', '/#/plans')
    installFetchStub(routes())
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'New plan' }))
    await user.type(screen.getByLabelText('Title'), 'Created plan')
    await user.type(screen.getByLabelText('Project id'), '7')
    await user.click(screen.getByRole('button', { name: 'Create plan' }))
    await waitFor(() => expect(bodies('POST')).toHaveLength(1))
    const body = bodies('POST')[0] as Record<string, unknown>
    expect(body).toMatchObject({ title: 'Created plan', project_id: 7, status: 'draft' })
    expect(body).not.toHaveProperty('version')
  })

  it('edits only changed fields and never sends project_id on update', async () => {
    installFetchStub(routes())
    await openPlan()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit plan' }))
    await user.clear(screen.getByLabelText('Title'))
    await user.type(screen.getByLabelText('Title'), 'Retitled plan')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(bodies('PUT')).toEqual([{ title: 'Retitled plan' }])
  })

  it('deletes only after a confirmation that names the cascade', async () => {
    const fetcher = installFetchStub(routes())
    await openPlan()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Delete plan' }))
    expect(screen.getByText(/its tasks are deleted too/i)).toBeInTheDocument()
    expect(fetcher.requests.filter((r) => r.method === 'DELETE')).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Delete permanently' }))
    await waitFor(() =>
      expect(fetcher.requests.filter((r) => r.method === 'DELETE')).toHaveLength(1),
    )
  })

  it('offers no write controls when writes are not advertised', async () => {
    installFetchStub(routes([], false))
    await openPlan()
    expect(screen.queryByRole('button', { name: 'Edit plan' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete plan' })).not.toBeInTheDocument()
  })

  it('shows a conflict and sends no update when updated_at changed before save', async () => {
    const moved = { ...plan, updated_at: '2026-01-03T00:00:00Z', title: 'Intervening title.' }
    let serverMoved = false
    installFetchStub(
      routes([
        {
          match: '/api/v1/plans/3',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(serverMoved ? moved : plan)
            if (request.method === 'PUT') return jsonResponse({ ...plan, title: 'Stale retitle' })
            return jsonResponse({ error: 'unexpected' }, 500)
          },
        },
      ]),
    )
    await openPlan()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit plan' }))
    await user.clear(screen.getByLabelText('Title'))
    await user.type(screen.getByLabelText('Title'), 'Stale retitle')
    serverMoved = true
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    const conflictAlert = await screen.findByRole('alert')
    expect(conflictAlert).toHaveTextContent('Someone else changed this plan since you opened it.')
    expect(screen.getByLabelText('Title')).toHaveValue('Stale retitle')
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()
    expect(bodies('PUT')).toEqual([])
  })
})
