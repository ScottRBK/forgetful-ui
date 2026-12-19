import { render, screen, waitFor } from '@testing-library/react'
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
    window.history.replaceState(null, '', '/#/sessions/5')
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
    expect(screen.getByRole('link', { name: 'Sessions' })).toBeInTheDocument()
  })

  it('shows detail records in sequence order with kinds, payload text and a project link', async () => {
    const fetcher = installFetchStub(routes())
    window.history.replaceState(null, '', '/#/sessions/5')
    render(<App />)
    expect(await screen.findByText('Do the thing')).toBeInTheDocument()
    expect(screen.getByText('Working on it')).toBeInTheDocument()
    expect(screen.getByText('prompt')).toBeInTheDocument()
    expect(screen.getByText('update')).toBeInTheDocument()
    expect(screen.getByText('result')).toBeInTheDocument()
    expect(screen.getByText('#0')).toBeInTheDocument()
    expect(screen.getByText('#2')).toBeInTheDocument()
    const projectLink = screen.getByRole('link', { name: /Synthetic project|Project #7/ })
    expect(projectLink).toHaveAttribute('href', expect.stringContaining('/projects/7'))
    expect(
      fetcher.requests.filter((r) => r.url.pathname === '/api/v1/sessions/5/records'),
    ).toHaveLength(1)
  })

  it('reads an empty record list as empty, not as an error', async () => {
    installFetchStub(routes())
    window.history.replaceState(null, '', '/#/sessions/6')
    render(<App />)
    expect(await screen.findByText('Empty session')).toBeInTheDocument()
    expect(screen.getByText(/No records captured/)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
