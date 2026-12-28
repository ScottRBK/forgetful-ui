import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import App from '../../src/App'
import { searchMemoriesSemantic } from '../../src/api/client'
import { installFetchStub, jsonResponse, pagedResponse, type RouteStub } from '../helpers/fetchStub'
import { memory, project } from '../helpers/synthetic'

const connectionRoutes: RouteStub[] = [
  { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
  {
    match: '/api/v1/auth/info',
    handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
  },
  {
    match: '/api/v1/projects',
    handler: (request) => pagedResponse([project(7, 'Synthetic project')], request, 'projects'),
  },
]

function searchRequests(fetcher: ReturnType<typeof installFetchStub>) {
  return fetcher.requests.filter((request) => request.url.pathname === '/api/v1/memories/search')
}

function listRequests(fetcher: ReturnType<typeof installFetchStub>) {
  return fetcher.requests.filter((request) => request.url.pathname === '/api/v1/memories')
}

describe('Semantic memory search client', () => {
  it('posts the query with k set to 10, with no query_context field', async () => {
    const fetcher = installFetchStub([
      {
        match: '/api/v1/memories/search',
        handler: () =>
          jsonResponse({
            primary_memories: [],
            linked_memories: [],
            scores: [],
            total_count: 0,
            token_count: 0,
            truncated: false,
          }),
      },
    ])

    await searchMemoriesSemantic('synthetic meaning query')

    const request = fetcher.requests[0]
    expect(request?.method).toBe('POST')
    expect(request?.url.pathname).toBe('/api/v1/memories/search')
    const body = JSON.parse(request?.body ?? '{}') as Record<string, unknown>
    expect(body).toEqual({ query: 'synthetic meaning query', k: 10 })
    expect(body).not.toHaveProperty('query_context')
    expect(Object.keys(body)).toEqual(['query', 'k'])
  })

  it('carries the obsolete mode in the body only when one is chosen', async () => {
    const fetcher = installFetchStub([
      {
        match: '/api/v1/memories/search',
        handler: () =>
          jsonResponse({
            primary_memories: [],
            linked_memories: [],
            scores: [],
            total_count: 0,
            token_count: 0,
            truncated: false,
          }),
      },
    ])
    await searchMemoriesSemantic('synthetic meaning query', undefined, 'only')
    await searchMemoriesSemantic('synthetic meaning query', undefined, 'all')
    const bodies = searchRequests(fetcher).map(
      (request) => JSON.parse(request.body ?? '{}') as Record<string, unknown>,
    )
    // The UI mode `only` maps to the server-supported wire value
    // `obsolete`; `all` passes through unchanged.
    expect(bodies[0]).toEqual({ query: 'synthetic meaning query', k: 10, obsolete: 'obsolete' })
    expect(bodies[1]).toEqual({ query: 'synthetic meaning query', k: 10, obsolete: 'all' })
  })
})

describe('Semantic memory search screen', () => {
  it('orders results by the scores array, not by returned order or importance', async () => {
    window.history.replaceState(null, '', '/#/memories?q=meaning&mode=semantic')
    const fetcher = installFetchStub([
      ...connectionRoutes,
      {
        match: '/api/v1/memories/search',
        handler: () =>
          jsonResponse({
            // Returned in importance order (9, 8, 7), the reverse of relevance.
            primary_memories: [
              memory(201, { title: 'Synthetic alpha memory', importance: 9, similarity: null }),
              memory(202, { title: 'Synthetic beta memory', importance: 8, similarity: null }),
              memory(203, { title: 'Synthetic gamma memory', importance: 7, similarity: null }),
            ],
            linked_memories: [
              {
                memory: memory(204, {
                  title: 'Synthetic linked memory',
                  importance: 3,
                  similarity: null,
                }),
                link_source_id: 201,
              },
              {
                memory: memory(202, {
                  title: 'Synthetic beta memory',
                  importance: 8,
                  similarity: null,
                }),
                link_source_id: 201,
              },
            ],
            scores: [
              { memory_id: 201, similarity: 0.95, rerank_score: 0.7 },
              { memory_id: 202, similarity: 0.8, rerank_score: 0.9 },
              { memory_id: 203, similarity: 0.6, rerank_score: 0.6 },
            ],
            total_count: 4,
            token_count: 42,
            truncated: false,
          }),
      },
    ])

    const { container } = render(<App />)
    expect(await screen.findByRole('link', { name: 'Synthetic beta memory' })).toBeInTheDocument()

    const orderedTitles = [...container.querySelectorAll('tbody [data-memory-id]')].map(
      (row) => row.textContent,
    )
    expect(orderedTitles).toEqual([
      'Synthetic beta memory',
      'Synthetic alpha memory',
      'Synthetic gamma memory',
    ])
    expect(screen.getByRole('heading', { name: 'Linked memories' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Synthetic linked memory' })).toBeInTheDocument()
    // The linked copy of a primary result is dropped, not rendered twice.
    expect(screen.getAllByRole('link', { name: 'Synthetic beta memory' })).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'Synthetic linked memory' })).toHaveAttribute(
      'href',
      expect.stringContaining('node=memory_204'),
    )
    expect(screen.getByText(/Semantic results ordered by relevance score/)).toBeInTheDocument()
    // Fewer than the requested 10 results came back, so no limit notice.
    expect(screen.queryByText(/more may exist/)).not.toBeInTheDocument()

    // The screen is driven from the search route and its mode for this load.
    expect(screen.getByLabelText('Search memories')).toHaveValue('meaning')
    expect(screen.getByLabelText('Search mode')).toHaveValue('semantic')
    const payload = JSON.parse(searchRequests(fetcher).at(-1)?.body ?? '{}') as Record<
      string,
      unknown
    >
    expect(payload).toEqual({ query: 'meaning', k: 10 })
    expect(payload).not.toHaveProperty('query_context')

    // Ordering uses the summaries and scores the search returned; no full
    // memory record is fetched to repair or re-rank the result set.
    expect(
      fetcher.requests.filter((request) => /^\/api\/v1\/memories\/\d+$/.test(request.url.pathname)),
    ).toEqual([])
  })

  it('orders by similarity when rerank_score is null', async () => {
    window.history.replaceState(null, '', '/#/memories?q=meaning&mode=semantic')
    installFetchStub([
      ...connectionRoutes,
      {
        match: '/api/v1/memories/search',
        handler: () =>
          jsonResponse({
            // Returned in importance order (9, 8, 7), the reverse of similarity.
            // A response that skipped reranking carries a null rerank_score
            // for every result, so similarity must decide the order.
            primary_memories: [
              memory(201, { title: 'Synthetic alpha memory', importance: 9, similarity: null }),
              memory(202, { title: 'Synthetic beta memory', importance: 8, similarity: null }),
              memory(203, { title: 'Synthetic gamma memory', importance: 7, similarity: null }),
            ],
            linked_memories: [],
            scores: [
              { memory_id: 201, similarity: 0.6, rerank_score: null },
              { memory_id: 202, similarity: 0.95, rerank_score: null },
              { memory_id: 203, similarity: 0.8, rerank_score: null },
            ],
            total_count: 3,
            token_count: 42,
            truncated: false,
          }),
      },
    ])

    const { container } = render(<App />)
    expect(await screen.findByRole('link', { name: 'Synthetic beta memory' })).toBeInTheDocument()

    const orderedTitles = [...container.querySelectorAll('tbody [data-memory-id]')].map(
      (row) => row.textContent,
    )
    expect(orderedTitles).toEqual([
      'Synthetic beta memory',
      'Synthetic gamma memory',
      'Synthetic alpha memory',
    ])
  })

  it('says the requested limit was reached when semantic search returns 10 results', async () => {
    window.history.replaceState(null, '', '/#/memories?q=meaning&mode=semantic')
    installFetchStub([
      ...connectionRoutes,
      {
        match: '/api/v1/memories/search',
        handler: () =>
          jsonResponse({
            primary_memories: Array.from({ length: 10 }, (_, index) =>
              memory(601 + index, {
                title: `Synthetic limited result ${index + 1}`,
                importance: 10 - index,
                similarity: null,
              }),
            ),
            linked_memories: [],
            scores: Array.from({ length: 10 }, (_, index) => ({
              memory_id: 601 + index,
              similarity: 0.9 - index * 0.01,
              rerank_score: 0.9 - index * 0.01,
            })),
            total_count: 10,
            token_count: 90,
            truncated: false,
          }),
      },
    ])

    render(<App />)
    expect(
      await screen.findByRole('link', { name: 'Synthetic limited result 1' }),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        /Showing 10 results, the maximum requested for one search; more may exist beyond this limit\./,
      ),
    ).toBeInTheDocument()
  })

  it('falls back to substring search when the server refuses semantic search', async () => {
    window.history.replaceState(
      null,
      '',
      '/#/graph?node=memory_301&browser=memories&q=teal+notes&mode=semantic',
    )
    const lengthBefore = window.history.length
    const fetcher = installFetchStub([
      ...connectionRoutes,
      {
        match: '/api/v1/memories/search',
        handler: () =>
          jsonResponse(
            {
              error: [{ loc: ['body', 'query_context'], msg: 'Field required', type: 'missing' }],
            },
            400,
          ),
      },
      {
        match: '/api/v1/memories/301',
        handler: () => jsonResponse(memory(301, { title: 'Synthetic substring fallback result' })),
      },
      {
        match: '/api/v1/memories',
        handler: () =>
          jsonResponse({
            memories: [memory(301, { title: 'Synthetic substring fallback result' })],
            total: 1,
            limit: 20,
            offset: 0,
          }),
      },
    ])

    render(<App />)
    // The deep-linked memory opens in the detail surface; closing it
    // restores the memories browser, where the refused semantic
    // search falls back to substring (mode dropped from the address).
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Back to Memories' }))
    expect(
      await screen.findByRole('link', { name: 'Synthetic substring fallback result' }),
    ).toBeInTheDocument()

    // Mode and result set agree: the route no longer claims semantic search,
    // the open memory stays open, and the entry was replaced, not pushed, so
    // Back cannot return to the refused semantic URL.
    await waitFor(() => {
      expect(window.location.hash).toBe('#/graph?node=memory_301&q=teal+notes&browser=memories')
    })
    expect(window.history.length).toBe(lengthBefore)
    expect(screen.getByLabelText('Search mode')).toHaveValue('substring')
    expect(screen.getByText(/Semantic search is unavailable/)).toBeInTheDocument()
    expect(screen.queryByText('Could not load memories')).not.toBeInTheDocument()

    const searchIndex = fetcher.requests.findIndex(
      (request) => request.url.pathname === '/api/v1/memories/search',
    )
    const fallbackIndex = fetcher.requests.findIndex(
      (request) =>
        request.url.pathname === '/api/v1/memories' &&
        request.url.searchParams.get('q') === 'teal notes',
    )
    expect(searchIndex).toBeGreaterThanOrEqual(0)
    expect(fallbackIndex).toBeGreaterThan(searchIndex)
    expect(listRequests(fetcher).at(-1)?.url.searchParams.get('q')).toBe('teal notes')
  })

  it('keeps substring search as the default mode with no semantic request', async () => {
    window.history.replaceState(null, '', '/#/memories?q=hello')
    const fetcher = installFetchStub([
      ...connectionRoutes,
      {
        match: '/api/v1/memories',
        handler: () =>
          jsonResponse({
            memories: [memory(401, { title: 'Synthetic substring result' })],
            total: 1,
            limit: 20,
            offset: 0,
          }),
      },
    ])

    render(<App />)
    expect(
      await screen.findByRole('link', { name: 'Synthetic substring result' }),
    ).toBeInTheDocument()
    expect(screen.getByLabelText('Search mode')).toHaveValue('substring')
    expect(searchRequests(fetcher)).toEqual([])
    expect(listRequests(fetcher).at(-1)?.url.searchParams.get('q')).toBe('hello')
    expect(listRequests(fetcher).at(-1)?.method).toBe('GET')
  })

  it('restores mode and query from the hash on a fresh mount', async () => {
    window.history.replaceState(null, '', '/#/memories')
    const fetcher = installFetchStub([
      ...connectionRoutes,
      {
        match: '/api/v1/memories',
        handler: () =>
          jsonResponse({
            memories: [memory(500, { title: 'Synthetic initial listing' })],
            total: 1,
            limit: 20,
            offset: 0,
          }),
      },
      {
        match: '/api/v1/memories/search',
        handler: () =>
          jsonResponse({
            primary_memories: [memory(501, { title: 'Synthetic semantic hit', similarity: null })],
            linked_memories: [],
            scores: [{ memory_id: 501, similarity: 0.88, rerank_score: 0.91 }],
            total_count: 1,
            token_count: 7,
            truncated: false,
          }),
      },
    ])

    const first = render(<App />)
    expect(
      await screen.findByRole('link', { name: 'Synthetic initial listing' }),
    ).toBeInTheDocument()

    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Search memories'), 'meaningful things')
    await user.selectOptions(screen.getByLabelText('Search mode'), 'semantic')
    await user.click(screen.getByRole('button', { name: 'Apply search' }))

    expect(await screen.findByRole('link', { name: 'Synthetic semantic hit' })).toBeInTheDocument()
    await waitFor(() => {
      expect(window.location.hash).toBe(
        '#/graph?q=meaningful+things&mode=semantic&browser=memories',
      )
    })
    const searchesBeforeReload = searchRequests(fetcher).length
    expect(searchesBeforeReload).toBeGreaterThanOrEqual(1)

    // A fresh mount over the same hash is a reload: the route, not component
    // state, must restore both the query and the mode and re-run the search.
    first.unmount()
    render(<App />)
    expect(await screen.findByRole('link', { name: 'Synthetic semantic hit' })).toBeInTheDocument()
    expect(screen.getByLabelText('Search memories')).toHaveValue('meaningful things')
    expect(screen.getByLabelText('Search mode')).toHaveValue('semantic')
    await waitFor(() => {
      expect(searchRequests(fetcher).length).toBeGreaterThan(searchesBeforeReload)
    })
    const payload = JSON.parse(searchRequests(fetcher).at(-1)?.body ?? '{}') as Record<
      string,
      unknown
    >
    expect(payload).toEqual({ query: 'meaningful things', k: 10 })
  })

  it('does not fall back when a 400 names a different field', async () => {
    window.history.replaceState(null, '', '/#/graph?browser=memories&q=teal+notes&mode=semantic')
    const fetcher = installFetchStub([
      ...connectionRoutes,
      {
        match: '/api/v1/memories/search',
        handler: () =>
          jsonResponse(
            {
              error: [
                { loc: ['body', 'query'], msg: 'String too short', type: 'string_too_short' },
              ],
            },
            400,
          ),
      },
      {
        match: '/api/v1/memories',
        handler: () => jsonResponse({ memories: [], total: 0, limit: 20, offset: 0 }),
      },
    ])

    render(<App />)
    expect(await screen.findByText('Could not load memories')).toBeInTheDocument()
    expect(window.location.hash).toBe('#/graph?browser=memories&q=teal+notes&mode=semantic')
    expect(listRequests(fetcher)).toEqual([])
  })

  it('treats a semantic route carrying a project filter as substring', async () => {
    window.history.replaceState(null, '', '/#/memories?project=7&q=meaning&mode=semantic')
    const fetcher = installFetchStub([
      ...connectionRoutes,
      {
        match: '/api/v1/memories',
        handler: () =>
          jsonResponse({
            memories: [memory(401, { title: 'Synthetic substring result' })],
            total: 1,
            limit: 20,
            offset: 0,
          }),
      },
      {
        match: '/api/v1/memories/search',
        handler: () => jsonResponse({ error: 'must not be called' }, 500),
      },
    ])

    render(<App />)
    expect(
      await screen.findByRole('link', { name: 'Synthetic substring result' }),
    ).toBeInTheDocument()
    expect(screen.getByLabelText('Search mode')).toHaveValue('substring')
    expect(searchRequests(fetcher)).toEqual([])
    const list = listRequests(fetcher).find(
      (request) => request.url.searchParams.get('q') === 'meaning',
    )
    expect(list?.url.searchParams.get('project_id')).toBe('7')
  })

  function semanticScreenRoutes(): RouteStub[] {
    return [
      ...connectionRoutes,
      {
        match: '/api/v1/memories/search',
        handler: () =>
          jsonResponse({
            primary_memories: [memory(501, { title: 'Synthetic semantic hit', similarity: null })],
            linked_memories: [],
            scores: [{ memory_id: 501, similarity: 0.88, rerank_score: 0.91 }],
            total_count: 1,
            token_count: 7,
            truncated: false,
          }),
      },
      {
        match: '/api/v1/memories',
        handler: () =>
          jsonResponse({
            memories: [memory(502, { title: 'Synthetic substring hit' })],
            total: 1,
            limit: 20,
            offset: 0,
          }),
      },
    ]
  }

  async function renderSemantic(): Promise<ReturnType<typeof installFetchStub>> {
    window.history.replaceState(null, '', '/#/memories?q=meaning&mode=semantic')
    const fetcher = installFetchStub(semanticScreenRoutes())
    render(<App />)
    expect(await screen.findByRole('link', { name: 'Synthetic semantic hit' })).toBeInTheDocument()
    return fetcher
  }

  it('leaves semantic mode when the project filter changes', async () => {
    const fetcher = await renderSemantic()
    const user = userEvent.setup()
    await user.selectOptions(
      within(await screen.findByRole('complementary', { name: 'Collections dock' })).getByLabelText(
        'Project filter',
      ),
      '7',
    )
    expect(await screen.findByRole('link', { name: 'Synthetic substring hit' })).toBeInTheDocument()
    await waitFor(() => {
      expect(window.location.hash).toContain('project=7')
      expect(window.location.hash).not.toContain('mode=semantic')
    })
    expect(screen.getByLabelText('Search mode')).toHaveValue('substring')
    expect(searchRequests(fetcher)).toHaveLength(1)
  })

  it('leaves semantic mode when minimum importance changes', async () => {
    await renderSemantic()
    const user = userEvent.setup()
    await user.selectOptions(screen.getByLabelText('Minimum importance'), '5')
    expect(await screen.findByRole('link', { name: 'Synthetic substring hit' })).toBeInTheDocument()
    await waitFor(() => {
      expect(window.location.hash).toContain('importance=5')
      expect(window.location.hash).not.toContain('mode=semantic')
    })
    expect(screen.getByLabelText('Search mode')).toHaveValue('substring')
  })

  it('leaves semantic mode when maximum importance changes', async () => {
    await renderSemantic()
    const user = userEvent.setup()
    await user.selectOptions(screen.getByLabelText('Maximum importance'), '3')
    expect(await screen.findByRole('link', { name: 'Synthetic substring hit' })).toBeInTheDocument()
    await waitFor(() => {
      expect(window.location.hash).toContain('max=3')
      expect(window.location.hash).not.toContain('mode=semantic')
    })
    expect(screen.getByLabelText('Search mode')).toHaveValue('substring')
  })

  it('leaves semantic mode when the updated range is applied', async () => {
    await renderSemantic()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Updated from'), '2026-01-01T00:00')
    await user.click(screen.getByRole('button', { name: 'Apply updated range' }))
    expect(await screen.findByRole('link', { name: 'Synthetic substring hit' })).toBeInTheDocument()
    await waitFor(() => {
      expect(window.location.hash).toContain('from=')
      expect(window.location.hash).not.toContain('mode=semantic')
    })
    expect(screen.getByLabelText('Search mode')).toHaveValue('substring')
  })

  it('drops flagged obsolete primaries in the default semantic mode', async () => {
    window.history.replaceState(null, '', '/#/memories?q=meaning&mode=semantic')
    installFetchStub([
      ...connectionRoutes,
      {
        match: '/api/v1/memories/search',
        handler: () =>
          jsonResponse({
            primary_memories: [
              memory(201, { title: 'Current semantic memory' }),
              memory(202, { title: 'Obsolete semantic memory', is_obsolete: true }),
            ],
            linked_memories: [],
            scores: [
              { memory_id: 201, similarity: 0.9, rerank_score: 0.9 },
              { memory_id: 202, similarity: 0.8, rerank_score: 0.8 },
            ],
            total_count: 2,
            token_count: 4,
            truncated: false,
          }),
      },
    ])
    render(<App />)
    expect(await screen.findByRole('link', { name: 'Current semantic memory' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Obsolete semantic memory' })).not.toBeInTheDocument()
  })

  it('renders no sort buttons in semantic mode', async () => {
    await renderSemantic()
    for (const label of ['Memory', 'Project', 'Importance', 'Updated']) {
      expect(screen.queryByRole('button', { name: label }), label).not.toBeInTheDocument()
    }
  })

  it('sorts from the headers in substring mode', async () => {
    window.history.replaceState(null, '', '/#/memories?q=hello')
    installFetchStub([
      ...connectionRoutes,
      {
        match: '/api/v1/memories',
        handler: () =>
          jsonResponse({
            memories: [memory(401, { title: 'Synthetic substring result' })],
            total: 1,
            limit: 20,
            offset: 0,
          }),
      },
    ])
    render(<App />)
    expect(
      await screen.findByRole('link', { name: 'Synthetic substring result' }),
    ).toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Importance' }))
    await waitFor(() => {
      expect(window.location.hash).toContain('sort=importance')
      expect(window.location.hash).not.toContain('mode=semantic')
    })
  })
})
