import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import App from '../../src/App'
import { entitiesHref, memoriesHref } from '../../src/router'
import { deferred, type FetchStub, installFetchStub, jsonResponse } from '../helpers/fetchStub'
import { memory, project } from '../helpers/synthetic'

const connectionRoutes = [
  { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
  {
    match: '/api/v1/auth/info',
    handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
  },
  {
    match: '/api/v1/projects',
    handler: () => jsonResponse({ projects: [project(1, 'Synthetic project')], total: 1 }),
  },
]

function apiRequests(fetcher: FetchStub, pathname: string) {
  return fetcher.requests.filter((request) => request.url.pathname === pathname)
}

function searchParamsRecord(url: URL): Record<string, string> {
  const record: Record<string, string> = {}
  url.searchParams.forEach((value, key) => {
    record[key] = value
  })
  return record
}

function syntheticEntity(id: number, name: string, entityType = 'Organization') {
  return {
    id,
    name,
    entity_type: entityType,
    tags: [],
    aka: [],
    project_ids: [1],
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-02T00:00:00Z',
  }
}

function searchConnectionRoutes(
  routes: { match: string; handler: Parameters<typeof installFetchStub>[0][number]['handler'] }[],
) {
  return installFetchStub([...connectionRoutes, ...routes])
}

function stableSearchSuccessRoutes() {
  return [
    {
      match: '/api/v1/memories',
      handler: () =>
        jsonResponse({
          memories: [memory(1, { title: 'Stable memory' })],
          total: 1,
          limit: 10,
          offset: 0,
        }),
    },
    {
      match: '/api/v1/entities',
      handler: () =>
        jsonResponse({
          entities: [syntheticEntity(2, 'Stable entity')],
          total: 1,
          limit: 10,
          offset: 0,
        }),
    },
  ] as const
}

describe('Global search screen', () => {
  it('shows the empty state with focus and no list API calls when q is absent', async () => {
    window.history.replaceState(null, '', '/#/search')
    const fetcher = installFetchStub([...connectionRoutes])

    render(<App />)
    expect(await screen.findByText('Type to search memories and entities')).toBeInTheDocument()

    const input = screen.getByLabelText('Search memories and entities')
    expect(input).toHaveFocus()
    expect(apiRequests(fetcher, '/api/v1/memories')).toHaveLength(0)
    expect(apiRequests(fetcher, '/api/v1/entities')).toHaveLength(0)
  })

  it('loads both sections for a committed q with exact query params and row links', async () => {
    window.history.replaceState(null, '', '/#/search?q=acme')
    const fetcher = installFetchStub([
      ...connectionRoutes,
      {
        match: '/api/v1/memories',
        handler: () =>
          jsonResponse({
            memories: [memory(42, { title: 'Acme release notes', importance: 8 })],
            total: 3,
            limit: 10,
            offset: 0,
          }),
      },
      {
        match: '/api/v1/entities',
        handler: () =>
          jsonResponse({
            entities: [syntheticEntity(7, 'Acme Corp')],
            total: 1,
            limit: 10,
            offset: 0,
          }),
      },
    ])

    render(<App />)

    await waitFor(() => {
      expect(apiRequests(fetcher, '/api/v1/memories')).toHaveLength(1)
      expect(apiRequests(fetcher, '/api/v1/entities')).toHaveLength(1)
    })

    const memoryCall = apiRequests(fetcher, '/api/v1/memories')[0]
    const entityCall = apiRequests(fetcher, '/api/v1/entities')[0]
    if (!memoryCall || !entityCall) throw new Error('Expected memory and entity list calls')
    expect(searchParamsRecord(memoryCall.url)).toEqual({
      q: 'acme',
      limit: '10',
      offset: '0',
      sort_by: 'updated_at',
      sort_order: 'desc',
    })
    expect(searchParamsRecord(entityCall.url)).toEqual({
      q: 'acme',
      limit: '10',
      offset: '0',
    })

    expect(screen.getByRole('heading', { name: /Memories \(3\)/ })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /Entities \(1\)/ })).toBeInTheDocument()

    const memoryLink = screen.getByRole('link', { name: /Acme release notes/ })
    expect(memoryLink).toHaveAttribute('href', '#/memories/42?q=acme')
    expect(within(memoryLink).getByText('8')).toBeInTheDocument()

    const entityLink = screen.getByRole('link', { name: /Acme Corp/ })
    expect(entityLink).toHaveAttribute('href', entitiesHref({ entityId: 7, q: 'acme' }))
    expect(within(entityLink).getByText('Organization')).toBeInTheDocument()
  })

  it('hides See all links when section total equals 10', async () => {
    window.history.replaceState(null, '', '/#/search?q=acme')
    installFetchStub([
      ...connectionRoutes,
      {
        match: '/api/v1/memories',
        handler: () =>
          jsonResponse({
            memories: Array.from({ length: 10 }, (_, index) =>
              memory(100 + index, { title: `Memory ${index}` }),
            ),
            total: 10,
            limit: 10,
            offset: 0,
          }),
      },
      {
        match: '/api/v1/entities',
        handler: () =>
          jsonResponse({
            entities: [syntheticEntity(1, 'Entity at ten')],
            total: 10,
            limit: 10,
            offset: 0,
          }),
      },
    ])

    render(<App />)
    await screen.findByRole('heading', { name: /Memories \(10\)/ })
    expect(screen.queryByRole('link', { name: /See all/ })).not.toBeInTheDocument()
  })

  it('shows See all links only when a section total exceeds 10', async () => {
    window.history.replaceState(null, '', '/#/search?q=acme')
    installFetchStub([
      ...connectionRoutes,
      {
        match: '/api/v1/memories',
        handler: () =>
          jsonResponse({
            memories: [],
            total: 11,
            limit: 10,
            offset: 0,
          }),
      },
      {
        match: '/api/v1/entities',
        handler: () =>
          jsonResponse({
            entities: [syntheticEntity(1, 'Acme one')],
            total: 3,
            limit: 10,
            offset: 0,
          }),
      },
    ])

    render(<App />)
    expect(await screen.findByRole('link', { name: 'See all 11' })).toHaveAttribute(
      'href',
      memoriesHref({ q: 'acme' }),
    )
    expect(screen.queryByRole('link', { name: 'See all 3' })).not.toBeInTheDocument()
  })

  it('isolates memory errors from the entities section and retries memories only', async () => {
    window.history.replaceState(null, '', '/#/search?q=acme')
    let memoryAttempts = 0
    const fetcher = searchConnectionRoutes([
      {
        match: '/api/v1/memories',
        handler: () => {
          memoryAttempts += 1
          if (memoryAttempts === 1) return jsonResponse({ error: 'Temporary failure' }, 503)
          return jsonResponse({
            memories: [memory(3, { title: 'Recovered memory' })],
            total: 1,
            limit: 10,
            offset: 0,
          })
        },
      },
      {
        match: '/api/v1/entities',
        handler: () =>
          jsonResponse({
            entities: [syntheticEntity(4, 'Stable entity')],
            total: 1,
            limit: 10,
            offset: 0,
          }),
      },
    ])

    render(<App />)
    expect(await screen.findByRole('link', { name: /Stable entity/ })).toBeInTheDocument()
    const memoryAlert = await screen.findByRole('alert')
    expect(memoryAlert).toHaveTextContent('Could not load memories')

    const entityCallsBefore = apiRequests(fetcher, '/api/v1/entities').length
    await userEvent.setup().click(within(memoryAlert).getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('link', { name: /Recovered memory/ })).toBeInTheDocument()
    expect(memoryAttempts).toBe(2)
    expect(apiRequests(fetcher, '/api/v1/entities')).toHaveLength(entityCallsBefore)
  })

  it('retries failed search sections independently when both requests fail', async () => {
    window.history.replaceState(null, '', '/#/search?q=acme')
    let memoryAttempts = 0
    let entityAttempts = 0
    const fetcher = searchConnectionRoutes([
      {
        match: '/api/v1/memories',
        handler: () => {
          memoryAttempts += 1
          if (memoryAttempts === 1) return jsonResponse({ error: 'Memory outage' }, 503)
          return jsonResponse({
            memories: [memory(5, { title: 'Memory after retry' })],
            total: 1,
            limit: 10,
            offset: 0,
          })
        },
      },
      {
        match: '/api/v1/entities',
        handler: () => {
          entityAttempts += 1
          if (entityAttempts === 1) return jsonResponse({ error: 'Entity outage' }, 503)
          return jsonResponse({
            entities: [syntheticEntity(6, 'Entity after retry')],
            total: 1,
            limit: 10,
            offset: 0,
          })
        },
      },
    ])

    render(<App />)
    const alerts = await screen.findAllByRole('alert')
    expect(alerts).toHaveLength(2)
    const memoryAlert = alerts.find((alert) => within(alert).queryByText('Could not load memories'))
    const entityAlert = alerts.find((alert) => within(alert).queryByText('Could not load entities'))
    if (!memoryAlert || !entityAlert) throw new Error('Expected separate memory and entity alerts')

    await userEvent.setup().click(within(memoryAlert).getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('link', { name: /Memory after retry/ })).toBeInTheDocument()
    expect(memoryAttempts).toBe(2)
    expect(entityAttempts).toBe(1)

    const entityCallsBefore = apiRequests(fetcher, '/api/v1/entities').length
    const entityAlertAfterMemoryRetry = await screen.findByRole('alert')
    expect(entityAlertAfterMemoryRetry).toHaveTextContent('Could not load entities')
    await userEvent
      .setup()
      .click(within(entityAlertAfterMemoryRetry).getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('link', { name: /Entity after retry/ })).toBeInTheDocument()
    expect(entityAttempts).toBe(2)
    expect(apiRequests(fetcher, '/api/v1/entities')).toHaveLength(entityCallsBefore + 1)
  })

  it('isolates entity errors from the memories section and retries entities only', async () => {
    window.history.replaceState(null, '', '/#/search?q=acme')
    let entityAttempts = 0
    const fetcher = searchConnectionRoutes([
      {
        match: '/api/v1/memories',
        handler: stableSearchSuccessRoutes()[0].handler,
      },
      {
        match: '/api/v1/entities',
        handler: () => {
          entityAttempts += 1
          if (entityAttempts === 1) return jsonResponse({ error: 'Temporary failure' }, 503)
          return jsonResponse({
            entities: [syntheticEntity(2, 'Recovered entity')],
            total: 1,
            limit: 10,
            offset: 0,
          })
        },
      },
    ])

    render(<App />)
    expect(await screen.findByRole('link', { name: /Stable memory/ })).toBeInTheDocument()
    const entityAlert = await screen.findByRole('alert')
    expect(entityAlert).toHaveTextContent('Could not load entities')

    const memoryCallsBefore = apiRequests(fetcher, '/api/v1/memories').length
    await userEvent.setup().click(within(entityAlert).getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('link', { name: /Recovered entity/ })).toBeInTheDocument()
    expect(entityAttempts).toBe(2)
    expect(apiRequests(fetcher, '/api/v1/memories')).toHaveLength(memoryCallsBefore)
  })

  it('shows a per-section empty state without affecting the other section', async () => {
    window.history.replaceState(null, '', '/#/search?q=acme')
    installFetchStub([
      ...connectionRoutes,
      {
        match: '/api/v1/memories',
        handler: () => jsonResponse({ memories: [], total: 0, limit: 10, offset: 0 }),
      },
      {
        match: '/api/v1/entities',
        handler: () =>
          jsonResponse({
            entities: [syntheticEntity(3, 'Only entity')],
            total: 1,
            limit: 10,
            offset: 0,
          }),
      },
    ])

    render(<App />)
    expect(await screen.findByText('No memories match')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Only entity/ })).toBeInTheDocument()
  })

  it('aborts stale requests on submit and ignores typing without submit', async () => {
    const slowFirstMemories = deferred<Response>()
    const slowFirstEntities = deferred<Response>()
    const alphaSignals: { memory: AbortSignal | null; entity: AbortSignal | null } = {
      memory: null,
      entity: null,
    }
    window.history.replaceState(null, '', '/#/search?q=alpha')
    const fetcher = searchConnectionRoutes([
      {
        match: '/api/v1/memories',
        handler: (request) => {
          const q = request.url.searchParams.get('q')
          if (q === 'alpha') {
            alphaSignals.memory = request.signal
            return slowFirstMemories.promise
          }
          return jsonResponse({
            memories: [memory(9, { title: 'Fresh memory row' })],
            total: 1,
            limit: 10,
            offset: 0,
          })
        },
      },
      {
        match: '/api/v1/entities',
        handler: (request) => {
          const q = request.url.searchParams.get('q')
          if (q === 'alpha') {
            alphaSignals.entity = request.signal
            return slowFirstEntities.promise
          }
          return jsonResponse({
            entities: [syntheticEntity(10, 'Fresh entity row')],
            total: 1,
            limit: 10,
            offset: 0,
          })
        },
      },
    ])

    render(<App />)
    const user = userEvent.setup()
    const input = await screen.findByLabelText('Search memories and entities')
    const beforeTyping = apiRequests(fetcher, '/api/v1/memories').length
    const beforeTypingEntities = apiRequests(fetcher, '/api/v1/entities').length

    await user.type(input, 'beta')
    expect(apiRequests(fetcher, '/api/v1/memories')).toHaveLength(beforeTyping)
    expect(apiRequests(fetcher, '/api/v1/entities')).toHaveLength(beforeTypingEntities)

    await user.click(screen.getByRole('button', { name: 'Apply search' }))
    expect(await screen.findByRole('link', { name: /Fresh memory row/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Fresh entity row/ })).toBeInTheDocument()
    expect(alphaSignals.memory).not.toBeNull()
    expect(alphaSignals.entity).not.toBeNull()
    expect(alphaSignals.memory?.aborted).toBe(true)
    expect(alphaSignals.entity?.aborted).toBe(true)

    slowFirstMemories.resolve(
      jsonResponse({
        memories: [memory(8, { title: 'Stale memory row' })],
        total: 1,
        limit: 10,
        offset: 0,
      }),
    )
    slowFirstEntities.resolve(
      jsonResponse({
        entities: [syntheticEntity(11, 'Stale entity row')],
        total: 1,
        limit: 10,
        offset: 0,
      }),
    )
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(screen.queryByText('Stale memory row')).not.toBeInTheDocument()
    expect(screen.queryByText('Stale entity row')).not.toBeInTheDocument()
  })

  it('submits the global search when Enter is pressed in the query field', async () => {
    window.history.replaceState(null, '', '/#/search')
    const fetcher = installFetchStub([
      ...connectionRoutes,
      {
        match: '/api/v1/memories',
        handler: () =>
          jsonResponse({
            memories: [memory(12, { title: 'Enter search memory' })],
            total: 1,
            limit: 10,
            offset: 0,
          }),
      },
      {
        match: '/api/v1/entities',
        handler: () => jsonResponse({ entities: [], total: 0, limit: 10, offset: 0 }),
      },
    ])

    render(<App />)
    const user = userEvent.setup()
    const input = await screen.findByLabelText('Search memories and entities')
    await user.type(input, 'gamma{Enter}')

    expect(window.location.hash).toBe('#/search?q=gamma')
    expect(input).toHaveFocus()
    await user.type(input, 'x')
    expect(input).toHaveValue('gammax')
    expect(await screen.findByRole('link', { name: /Enter search memory/ })).toBeInTheDocument()
    expect(apiRequests(fetcher, '/api/v1/memories')).toHaveLength(1)
  })

  it('keeps untrimmed q in the URL, API calls, and See all links', async () => {
    window.history.replaceState(null, '', '/#/search?q=%20acme')
    const fetcher = installFetchStub([
      ...connectionRoutes,
      {
        match: '/api/v1/memories',
        handler: () =>
          jsonResponse({
            memories: [],
            total: 42,
            limit: 10,
            offset: 0,
          }),
      },
      {
        match: '/api/v1/entities',
        handler: () => jsonResponse({ entities: [], total: 0, limit: 10, offset: 0 }),
      },
    ])

    render(<App />)
    await waitFor(() => {
      expect(apiRequests(fetcher, '/api/v1/memories')[0]?.url.searchParams.get('q')).toBe(' acme')
    })
    expect(apiRequests(fetcher, '/api/v1/entities')[0]?.url.searchParams.get('q')).toBe(' acme')
    expect(screen.getByRole('link', { name: 'See all 42' })).toHaveAttribute(
      'href',
      memoriesHref({ q: ' acme' }),
    )

    const user = userEvent.setup()
    await user.clear(screen.getByLabelText('Search memories and entities'))
    await user.click(screen.getByRole('button', { name: 'Apply search' }))
    expect(window.location.hash).toBe('#/search')
    expect(await screen.findByText('Type to search memories and entities')).toBeInTheDocument()
  })

  it('surfaces malformed memory and entity pages as section errors', async () => {
    window.history.replaceState(null, '', '/#/search?q=acme')
    installFetchStub([
      ...connectionRoutes,
      {
        match: '/api/v1/memories',
        handler: () => jsonResponse({ total: 12, limit: 10, offset: 0 }),
      },
      {
        match: '/api/v1/entities',
        handler: () =>
          jsonResponse({
            entities: [syntheticEntity(21, 'Counted entity'), null],
            total: 2,
            limit: 10,
            offset: 0,
          }),
      },
    ])

    render(<App />)
    const alerts = await screen.findAllByRole('alert')
    expect(alerts.some((alert) => alert.textContent?.includes('Could not load memories'))).toBe(
      true,
    )
    expect(alerts.some((alert) => alert.textContent?.includes('Could not load entities'))).toBe(
      true,
    )
    expect(screen.queryByText('No memories match')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Counted entity/ })).not.toBeInTheDocument()
  })

  it('syncs the search input when hashchange navigates between queries', async () => {
    window.history.replaceState(null, '', '/#/search?q=alpha')
    installFetchStub([
      ...connectionRoutes,
      {
        match: '/api/v1/memories',
        handler: () => jsonResponse({ memories: [], total: 0, limit: 10, offset: 0 }),
      },
      {
        match: '/api/v1/entities',
        handler: () => jsonResponse({ entities: [], total: 0, limit: 10, offset: 0 }),
      },
    ])

    render(<App />)
    const input = await screen.findByLabelText('Search memories and entities')
    expect(input).toHaveValue('alpha')

    window.history.replaceState(null, '', '/#/search?q=beta')
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    expect(await screen.findByDisplayValue('beta')).toBeInTheDocument()

    window.history.replaceState(null, '', '/#/search?q=alpha')
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    expect(await screen.findByDisplayValue('alpha')).toBeInTheDocument()
  })

  it('URL-encodes special characters in q for API calls and navigation links', async () => {
    const rawQ = 'a&b+c%20'
    window.history.replaceState(null, '', `/#/search?q=${encodeURIComponent(rawQ)}`)
    const fetcher = installFetchStub([
      ...connectionRoutes,
      {
        match: '/api/v1/memories',
        handler: () =>
          jsonResponse({
            memories: [],
            total: 11,
            limit: 10,
            offset: 0,
          }),
      },
      {
        match: '/api/v1/entities',
        handler: () =>
          jsonResponse({
            entities: [syntheticEntity(30, 'Special entity')],
            total: 1,
            limit: 10,
            offset: 0,
          }),
      },
    ])

    render(<App />)
    await waitFor(() => {
      expect(apiRequests(fetcher, '/api/v1/memories')[0]?.url.searchParams.get('q')).toBe(rawQ)
      expect(apiRequests(fetcher, '/api/v1/entities')[0]?.url.searchParams.get('q')).toBe(rawQ)
    })

    expect(screen.getByRole('link', { name: 'See all 11' })).toHaveAttribute(
      'href',
      memoriesHref({ q: rawQ }),
    )
    expect(screen.getByRole('link', { name: /Special entity/ })).toHaveAttribute(
      'href',
      entitiesHref({ entityId: 30, q: rawQ }),
    )
    expect(window.location.hash).toBe(`#/search?q=${encodeURIComponent(rawQ)}`)
  })

  it('places Search second in the sidebar and marks it active on the search route', async () => {
    window.history.replaceState(null, '', '/#/search')
    installFetchStub([...connectionRoutes])

    render(<App />)
    await screen.findByText('Type to search memories and entities')

    const nav = screen.getByRole('navigation', { name: 'Main navigation' })
    const links = within(nav).getAllByRole('link')
    expect(links[0]).toHaveTextContent('Dashboard')
    expect(links[1]).toHaveTextContent('Search')
    expect(links[1]).toHaveAttribute('aria-current', 'page')
  })
})
