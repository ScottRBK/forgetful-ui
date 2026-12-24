import { describe, expect, it, vi } from 'vitest'
import {
  ACCESS_DENIED_EVENT,
  ApiError,
  apiRoot,
  createMemory,
  deploymentPrefix,
  getNodeDetail,
  getSubgraph,
  isDefinitiveWriteRefusal,
  linkMemories,
  listDocuments,
  listEntities,
  listMemories,
  listProjects,
  updateMemory,
  WRITE_DISABLED_EVENT,
  WRITES_DISABLED_MESSAGE,
} from '../../src/api/client'
import type { GraphNodeType } from '../../src/api/types'
import { installFetchStub, jsonResponse } from '../helpers/fetchStub'

describe('API client', () => {
  it('maps listEntities q to the query string when set', async () => {
    const fetcher = installFetchStub([
      {
        match: '/api/v1/entities',
        handler: () => jsonResponse({ entities: [], total: 0, limit: 10, offset: 0 }),
      },
    ])

    await listEntities({ entityType: null, limit: 10, offset: 0, q: 'acme' })
    expect(fetcher.requests[0]?.url.searchParams.get('q')).toBe('acme')
  })

  it('omits listEntities q from the query string when null', async () => {
    const fetcher = installFetchStub([
      {
        match: '/api/v1/entities',
        handler: () => jsonResponse({ entities: [], total: 0, limit: 10, offset: 0 }),
      },
    ])

    await listEntities({ entityType: null, limit: 10, offset: 0, q: null })
    expect(fetcher.requests[0]?.url.searchParams.has('q')).toBe(false)
  })

  it('maps memory list filters to API query parameters', async () => {
    const fetcher = installFetchStub([
      {
        match: '/api/v1/memories',
        handler: () => jsonResponse({ memories: [], total: 0, limit: 20, offset: 0 }),
      },
    ])

    await listMemories({
      limit: 20,
      offset: 0,
      projectId: 3,
      sortBy: 'project_name',
      sortOrder: 'asc',
      importanceMin: 4,
      importanceMax: 9,
      q: 'release',
      updatedFrom: '2026-01-01T00:00:00.000Z',
      updatedTo: '2026-12-31T23:59:59.000Z',
    })

    const request = fetcher.requests[0]
    expect(request?.url.searchParams.get('sort_by')).toBe('project_name')
    expect(request?.url.searchParams.get('importance_max')).toBe('9')
    expect(request?.url.searchParams.get('q')).toBe('release')
    expect(request?.url.searchParams.get('updated_from')).toBe('2026-01-01T00:00:00.000Z')
    expect(request?.url.searchParams.get('updated_to')).toBe('2026-12-31T23:59:59.000Z')
  })

  it('derives the API prefix from the UI deployment path', () => {
    expect(deploymentPrefix('/')).toBe('')
    expect(deploymentPrefix('/ui/')).toBe('')
    expect(deploymentPrefix('/prefix/ui/')).toBe('/prefix')
    expect(deploymentPrefix('/deep/prefix/ui/')).toBe('/deep/prefix')
    expect(deploymentPrefix('/prefix/ui/index.html')).toBe('/prefix')
    expect(apiRoot('/ui/')).toBe('/api/v1')
    expect(apiRoot('/prefix/ui/')).toBe('/prefix/api/v1')
  })

  it('requests a bounded subgraph without optional node types', async () => {
    const fetcher = installFetchStub([
      {
        match: '/api/v1/graph/subgraph',
        handler: () =>
          jsonResponse({
            nodes: [],
            edges: [],
            meta: {
              center_node_id: 'memory_42',
              depth: 2,
              node_types: [],
              max_nodes: 100,
              edge_count: 0,
              truncated: false,
            },
          }),
      },
    ])

    await getSubgraph({ nodeId: 'memory_42', depth: 2, maxNodes: 100 })
    const request = fetcher.requests[0]
    expect(request?.url.searchParams.get('node_id')).toBe('memory_42')
    expect(request?.url.searchParams.get('depth')).toBe('2')
    expect(request?.url.searchParams.get('max_nodes')).toBe('100')
    expect(request?.url.searchParams.has('node_types')).toBe(false)
  })

  it.each<[GraphNodeType, number, string]>([
    ['memory', 1, '/api/v1/memories/1'],
    ['entity', 2, '/api/v1/entities/2'],
    ['project', 3, '/api/v1/projects/3'],
    ['document', 4, '/api/v1/documents/4'],
    ['code_artifact', 5, '/api/v1/code-artifacts/5'],
    ['file', 6, '/api/v1/files/6'],
    ['skill', 7, '/api/v1/skills/7'],
    ['plan', 8, '/api/v1/plans/8'],
    ['task', 9, '/api/v1/tasks/9'],
  ])('maps a %s node to its detail route', async (type, id, path) => {
    const fetcher = installFetchStub([
      {
        match: path,
        handler: () => jsonResponse({ id }),
      },
    ])

    await getNodeDetail(type, id)
    expect(fetcher.requests[0]?.url.pathname).toBe(path)
  })
})

