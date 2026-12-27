import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import App from '../../src/App'
import { clearIdTitleCache } from '../../src/lib/idTitles'
import { installFetchStub, jsonResponse, pagedResponse, type RouteStub } from '../helpers/fetchStub'
import { project } from '../helpers/synthetic'

beforeEach(() => {
  clearIdTitleCache()
})

const crossPlanTask = {
  id: 41,
  plan_id: 7,
  title: 'Cross plan task',
  description: 'A task from another plan.',
  state: 'todo',
  priority: 'P2',
  criteria: [],
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
}

function planRoutes(resolve: RouteStub['handler'] | null): RouteStub[] {
  const routes: RouteStub[] = [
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
      handler: (request) => pagedResponse([project(7, 'Synthetic project')], request, 'projects'),
    },
    {
      match: '/api/v1/plans',
      handler: (request) =>
        pagedResponse(
          [
            { id: 3, goal: 'Selected plan', status: 'active', project_id: null, task_count: 0 },
            { id: 7, goal: 'Other plan', status: 'active', project_id: null, task_count: 1 },
          ],
          request,
          'plans',
        ),
    },
    {
      match: '/api/v1/plans/3',
      handler: () =>
        jsonResponse({
          id: 3,
          goal: 'Selected plan',
          status: 'active',
          project_id: null,
          task_count: 0,
        }),
    },
    {
      match: '/api/v1/tasks',
      handler: () => jsonResponse({ tasks: [], total: 0, limit: 100, offset: 0 }),
    },
    {
      match: '/api/v1/tasks/41',
      handler: () => jsonResponse(crossPlanTask),
    },
  ]
  if (resolve !== null) {
    routes.push({ match: '/api/v1/tasks/resolve', handler: resolve })
  }
  return routes
}

describe('Cross-plan task warning', () => {
  it('shows the resolved task title with its id and a link to its own plan', async () => {
    window.history.replaceState(null, '', '/#/plans/3?task=41')
    installFetchStub(
      planRoutes(() =>
        jsonResponse({
          tasks: [{ id: 41, title: 'Cross plan task' }],
        }),
      ),
    )

    render(<App />)

    expect(
      await screen.findByText(/Cross plan task.*belongs to another plan/, undefined, {
        timeout: 8000,
      }),
    ).toBeInTheDocument()
    expect(screen.getByText(/\(#41\)/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open this task in its plan' })).toBeInTheDocument()
  }, 15000)

  it('degrades to the numeric id when the title lookup fails', async () => {
    window.history.replaceState(null, '', '/#/plans/3?task=41')
    installFetchStub(planRoutes(() => jsonResponse({ error: 'boom' }, 500)))

    render(<App />)

    expect(
      await screen.findByText(/Task #41 belongs to another plan/, undefined, { timeout: 8000 }),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Cross plan task/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open this task in its plan' })).toBeInTheDocument()
  }, 15000)

  it('makes no resolve request for a same-plan task', async () => {
    window.history.replaceState(null, '', '/#/plans/7?task=41')
    const fetcher = installFetchStub([
      ...planRoutes(null).filter((route) => route.match !== '/api/v1/tasks/41'),
      {
        match: '/api/v1/plans/7',
        handler: () =>
          jsonResponse({
            id: 7,
            goal: 'Other plan',
            status: 'active',
            project_id: null,
            task_count: 1,
          }),
      },
      {
        match: '/api/v1/tasks/41',
        handler: () => jsonResponse({ ...crossPlanTask, plan_id: 7 }),
      },
    ])

    render(<App />)

    expect(await screen.findByText('Cross plan task')).toBeInTheDocument()
    expect(fetcher.requests.filter((request) => request.url.pathname.endsWith('/resolve'))).toEqual(
      [],
    )
  })
})
