import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import App from '../../src/App'
import { installFetchStub, jsonResponse, pagedResponse, type RouteStub } from '../helpers/fetchStub'
import { project } from '../helpers/synthetic'

const sessionCard = {
  id: 5,
  title: 'Deep work session',
  cwd: '/work/project',
  source_updated_at: '2026-01-02T00:00:00Z',
  agent: 'codex-agent',
  project_ids: [7],
  prompt_preview: 'Fix the thing',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
}

const sessionDetail = {
  id: 5,
  protocol_version: 1,
  source: { namespace: 'local-store', agent_name: 'codex-agent', agent_version: '1.2' },
  info: { sessionId: 'native-5', cwd: '/work/project', title: 'Deep work session' },
  project_ids: [7],
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
}

function recordsFor(sessionId: number) {
  if (sessionId === 6) return []
  return [
    {
      id: 101,
      session_id: 5,
      stream_id: 'stream-1',
      record_id: 'r1',
      kind: 'prompt',
      payload: { prompt: [{ type: 'text', text: 'Do the thing' }] },
      sequence: 0,
      occurred_at: '2026-01-01T00:01:00Z',
      request_id: 'req-1',
      recorded_at: '2026-01-01T00:01:01Z',
    },
    {
      id: 102,
      session_id: 5,
      stream_id: 'stream-1',
      record_id: 'r2',
      kind: 'update',
      payload: {
        sessionId: 'native-5',
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'Working on it' },
        },
      },
      sequence: 1,
      occurred_at: '2026-01-01T00:02:00Z',
      request_id: 'req-1',
      recorded_at: '2026-01-01T00:02:01Z',
    },
    {
      id: 103,
      session_id: 5,
      stream_id: 'stream-1',
      record_id: 'r3',
      kind: 'result',
      payload: { stopReason: 'end_turn' },
      sequence: 2,
      occurred_at: '2026-01-01T00:03:00Z',
      request_id: 'req-1',
      recorded_at: '2026-01-01T00:03:01Z',
    },
  ]
}

function capabilitiesRoute(sessions: boolean | null) {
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
          ...(sessions === null ? {} : { sessions }),
        },
      }),
  }
}

function capabilitiesRouteWithWrites(restWrites: boolean) {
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
          sessions: true,
          rest_writes: restWrites,
        },
      }),
  }
}

function writableCapabilities() {
  return capabilitiesRouteWithWrites(true)
}