describe('Write failure reporting', () => {
  it('shows each validation failure with its field instead of a bare 400', async () => {
    installFetchStub([
      {
        match: '/api/v1/memories/101',
        handler: () =>
          jsonResponse(
            {
              error: [
                { loc: ['content'], msg: 'String too short', type: 'string_too_short' },
                { loc: ['title'], msg: 'String too long (got 500)', type: 'string_too_long' },
              ],
            },
            400,
          ),
      },
    ])

    const caught = await updateMemory(101, { title: 'x' }).catch((error: unknown) => error)
    expect(caught).toBeInstanceOf(ApiError)
    expect((caught as ApiError).status).toBe(400)
    expect((caught as Error).message).toBe(
      'content: String too short; title: String too long (got 500)',
    )
  })

  it('lowers the write gate instead of blocking the app when writes are disabled', async () => {
    const lowered: Event[] = []
    const blocked: Event[] = []
    const onLowered = (event: Event): void => {
      lowered.push(event)
    }
    const onBlocked = (event: Event): void => {
      blocked.push(event)
    }
    window.addEventListener(WRITE_DISABLED_EVENT, onLowered)
    window.addEventListener(ACCESS_DENIED_EVENT, onBlocked)
    try {
      installFetchStub([
        {
          match: '/api/v1/memories/101',
          handler: () => jsonResponse({ error: WRITES_DISABLED_MESSAGE }, 403),
        },
      ])

      const caught = await updateMemory(101, { title: 'x' }).catch((error: unknown) => error)
      expect(caught).toBeInstanceOf(ApiError)
      expect((caught as Error).message).toBe(WRITES_DISABLED_MESSAGE)
      expect(lowered).toHaveLength(1)
      expect(blocked).toHaveLength(0)
    } finally {
      window.removeEventListener(WRITE_DISABLED_EVENT, onLowered)
      window.removeEventListener(ACCESS_DENIED_EVENT, onBlocked)
    }
  })

  it('keeps global handling for a genuine access denial', async () => {
    const lowered: Event[] = []
    const blocked: Event[] = []
    const onLowered = (event: Event): void => {
      lowered.push(event)
    }
    const onBlocked = (event: Event): void => {
      blocked.push(event)
    }
    window.addEventListener(WRITE_DISABLED_EVENT, onLowered)
    window.addEventListener(ACCESS_DENIED_EVENT, onBlocked)
    try {
      installFetchStub([
        {
          match: '/api/v1/memories/101',
          handler: () => jsonResponse({ error: 'Forbidden' }, 403),
        },
      ])

      const caught = await updateMemory(101, { title: 'x' }).catch((error: unknown) => error)
      expect(caught).toBeInstanceOf(ApiError)
      expect((caught as Error).message).toBe('Forbidden')
      expect(lowered).toHaveLength(0)
      expect(blocked).toHaveLength(1)
    } finally {
      window.removeEventListener(WRITE_DISABLED_EVENT, onLowered)
      window.removeEventListener(ACCESS_DENIED_EVENT, onBlocked)
    }
  })

  it('only treats a 4xx response as a refusal that changed nothing', () => {
    expect(isDefinitiveWriteRefusal(new ApiError('bad request', 400))).toBe(true)
    expect(isDefinitiveWriteRefusal(new ApiError('forbidden', 403))).toBe(true)
    expect(isDefinitiveWriteRefusal(new ApiError('not found', 404))).toBe(true)
    expect(isDefinitiveWriteRefusal(new ApiError('server error', 500))).toBe(false)
    expect(isDefinitiveWriteRefusal(new TypeError('Failed to fetch'))).toBe(false)
    expect(isDefinitiveWriteRefusal(new SyntaxError('Unexpected token'))).toBe(false)
    expect(isDefinitiveWriteRefusal(new Error('boom'))).toBe(false)
  })

  it('pins the create request body to the full create contract', async () => {
    const fetcher = installFetchStub([
      {
        match: '/api/v1/memories',
        handler: () => jsonResponse({ id: 202, title: 'Created memory' }, 201),
      },
    ])

    const result = await createMemory({
      title: 'Created memory',
      content: 'Created content.',
      context: 'Why it matters.',
      keywords: ['alpha'],
      tags: ['fixture'],
      importance: 8,
      project_ids: [7],
      source_repo: 'owner/repo',
      source_files: ['src/a.ts'],
      source_url: 'https://example.com/spec',
      confidence: 0.8,
      encoding_agent: 'test-agent',
      encoding_version: '3',
      agent_id: 'agent-1',
      agent_version: '1.2',
      agent_model: 'test-model',
    })

    expect(result.id).toBe(202)
    expect(fetcher.requests).toHaveLength(1)
    expect(fetcher.requests[0]?.method).toBe('POST')
    expect(fetcher.requests[0]?.url.pathname).toBe('/api/v1/memories')
    const init = vi.mocked(globalThis.fetch).mock.calls[0]?.[1] as RequestInit | undefined
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    expect(body).toEqual({
      title: 'Created memory',
      content: 'Created content.',
      context: 'Why it matters.',
      keywords: ['alpha'],
      tags: ['fixture'],
      importance: 8,
      project_ids: [7],
      source_repo: 'owner/repo',
      source_files: ['src/a.ts'],
      source_url: 'https://example.com/spec',
      confidence: 0.8,
      encoding_agent: 'test-agent',
      encoding_version: '3',
      agent_id: 'agent-1',
      agent_version: '1.2',
      agent_model: 'test-model',
    })
  })

  it('pins the link request body to related_ids', async () => {
    const fetcher = installFetchStub([
      {
        match: '/api/v1/memories/101/links',
        handler: () => jsonResponse({ linked_ids: [12, 34] }),
      },
    ])

    await linkMemories(101, [12, 34])

    expect(fetcher.requests).toHaveLength(1)
    expect(fetcher.requests[0]?.method).toBe('POST')
    expect(fetcher.requests[0]?.url.pathname).toBe('/api/v1/memories/101/links')
    const init = vi.mocked(globalThis.fetch).mock.calls[0]?.[1] as RequestInit | undefined
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    expect(body).toEqual({ related_ids: [12, 34] })
    expect(body).not.toEqual({ target_ids: [12, 34] })
  })
})

