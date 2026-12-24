import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import App from '../../src/App'
import { installFetchStub, jsonResponse, type RouteStub } from '../helpers/fetchStub'
import { memory, project } from '../helpers/synthetic'

function baseRoutes(extra: RouteStub[] = []): RouteStub[] {
  return [
    ...extra,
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
      handler: () =>
        jsonResponse({
          projects: [project(7, 'Synthetic project')],
          total: 1,
          limit: 100,
          offset: 0,
        }),
    },
    {
      match: /^\/api\/v1\/memories\/\d+$/,
      handler: (request) => jsonResponse(memory(Number(request.url.pathname.split('/').at(-1)))),
    },
  ]
}

const compactMeta = (over: Record<string, unknown> = {}) => ({
  memory_count: 1,
  total_memory_count: 3,
  offset: 0,
  limit: 2,
  has_more: true,
  entity_count: 0,
  project_count: 1,
  document_count: 0,
  code_artifact_count: 0,
  file_count: 0,
  skill_count: 0,
  plan_count: 0,
  task_count: 0,
  edge_count: 1,
  projection: 'compact',
  sampled: true,
  truncated: true,
  max_nodes: 2,
  nodes_total: 4,
  edges_total: 2,
  totals: { memory: 3, project: 1 },
  collection_limits: {
    mode: 'bounded',
    limit_per_type: 2000,
    truncated: false,
    truncated_types: [],
    totals: { memory: 3, project: 1 },
  },
  ...over,
})

describe('compact graph projection', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('loads the overview in one compact request and reports the sample honestly', async () => {
    window.history.replaceState(null, '', '/#/graph')
    const fetcher = installFetchStub(
      baseRoutes([
        {
          match: '/api/v1/graph',
          handler: (request) => {
            const maxNodes = Number(request.url.searchParams.get('max_nodes') ?? 2)
            const all = [
              memory(101, { title: 'Compact memory one' }),
              memory(102, { title: 'Compact memory two' }),
              memory(103, { title: 'Compact memory three' }),
            ]
            const kept = all.slice(0, Math.min(maxNodes, 2))
            if (maxNodes <= 2) {
              return jsonResponse({
                nodes: [
                  {
                    id: 'memory_101',
                    type: 'memory',
                    label: 'Compact memory one',
                    data: { importance: 5 },
                  },
                  { id: 'project_7', type: 'project', label: 'Synthetic project', data: {} },
                ],
                edges: [
                  { id: 'e1', source: 'memory_101', target: 'project_7', type: 'memory_project' },
                ],
                meta: compactMeta(),
              })
            }
            return jsonResponse({
              nodes: [
                ...all.map((m) => ({
                  id: `memory_${m.id}`,
                  type: 'memory',
                  label: m.title,
                  data: { importance: 5 },
                })),
                { id: 'project_7', type: 'project', label: 'Synthetic project', data: {} },
              ],
              edges: [
                { id: 'e1', source: 'memory_101', target: 'project_7', type: 'memory_project' },
              ],
              meta: compactMeta({
                sampled: false,
                truncated: false,
                has_more: false,
                max_nodes: maxNodes,
              }),
            })
          },
        },
      ]),
    )
    render(<App />)
    expect(await screen.findByText(/not complete — sampled view/)).toBeInTheDocument()
    expect(screen.getByText(/showing 2 of 4 nodes/)).toBeInTheDocument()
    expect(screen.queryByText(/· complete ·/)).not.toBeInTheDocument()
    const graphRequests = fetcher.requests.filter((r) => r.url.pathname === '/api/v1/graph')
    expect(graphRequests).toHaveLength(1)
    expect(graphRequests[0]?.url.searchParams.get('projection')).toBe('compact')

    await userEvent.setup().click(screen.getByRole('button', { name: 'Load more memories' }))
    await waitFor(() =>
      expect(fetcher.requests.filter((r) => r.url.pathname === '/api/v1/graph')).toHaveLength(2),
    )
    expect(await screen.findByText(/Compact memory three/)).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.queryByText(/not complete — sampled view/)).not.toBeInTheDocument(),
    )
  })

  it('falls back to the paginated walk when the server ignores the projection', async () => {
    window.history.replaceState(null, '', '/#/graph')
    const fetcher = installFetchStub(
      baseRoutes([
        {
          match: '/api/v1/graph',
          handler: (request) => {
            const offset = Number(request.url.searchParams.get('offset') ?? 0)
            return jsonResponse({
              nodes: [
                {
                  id: 'memory_101',
                  type: 'memory',
                  label: 'Paginated memory',
                  data: { id: 101, importance: 5 },
                },
              ],
              edges: [],
              meta: {
                memory_count: 1,
                total_memory_count: 1,
                offset,
                limit: Number(request.url.searchParams.get('limit') ?? 100),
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
            })
          },
        },
      ]),
    )
    render(<App />)
    expect(await screen.findByText(/Paginated memory/)).toBeInTheDocument()
    const graphRequests = fetcher.requests.filter((r) => r.url.pathname === '/api/v1/graph')
    // One compact probe, then the paginated first page.
    expect(graphRequests.length).toBeGreaterThanOrEqual(2)
    expect(graphRequests[0]?.url.searchParams.get('projection')).toBe('compact')
    expect(graphRequests[1]?.url.searchParams.get('projection')).toBeNull()
  })

  it('falls back to the paginated walk when the projection request is refused', async () => {
    window.history.replaceState(null, '', '/#/graph')
    const fetcher = installFetchStub(
      baseRoutes([
        {
          match: '/api/v1/graph',
          handler: (request) => {
            if (request.url.searchParams.get('projection') === 'compact') {
              return jsonResponse({ error: 'Invalid projection: compact' }, 400)
            }
            const offset = Number(request.url.searchParams.get('offset') ?? 0)
            return jsonResponse({
              nodes: [
                {
                  id: 'memory_101',
                  type: 'memory',
                  label: 'Fallback memory',
                  data: { id: 101, importance: 5 },
                },
              ],
              edges: [],
              meta: {
                memory_count: 1,
                total_memory_count: 1,
                offset,
                limit: Number(request.url.searchParams.get('limit') ?? 100),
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
            })
          },
        },
      ]),
    )
    render(<App />)
    expect(await screen.findByText(/Fallback memory/)).toBeInTheDocument()
    expect(fetcher.requests.filter((r) => r.url.pathname === '/api/v1/graph')).toHaveLength(2)
  })
})