function routes(extra: RouteStub[] = [], sessions: boolean | null = true): RouteStub[] {
  return [
    ...extra,
    { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
    {
      match: '/api/v1/auth/info',
      handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
    },
    capabilitiesRoute(sessions),
    {
      match: '/api/v1/projects',
      handler: (request) => pagedResponse([project(7, 'Synthetic project')], request, 'projects'),
    },
    {
      match: '/api/v1/projects/7',
      handler: () => jsonResponse(project(7, 'Synthetic project')),
    },
    {
      match: '/api/v1/sessions',
      handler: (request) => {
        if (request.method === 'POST') return jsonResponse(sessionDetail, 201)
        const offset = Number(request.url.searchParams.get('offset') ?? 0)
        const limit = Number(request.url.searchParams.get('limit') ?? 20)
        if (offset > 0) return jsonResponse({ sessions: [], total: 25, limit, offset })
        return jsonResponse({ sessions: [sessionCard], total: 25, limit, offset: 0 })
      },
    },
    {
      match: '/api/v1/sessions/5',
      handler: () => jsonResponse(sessionDetail),
    },
    {
      match: '/api/v1/sessions/5/records',
      handler: () => jsonResponse({ records: recordsFor(5), next_cursor: null }),
    },
    {
      match: '/api/v1/sessions/6',
      handler: () =>
        jsonResponse({
          ...sessionDetail,
          id: 6,
          info: { sessionId: 'native-6', cwd: '/work/project', title: 'Empty session' },
        }),
    },
    {
      match: '/api/v1/sessions/6/records',
      handler: () => jsonResponse({ records: [], next_cursor: null }),
    },
  ]
}

describe('Sessions viewer', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('shows nothing and issues no session requests when the capability is absent', async () => {
    const fetcher = installFetchStub(routes([], false))
    window.history.replaceState(null, '', '/#/sessions')
    render(<App />)
    expect(await screen.findByRole('navigation', { name: 'Main navigation' })).toBeInTheDocument()
    await waitFor(() =>
      expect(fetcher.requests.some((r) => r.url.pathname === '/.well-known')).toBe(true),
    )
    await new Promise((resolve) => setTimeout(resolve, 25))
    expect(screen.queryByRole('link', { name: 'Sessions' })).not.toBeInTheDocument()
    expect(screen.queryByText('Deep work session')).not.toBeInTheDocument()
    expect(
      fetcher.requests.filter((r) => r.url.pathname.startsWith('/api/v1/sessions')),
    ).toHaveLength(0)
  })

  it('shows nothing and issues no session requests when the capability key is missing', async () => {
    const fetcher = installFetchStub(routes([], null))
    window.history.replaceState(null, '', '/#/graph?browser=sessions&browserId=5')
    render(<App />)
    await waitFor(() =>
      expect(fetcher.requests.some((r) => r.url.pathname === '/.well-known')).toBe(true),
    )
    await new Promise((resolve) => setTimeout(resolve, 25))
    expect(
      fetcher.requests.filter((r) => r.url.pathname.startsWith('/api/v1/sessions')),
    ).toHaveLength(0)
    expect(screen.queryByRole('link', { name: 'Sessions' })).not.toBeInTheDocument()
    expect(screen.queryByText('Do the thing')).not.toBeInTheDocument()
  })

  it('lists sessions with the server total and honest pagination', async () => {
    installFetchStub(routes())
    window.history.replaceState(null, '', '/#/sessions')
    render(<App />)
    expect(await screen.findByText('Deep work session')).toBeInTheDocument()
    expect(screen.getByText('25 total')).toBeInTheDocument()
    expect(screen.getByText(/Page 1 of 2/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Sessions' })).not.toBeInTheDocument()
  })

  it('shows detail records in sequence order with kinds, payload text and a project link', async () => {
    const fetcher = installFetchStub(routes())
    window.history.replaceState(null, '', '/#/graph?browser=sessions&browserId=5')
    render(<App />)
    expect(await screen.findByText('Do the thing')).toBeInTheDocument()
    expect(screen.getByText('Working on it')).toBeInTheDocument()
    expect(screen.getByText('prompt')).toBeInTheDocument()
    expect(screen.getByText('update')).toBeInTheDocument()
    expect(screen.getByText('result')).toBeInTheDocument()
    expect(screen.getByText('#0')).toBeInTheDocument()
    expect(screen.getByText('#2')).toBeInTheDocument()
    const projectLink = screen.getByRole('link', { name: /Synthetic project|Project #7/ })
    expect(projectLink).toHaveAttribute('href', expect.stringContaining('node=project_7'))
    expect(
      fetcher.requests.filter((r) => r.url.pathname === '/api/v1/sessions/5/records'),
    ).toHaveLength(1)
  })

  it('edits the title preserving every other info field and project_ids', async () => {
    const richInfo = {
      sessionId: 'native-5',
      cwd: '/work/project',
      title: 'Deep work session',
      updatedAt: '2026-01-01T00:00:00Z',
      _meta: { origin: 'test-harness' },
    }
    const richDetail = { ...sessionDetail, info: richInfo }
    const fetcher = installFetchStub(
      routes([
        writableCapabilities(),
        {
          match: '/api/v1/sessions/5',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(richDetail)
            if (request.method === 'PUT')
              return jsonResponse({
                ...richDetail,
                info: { ...richInfo, title: 'Renamed session' },
              })
            return jsonResponse({ error: 'unexpected' }, 500)
          },
        },
      ]),
    )
    window.history.replaceState(null, '', '/#/graph?browser=sessions&browserId=5')
    render(<App />)
    expect(await screen.findByText('Do the thing')).toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit session title' }))
    const titleInput = screen.getByLabelText('Session title')
    await user.clear(titleInput)
    await user.type(titleInput, 'Renamed session')
    await user.click(screen.getByRole('button', { name: 'Save title' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    const puts = fetcher.requests.filter(
      (r) => r.method === 'PUT' && r.url.pathname === '/api/v1/sessions/5',
    )
    expect(puts).toHaveLength(1)
    expect(JSON.parse(puts[0]?.body ?? '{}') as unknown).toEqual({
      info: { ...richInfo, title: 'Renamed session' },
      project_ids: [7],
    })
  })

  it('shows a conflict and sends no PUT when updated_at changed before save', async () => {
    let moved = false
    const fetcher = installFetchStub(
      routes([
        writableCapabilities(),
        {
          match: '/api/v1/sessions/5',
          handler: (request) => {
            if (request.method === 'GET')
              return jsonResponse(
                moved ? { ...sessionDetail, updated_at: '2026-01-03T00:00:00Z' } : sessionDetail,
              )
            if (request.method === 'PUT') return jsonResponse(sessionDetail)
            return jsonResponse({ error: 'unexpected' }, 500)
          },
        },
      ]),
    )
    window.history.replaceState(null, '', '/#/graph?browser=sessions&browserId=5')
    render(<App />)
    expect(await screen.findByText('Do the thing')).toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit session title' }))
    const titleInput = screen.getByLabelText('Session title')
    await user.clear(titleInput)
    await user.type(titleInput, 'Renamed session')
    moved = true
    await user.click(screen.getByRole('button', { name: 'Save title' }))
    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(alert).toHaveTextContent('Someone else changed this session since you opened it.')
    expect(titleInput).toHaveValue('Renamed session')
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()
    expect(fetcher.requests.filter((r) => r.method === 'PUT')).toHaveLength(0)
  })

  it('deletes a session by id and agent when its title is null, refreshing to the list', async () => {
    const lastCard = { ...sessionCard, id: 22, title: null, prompt_preview: null }
    const lastDetail = {
      ...sessionDetail,
      id: 22,
      info: { sessionId: 'native-22', cwd: '/work/project' },
    }
    const fetcher = installFetchStub(
      routes([
        writableCapabilities(),
        {
          match: '/api/v1/sessions',
          handler: (request) => {
            const offset = Number(request.url.searchParams.get('offset') ?? 0)
            const limit = Number(request.url.searchParams.get('limit') ?? 20)
            if (offset > 0) return jsonResponse({ sessions: [lastCard], total: 21, limit, offset })
            return jsonResponse({ sessions: [sessionCard], total: 21, limit, offset: 0 })
          },
        },
        {
          match: '/api/v1/sessions/22',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(lastDetail)
            if (request.method === 'DELETE') return new Response(null, { status: 204 })
            return jsonResponse({ error: 'unexpected' }, 500)
          },
        },
        {
          match: '/api/v1/sessions/22/records',
          handler: () => jsonResponse({ records: [], next_cursor: null }),
        },
      ]),
    )
    window.history.replaceState(null, '', '/#/graph?browser=sessions&browserId=22&page=2')
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Session #22' })).toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Delete session' }))
    expect(screen.getByText(/Delete session #22 \(codex-agent\) permanently/)).toBeInTheDocument()
    expect(fetcher.requests.filter((r) => r.method === 'DELETE')).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: 'Delete permanently' }))
    await waitFor(() =>
      expect(
        fetcher.requests.filter(
          (r) => r.method === 'DELETE' && r.url.pathname === '/api/v1/sessions/22',
        ),
      ).toHaveLength(1),
    )
    // Landing back on the list (page 1) honestly: the deleted row was the
    // only item on page 2, so the list shows page 1 again, not an empty page 2.
    expect(await screen.findByText('Deep work session')).toBeInTheDocument()
    expect(window.location.hash).toContain('browser=sessions')
    expect(window.location.hash).not.toContain('page=2')
  })

  it('surfaces a server refusal on delete instead of showing success', async () => {
    const fetcher = installFetchStub(
      routes([
        writableCapabilities(),
        {
          match: '/api/v1/sessions/5',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(sessionDetail)
            if (request.method === 'DELETE') return jsonResponse({ error: 'boom' }, 500)
            return jsonResponse({ error: 'unexpected' }, 500)
          },
        },
      ]),
    )
    window.history.replaceState(null, '', '/#/graph?browser=sessions&browserId=5')
    render(<App />)
    expect(await screen.findByText('Do the thing')).toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Delete session' }))
    await user.click(screen.getByRole('button', { name: 'Delete permanently' }))
    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(alert).toHaveTextContent('boom')
    expect(alert).toHaveTextContent('could not confirm whether this was deleted')
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Deep work session' })).toBeInTheDocument()
    expect(
      fetcher.requests.filter(
        (r) => r.method === 'DELETE' && r.url.pathname === '/api/v1/sessions/5',
      ),
    ).toHaveLength(1)
  })

  it('hides every write control when the write capability is off', async () => {
    const fetcher = installFetchStub(routes([capabilitiesRouteWithWrites(false)]))
    window.history.replaceState(null, '', '/#/graph?browser=sessions&browserId=5')
    render(<App />)
    expect(await screen.findByText('Do the thing')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit session title' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete session' })).not.toBeInTheDocument()
    expect(
      fetcher.requests.filter((r) => ['PUT', 'DELETE', 'POST'].includes(r.method)),
    ).toHaveLength(0)
  })

  it('reads an empty record list as empty, not as an error', async () => {
    installFetchStub(routes())
    window.history.replaceState(null, '', '/#/graph?browser=sessions&browserId=6')
    render(<App />)
    expect(await screen.findByText('Empty session')).toBeInTheDocument()
    expect(screen.getByText(/No records captured/)).toBeInTheDocument()
    expect(
      within(await screen.findByRole('complementary', { name: 'Collections dock' })).queryByRole(
        'alert',
      ),
    ).not.toBeInTheDocument()
  })
})