describe('Resource list pagination contract', () => {
  it('requests an explicit bounded project page', async () => {
    const fetcher = installFetchStub([
      {
        match: '/api/v1/projects',
        handler: () => jsonResponse({ projects: [], total: 0, limit: 20, offset: 40 }),
      },
    ])

    await listProjects({ status: null, repoName: null, limit: 20, offset: 40 })
    const request = fetcher.requests[0]
    expect(request?.url.searchParams.get('limit')).toBe('20')
    expect(request?.url.searchParams.get('offset')).toBe('40')
  })

  it('rejects a project response without v0.8 pagination metadata', async () => {
    installFetchStub([
      {
        match: '/api/v1/projects',
        handler: () => jsonResponse({ projects: [], total: 0 }),
      },
    ])

    await expect(
      listProjects({ status: null, repoName: null, limit: 20, offset: 0 }),
    ).rejects.toThrow(/v0\.8\.0/)
  })

  it('rejects pagination metadata that does not match the request', async () => {
    installFetchStub([
      {
        match: '/api/v1/projects',
        handler: () => jsonResponse({ projects: [], total: 0, limit: 20, offset: 0 }),
      },
    ])

    await expect(
      listProjects({ status: null, repoName: null, limit: 20, offset: 40 }),
    ).rejects.toThrow(/unexpected resource pagination metadata/)
  })

  it('rejects a documents page without its total', async () => {
    installFetchStub([
      {
        match: '/api/v1/documents',
        handler: () => jsonResponse({ documents: [], limit: 20, offset: 0 }),
      },
    ])

    await expect(
      listDocuments({ projectId: null, documentType: null, limit: 20, offset: 0 }),
    ).rejects.toThrow(/v0\.8\.0/)
  })

  it('rejects a documents page without its documents array', async () => {
    installFetchStub([
      {
        match: '/api/v1/documents',
        handler: () => jsonResponse({ total: 0, limit: 20, offset: 0 }),
      },
    ])

    await expect(
      listDocuments({ projectId: null, documentType: null, limit: 20, offset: 0 }),
    ).rejects.toThrow(/documents array/)
  })

  it('rejects a memories page without its memories array', async () => {
    installFetchStub([
      {
        match: '/api/v1/memories',
        handler: () => jsonResponse({ total: 0, limit: 10, offset: 0 }),
      },
    ])

    await expect(
      listMemories({
        limit: 10,
        offset: 0,
        projectId: null,
        sortBy: 'updated_at',
        sortOrder: 'desc',
        importanceMin: null,
        importanceMax: null,
        q: null,
        updatedFrom: null,
        updatedTo: null,
      }),
    ).rejects.toThrow(/memories array/)
  })

  it('rejects a malformed entity row', async () => {
    installFetchStub([
      {
        match: '/api/v1/entities',
        handler: () =>
          jsonResponse({
            entities: [null],
            total: 1,
            limit: 10,
            offset: 0,
          }),
      },
    ])

    await expect(listEntities({ entityType: null, limit: 10, offset: 0, q: null })).rejects.toThrow(
      /malformed entities row/,
    )
  })

  it('rejects invalid documents pagination metadata', async () => {
    installFetchStub([
      {
        match: '/api/v1/documents',
        handler: () => jsonResponse({ documents: [], total: -1, limit: 20, offset: 0 }),
      },
    ])

    await expect(
      listDocuments({ projectId: null, documentType: null, limit: 20, offset: 0 }),
    ).rejects.toThrow(/invalid resource pagination metadata/)
  })
})
