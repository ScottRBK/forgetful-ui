import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import App from '../../src/App'
import { clearIdTitleCache } from '../../src/lib/idTitles'
import { installFetchStub, jsonResponse, pagedResponse, type RouteStub } from '../helpers/fetchStub'
import { memory, project } from '../helpers/synthetic'

function titlesFromRequest(idsParam: string | null, prefix: string) {
  return (idsParam ?? '')
    .split(',')
    .filter(Boolean)
    .map((part) => {
      const id = Number(part)
      return { id, title: `${prefix} title ${id}` }
    })
}

const detail = memory(101, {
  title: 'Synthetic source memory',
  linked_memory_ids: [12, 34],
})

function routes(resolve: RouteStub['handler']): RouteStub[] {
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
          capabilities: { planning: true, skills: true, files: true, activity_stream: false },
        }),
    },
    {
      match: '/api/v1/projects',
      handler: (request) => pagedResponse([project(7, 'Synthetic project')], request, 'projects'),
    },
    { match: '/api/v1/memories/resolve', handler: resolve },
    {
      match: '/api/v1/memories',
      handler: () => jsonResponse({ memories: [detail], total: 1, limit: 20, offset: 0 }),
    },
    {
      match: '/api/v1/memories/101',
      handler: () => jsonResponse(detail),
    },
  ]
}

describe('Linked memory title cards', () => {
  beforeEach(() => {
    clearIdTitleCache()
    window.localStorage.clear()
  })

  it('shows the resolved title with the numeric id kept secondary, in one batched request', async () => {
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
    const fetcher = installFetchStub(
      routes((request) =>
        jsonResponse({
          memories: titlesFromRequest(request.url.searchParams.get('ids'), 'Linked memory'),
        }),
      ),
    )
    render(<App />)
    await screen.findByRole('heading', { name: 'Synthetic source memory' })

    const chip = await screen.findByRole('link', { name: 'Linked memory title 12' })
    expect(chip).toHaveAttribute('href', '#/graph?node=memory_12&browser=memories')
    expect(chip).toHaveTextContent('Linked memory title 12')
    expect(chip).toHaveTextContent('#12')
    expect(screen.getByText('#34')).toBeInTheDocument()
    expect(
      fetcher.requests.filter((r) => r.url.pathname === '/api/v1/memories/resolve'),
    ).toHaveLength(1)
  })

  it('falls back to the plain id when the lookup fails, never a blank', async () => {
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
    installFetchStub(routes(() => jsonResponse({ error: 'boom' }, 500)))
    render(<App />)
    await screen.findByRole('heading', { name: 'Synthetic source memory' })
    expect(await screen.findByText('12', { selector: 'span' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Linked memory title 12' })).not.toBeInTheDocument()
  })

  it('renders semantic linked titles from loaded data with no resolve request', async () => {
    window.history.replaceState(null, '', '/#/memories?q=meaning&mode=semantic')
    const fetcher = installFetchStub([
      ...routes(() => jsonResponse({ memories: [] })),
      {
        match: '/api/v1/memories/search',
        handler: () =>
          jsonResponse({
            primary_memories: [memory(201, { title: 'Primary semantic hit' })],
            linked_memories: [
              {
                memory: memory(204, { title: 'Already loaded linked memory' }),
                link_source_id: 201,
              },
            ],
            scores: [{ memory_id: 201, similarity: 0.9, rerank_score: 0.9 }],
            total_count: 1,
            token_count: 7,
            truncated: false,
          }),
      },
    ])
    render(<App />)
    expect(
      await screen.findByRole('link', { name: 'Already loaded linked memory' }),
    ).toBeInTheDocument()
    await waitFor(() =>
      expect(fetcher.requests.filter((r) => r.url.pathname === '/api/v1/memories/resolve')).toEqual(
        [],
      ),
    )
  })
})
