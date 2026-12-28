import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { liveRowsAheadOfHistory } from '../../src/screens/TimelineScreen'
import { installEventSourceMock } from '../helpers/eventSourceMock'
import { installFetchStub, jsonResponse } from '../helpers/fetchStub'

const connectionRoutes = [
  { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
  {
    match: '/api/v1/auth/info',
    handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
  },
]

function capabilitiesRoute(activityStream: boolean) {
  return {
    match: '/.well-known',
    handler: () =>
      jsonResponse({
        schema_version: 1,
        capabilities: {
          planning: false,
          skills: false,
          files: false,
          activity_stream: activityStream,
        },
      }),
  }
}

const historicalEvent = {
  id: 77,
  entity_type: 'memory',
  entity_id: 901,
  action: 'updated',
  snapshot: { title: 'Historical title' },
  actor: 'user',
  created_at: '2026-01-03T00:00:00Z',
}

const liveEvent = {
  seq: 11,
  entity_type: 'memory',
  entity_id: 902,
  action: 'created',
  snapshot: { title: 'Live title' },
  actor: 'stream',
  created_at: '2026-01-04T00:00:00Z',
}

function activityRoute(events = [historicalEvent], total = 1) {
  return {
    match: '/api/v1/activity',
    handler: (request: { url: URL }) =>
      jsonResponse({
        events,
        total,
        limit: Number(request.url.searchParams.get('limit') ?? 20),
        offset: Number(request.url.searchParams.get('offset') ?? 0),
      }),
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

// The list can render before capability discovery finishes and the stream opens,
// so reading the mock immediately after the first row is a race. Wait for the
// stream to exist before asserting on it. Pattern from twstagg/forgetful-ui@ffd5dca.
async function waitForStream(eventSource: ReturnType<typeof installEventSourceMock>) {
  await waitFor(() => expect(eventSource.instances.length).toBeGreaterThan(0))
  const source = eventSource.last()
  if (!source) throw new Error('Expected an activity stream to be opened')
  return source
}

describe('Timeline live activity stream', () => {
  it('drops prepended live rows when history stores the same event without seq', () => {
    const stored = {
      id: 88,
      entity_type: 'memory',
      entity_id: 902,
      action: 'created',
      created_at: '2026-01-04T00:00:00+00:00',
    }
    const liveFrame = {
      seq: 11,
      entity_type: 'memory',
      entity_id: 902,
      action: 'created',
      created_at: '2026-01-04T00:00:00Z',
    }
    expect(liveRowsAheadOfHistory([liveFrame], [stored])).toEqual([])
  })

  it('does not connect when activity_stream is false', async () => {
    window.history.replaceState(null, '', '/#/timeline')
    const eventSource = installEventSourceMock()
    installFetchStub([...connectionRoutes, capabilitiesRoute(false), activityRoute()])

    render(<App />)

    await screen.findByText('updated memory #901')
    expect(eventSource.instances).toHaveLength(0)
    expect(screen.getByText(/Live streaming is unavailable on this backend/i)).toBeInTheDocument()
  })

  it('prepends live events on page 1 and deduplicates seq', async () => {
    window.history.replaceState(null, '', '/#/timeline')
    const eventSource = installEventSourceMock()
    installFetchStub([...connectionRoutes, capabilitiesRoute(true), activityRoute()])

    render(<App />)

    await screen.findByText('updated memory #901')
    const source = await waitForStream(eventSource)
    expect(source?.url).toContain('/api/v1/activity/stream')
    await act(async () => {
      source?.dispatch('open')
      source?.dispatch('activity', JSON.stringify(liveEvent))
    })
    await screen.findByText('created memory #902')

    await act(async () => {
      source?.dispatch('activity', JSON.stringify(liveEvent))
    })
    expect(screen.getAllByText(/created memory #902/)).toHaveLength(1)
    expect(screen.getByText('2 events')).toBeInTheDocument()

    await act(async () => {
      source?.dispatch(
        'activity',
        JSON.stringify({ ...liveEvent, seq: 12, entity_id: 903, action: 'deleted' }),
      )
    })
    await screen.findByText('deleted memory #903')
    expect(screen.getByText('3 events')).toBeInTheDocument()
  })

  it('filters the shared stream in place when filters change', async () => {
    window.history.replaceState(null, '', '/#/timeline')
    const eventSource = installEventSourceMock()
    const fetcher = installFetchStub([
      ...connectionRoutes,
      capabilitiesRoute(true),
      activityRoute(),
    ])

    render(<App />)
    await screen.findByText('updated memory #901')
    const first = await waitForStream(eventSource)
    expect(first?.url).not.toContain('entity_type=')

    await userEvent.selectOptions(screen.getByLabelText('Entity type filter'), 'memory')
    // The panel filters in place over the one graph-owned socket: no
    // reopen, and the history request carries the filter.
    await waitFor(() =>
      expect(
        fetcher.requests.some(
          (request) =>
            request.url.pathname === '/api/v1/activity' &&
            request.url.searchParams.get('entity_type') === 'memory',
        ),
      ).toBe(true),
    )
    expect(eventSource.instances).toHaveLength(1)
    expect(first?.closed).toBe(false)
    // Live rows are filtered client-side: a project event never shows,
    // a memory event does.
    const source = eventSource.last()
    await act(async () => {
      source?.dispatch('open')
      source?.dispatch(
        'activity',
        JSON.stringify({ ...liveEvent, seq: 12, entity_type: 'project', entity_id: 55 }),
      )
      source?.dispatch('activity', JSON.stringify({ ...liveEvent, seq: 13 }))
    })
    await screen.findByText('created memory #902')
    expect(screen.queryByText('created project #55')).not.toBeInTheDocument()
  })

  it('closes the stream while paused and reconnects on resume', async () => {
    window.history.replaceState(null, '', '/#/timeline')
    const eventSource = installEventSourceMock()
    installFetchStub([...connectionRoutes, capabilitiesRoute(true), activityRoute()])

    render(<App />)
    await screen.findByText('updated memory #901')
    const connected = await waitForStream(eventSource)

    await userEvent.click(screen.getByRole('button', { name: /Pause live stream/ }))
    await waitFor(() => expect(connected?.closed).toBe(true))
    expect(screen.getByRole('button', { name: /Paused\. Resume live stream/ })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Resume live stream/ }))
    await waitFor(() => expect(eventSource.instances.length).toBe(2))
    expect(eventSource.last()?.closed).toBe(false)
  })

  it('shows a pending banner on page 2 without mutating the list', async () => {
    window.history.replaceState(null, '', '/#/timeline?page=2')
    const eventSource = installEventSourceMock()
    const pageTwoEvent = {
      ...historicalEvent,
      id: 78,
      entity_id: 902,
      action: 'read',
    }
    installFetchStub([
      ...connectionRoutes,
      capabilitiesRoute(true),
      {
        match: '/api/v1/activity',
        handler: (request) => {
          const offset = Number(request.url.searchParams.get('offset') ?? 0)
          const events = offset === 0 ? [historicalEvent] : [pageTwoEvent]
          return jsonResponse({
            events,
            total: 25,
            limit: 20,
            offset,
          })
        },
      },
    ])

    render(<App />)
    await screen.findByText('read memory #902')
    const source = await waitForStream(eventSource)
    await act(async () => {
      source.dispatch('open')
      source.dispatch('activity', JSON.stringify(liveEvent))
    })
    expect(screen.queryByText('created memory #902')).not.toBeInTheDocument()
    expect(await screen.findByText(/1 new live event/)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('link', { name: 'Jump to page 1' }))
    await waitFor(() => expect(screen.queryByText(/new live event/)).not.toBeInTheDocument())
  })

  it('renders a collection query event from its snapshot count, not the placeholder id', async () => {
    window.history.replaceState(null, '', '/#/timeline')
    installEventSourceMock()
    installFetchStub([
      ...connectionRoutes,
      capabilitiesRoute(true),
      {
        match: '/api/v1/activity',
        handler: () =>
          jsonResponse({
            events: [
              {
                ...historicalEvent,
                id: 910,
                entity_type: 'project',
                entity_id: 0,
                action: 'queried',
                snapshot: { result_ids: [1, 2, 3], total_count: 87 },
              },
            ],
            total: 1,
            limit: 20,
            offset: 0,
          }),
      },
    ])

    render(<App />)
    expect(await screen.findByText('queried project list, 87 results')).toBeInTheDocument()
    expect(screen.queryByText(/project #0/)).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Open project #0' })).not.toBeInTheDocument()
  })

  it('never prints the #0 placeholder for internal collection frames', async () => {
    window.history.replaceState(null, '', '/#/timeline')
    installEventSourceMock()
    installFetchStub([
      ...connectionRoutes,
      capabilitiesRoute(true),
      {
        match: '/api/v1/activity',
        handler: () =>
          jsonResponse({
            events: [
              {
                ...historicalEvent,
                id: 911,
                entity_type: 'internal',
                entity_id: 0,
                action: 'queried',
                snapshot: { result_ids: [1, 2], total_count: 12 },
              },
              {
                ...historicalEvent,
                id: 912,
                entity_type: 'memory',
                entity_id: 0,
                action: 'accessed',
                snapshot: { total_count: 450 },
              },
            ],
            total: 2,
            limit: 20,
            offset: 0,
          }),
      },
    ])

    render(<App />)
    expect(await screen.findByText('queried internal list, 12 results')).toBeInTheDocument()
    expect(screen.getByText('accessed memory list, 450 results')).toBeInTheDocument()
    expect(screen.queryByText(/#0/)).toBeNull()
    expect(screen.queryByRole('link', { name: /#0/ })).toBeNull()
  })

  it('triggers catch-up GET when a sequence gap is detected on page 1', async () => {
    window.history.replaceState(null, '', '/#/timeline')
    const eventSource = installEventSourceMock()
    const requests: URL[] = []
    const catchUpEvent = {
      id: 89,
      entity_type: liveEvent.entity_type,
      entity_id: liveEvent.entity_id,
      action: liveEvent.action,
      snapshot: liveEvent.snapshot,
      actor: liveEvent.actor,
      created_at: liveEvent.created_at,
    }
    installFetchStub([
      ...connectionRoutes,
      capabilitiesRoute(true),
      {
        match: '/api/v1/activity',
        handler: (request) => {
          requests.push(request.url)
          return jsonResponse({
            events: requests.length > 1 ? [catchUpEvent, historicalEvent] : [historicalEvent],
            total: requests.length > 1 ? 2 : 1,
            limit: Number(request.url.searchParams.get('limit') ?? 20),
            offset: Number(request.url.searchParams.get('offset') ?? 0),
          })
        },
      },
    ])

    render(<App />)
    await screen.findByText('updated memory #901')
    const source = await waitForStream(eventSource)
    await act(async () => {
      source.dispatch('open')
      source.dispatch(
        'activity',
        JSON.stringify({ ...liveEvent, seq: 10, entity_id: 888, action: 'updated' }),
      )
      source.dispatch('activity', JSON.stringify({ ...liveEvent, seq: 12 }))
    })
    await waitFor(() =>
      expect(requests.filter((url) => url.pathname === '/api/v1/activity').length).toBeGreaterThan(
        2,
      ),
    )
    expect(screen.getAllByText('created memory #902')).toHaveLength(1)
  })

  it('shows filtered live rows from the shared stream after a seq jump', async () => {
    window.history.replaceState(null, '', '/#/timeline?entity=memory')
    const eventSource = installEventSourceMock()
    const requests: URL[] = []
    installFetchStub([
      ...connectionRoutes,
      capabilitiesRoute(true),
      {
        match: '/api/v1/activity',
        handler: (request) => {
          requests.push(request.url)
          return jsonResponse({
            events: [historicalEvent],
            total: 1,
            limit: Number(request.url.searchParams.get('limit') ?? 20),
            offset: Number(request.url.searchParams.get('offset') ?? 0),
          })
        },
      },
    ])

    render(<App />)
    await screen.findByText('updated memory #901')
    const source = await waitForStream(eventSource)
    expect(source.url).not.toContain('entity_type=')
    await act(async () => {
      source.dispatch('open')
      source.dispatch('activity', JSON.stringify({ ...liveEvent, seq: 10 }))
      source.dispatch('activity', JSON.stringify({ ...liveEvent, seq: 15, entity_id: 903 }))
    })

    await screen.findByText('created memory #903')
    // The shared stream is unfiltered, so the seq jump is a real gap
    // and may trigger one catch-up fetch; the filtered live row still
    // shows from the stream itself.
    expect(
      requests.filter((url) => url.pathname === '/api/v1/activity').length,
    ).toBeGreaterThanOrEqual(2)
  })

  it('highlights the accessed graph node automatically while the stream is connected', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true })
    window.history.replaceState(null, '', '/#/graph')
    const eventSource = installEventSourceMock()
    installFetchStub([
      ...connectionRoutes,
      capabilitiesRoute(true),
      activityRoute(),
      {
        match: '/api/v1/graph',
        handler: (request) =>
          jsonResponse({
            nodes: [
              {
                id: 'memory_101',
                type: 'memory',
                label: 'Access memory one',
                data: { id: 101, importance: 5 },
              },
              {
                id: 'memory_102',
                type: 'memory',
                label: 'Access memory two',
                data: { id: 102, importance: 5 },
              },
            ],
            edges: [
              {
                id: 'memory_101_memory_102',
                source: 'memory_101',
                target: 'memory_102',
                type: 'memory_link',
                data: null,
              },
            ],
            meta: {
              memory_count: 2,
              total_memory_count: 2,
              offset: Number(request.url.searchParams.get('offset') ?? 0),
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
              edge_count: 1,
            },
          }),
      },
    ])
    render(<App />)
    expect(await screen.findByRole('button', { name: /Access memory one/ })).toBeInTheDocument()
    const source = await waitForStream(eventSource)
    // No separate toggle: highlighting follows the live connection.
    expect(screen.queryByRole('button', { name: 'Toggle activity access highlight' })).toBeNull()
    expect(screen.queryByText('Access highlight')).toBeNull()
    await act(async () => {
      source.dispatch('open')
      source.dispatch(
        'activity',
        JSON.stringify({
          seq: 21,
          entity_type: 'memory',
          entity_id: 102,
          action: 'read',
          actor: 'stream',
          created_at: '2026-01-04T00:00:00Z',
        }),
      )
    })
    await waitFor(() =>
      expect(document.querySelector('[data-access-highlight="memory_102"]')).not.toBeNull(),
    )
    // A collection-wide query frame names no node and highlights nothing new.
    await act(async () => {
      source.dispatch(
        'activity',
        JSON.stringify({
          seq: 22,
          entity_type: 'memory',
          entity_id: 0,
          action: 'queried',
          snapshot: { total_count: 9 },
          actor: 'stream',
          created_at: '2026-01-04T00:00:00Z',
        }),
      )
    })
    expect(document.querySelector('[data-access-highlight="memory_102"]')).not.toBeNull()
    // Pausing the client stream (the graph Connected button) clears
    // the live highlight at once; accesses cannot arrive while the
    // socket is closed, and resume does not replay them.
    await userEvent.click(screen.getByRole('button', { name: /Pause live stream/ }))
    await waitFor(() => expect(document.querySelector('[data-access-highlight]')).toBeNull())
    await act(async () => {
      source.dispatch(
        'activity',
        JSON.stringify({
          seq: 23,
          entity_type: 'memory',
          entity_id: 101,
          action: 'accessed',
          actor: 'stream',
          created_at: '2026-01-04T00:00:00Z',
        }),
      )
    })
    expect(document.querySelector('[data-access-highlight]')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /Resume live stream/ }))
    const resumed = await waitForStream(eventSource)
    await act(async () => {
      resumed.dispatch('open')
    })
    expect(document.querySelector('[data-access-highlight]')).toBeNull()
    await act(async () => {
      resumed.dispatch(
        'activity',
        JSON.stringify({
          seq: 24,
          entity_type: 'memory',
          entity_id: 101,
          action: 'accessed',
          actor: 'stream',
          created_at: '2026-01-04T00:00:00Z',
        }),
      )
    })
    await waitFor(() =>
      expect(document.querySelector('[data-access-highlight="memory_101"]')).not.toBeNull(),
    )
  })

  it('closes EventSource on unmount', async () => {
    window.history.replaceState(null, '', '/#/timeline')
    const eventSource = installEventSourceMock()
    installFetchStub([...connectionRoutes, capabilitiesRoute(true), activityRoute()])

    const view = render(<App />)
    await screen.findByText('updated memory #901')
    const source = await waitForStream(eventSource)
    expect(source.closed).toBe(false)
    view.unmount()
    expect(source?.closed).toBe(true)
  })

  it('dedupes live events against history after pause and resume with mismatched timestamps', async () => {
    window.history.replaceState(null, '', '/#/timeline')
    const eventSource = installEventSourceMock()
    let activityCalls = 0
    let resumed = false
    installFetchStub([
      ...connectionRoutes,
      capabilitiesRoute(true),
      {
        match: '/api/v1/activity',
        handler: (request: { url: URL }) => {
          activityCalls += 1
          const afterResume = resumed
          const events = afterResume
            ? [
                historicalEvent,
                {
                  id: 88,
                  entity_type: 'memory',
                  entity_id: 902,
                  action: 'created',
                  snapshot: { title: 'Stored after resume' },
                  actor: 'stream',
                  created_at: '2026-01-04T00:00:00+00:00',
                },
              ]
            : [historicalEvent]
          return jsonResponse({
            events,
            total: afterResume ? 2 : 1,
            limit: Number(request.url.searchParams.get('limit') ?? 20),
            offset: Number(request.url.searchParams.get('offset') ?? 0),
          })
        },
      },
    ])

    render(<App />)
    await screen.findByText('updated memory #901')
    const source = await waitForStream(eventSource)
    await act(async () => {
      source.dispatch('open')
      source.dispatch('activity', JSON.stringify(liveEvent))
    })
    await screen.findByText('created memory #902')
    expect(screen.getByText('2 events')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Pause live stream/ }))
    resumed = true
    await userEvent.click(screen.getByRole('button', { name: /Resume live stream/ }))
    // The provider resubscribes on resume; its catch-up runs when the
    // new socket opens.
    await act(async () => {
      eventSource.last()?.dispatch('open')
    })
    await screen.findByText('Stored after resume', {}, { timeout: 10_000 })
    await waitFor(() => expect(screen.getAllByText(/created memory #902/)).toHaveLength(1))
  })

  it('shows Reconnecting live stream when error fires while connecting', async () => {
    window.history.replaceState(null, '', '/#/timeline')
    const eventSource = installEventSourceMock()
    installFetchStub([...connectionRoutes, capabilitiesRoute(true), activityRoute()])

    render(<App />)
    await screen.findByText('updated memory #901')
    const source = await waitForStream(eventSource)
    await act(async () => {
      source.dispatchError(EventSource.CONNECTING)
    })
    expect(screen.getByRole('button', { name: /Reconnecting/ })).toBeInTheDocument()
  })

  it('shows Live stream unavailable and Retry opens a new stream when closed', async () => {
    window.history.replaceState(null, '', '/#/timeline')
    const eventSource = installEventSourceMock()
    installFetchStub([...connectionRoutes, capabilitiesRoute(true), activityRoute()])

    render(<App />)
    await screen.findByText('updated memory #901')
    await waitForStream(eventSource)
    const firstCount = eventSource.instances.length
    await act(async () => {
      eventSource.last()?.dispatchError(EventSource.CLOSED)
    })
    expect(screen.getByRole('button', { name: /Reconnect live stream/ })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Reconnect live stream/ }))
    await waitFor(() => expect(eventSource.instances.length).toBeGreaterThan(firstCount))
  })

  it('ignores a late catch-up response after filters change', async () => {
    window.history.replaceState(null, '', '/#/timeline')
    const eventSource = installEventSourceMock()
    let releaseGap: (() => void) | undefined
    const gapGate = new Promise<void>((resolve) => {
      releaseGap = resolve
    })
    let pageOneLoads = 0
    installFetchStub([
      ...connectionRoutes,
      capabilitiesRoute(true),
      {
        match: '/api/v1/activity',
        handler: async (request) => {
          const entityType = request.url.searchParams.get('entity_type')
          const offset = Number(request.url.searchParams.get('offset') ?? 0)
          if (offset !== 0) {
            return jsonResponse({ events: [], total: 0, limit: 20, offset })
          }
          pageOneLoads += 1
          if (entityType === 'memory') {
            return jsonResponse({
              events: [historicalEvent],
              total: 1,
              limit: 20,
              offset: 0,
            })
          }
          if (pageOneLoads >= 3) {
            await gapGate
            return jsonResponse({
              events: [
                {
                  id: 99,
                  entity_type: 'memory',
                  entity_id: 777,
                  action: 'created',
                  created_at: '2026-01-05T00:00:00Z',
                },
              ],
              total: 5,
              limit: 20,
              offset: 0,
            })
          }
          return jsonResponse({
            events: [historicalEvent],
            total: 1,
            limit: 20,
            offset: 0,
          })
        },
      },
    ])

    render(<App />)
    await screen.findByText('updated memory #901')
    const source = await waitForStream(eventSource)
    await act(async () => {
      source.dispatch('open')
      source.dispatch(
        'activity',
        JSON.stringify({ ...liveEvent, seq: 10, entity_id: 888, action: 'updated' }),
      )
      source.dispatch('activity', JSON.stringify({ ...liveEvent, seq: 12 }))
    })
    await waitFor(() => expect(pageOneLoads).toBeGreaterThanOrEqual(3))

    await userEvent.selectOptions(screen.getByLabelText('Entity type filter'), 'memory')
    await screen.findByText('updated memory #901')

    if (releaseGap) releaseGap()
    await act(async () => {})
    expect(screen.queryByText('created memory #777')).not.toBeInTheDocument()
  })

  it('caps prepended live rows at PAGE_SIZE', async () => {
    window.history.replaceState(null, '', '/#/timeline')
    const eventSource = installEventSourceMock()
    installFetchStub([...connectionRoutes, capabilitiesRoute(true), activityRoute([], 0)])

    render(<App />)
    await screen.findByText('No stored activity events are available.')
    const source = await waitForStream(eventSource)
    await act(async () => {
      source.dispatch('open')
      for (let seq = 1; seq <= 25; seq += 1) {
        source.dispatch(
          'activity',
          JSON.stringify({
            ...liveEvent,
            seq,
            entity_id: 1000 + seq,
            action: 'created',
          }),
        )
      }
    })
    await screen.findByText('created memory #1025')
    expect(screen.getAllByText(/created memory #/).length).toBe(20)
    expect(screen.getByText('20 events')).toBeInTheDocument()
  })

  it('shows the first live event when the history page starts empty', async () => {
    window.history.replaceState(null, '', '/#/timeline')
    const eventSource = installEventSourceMock()
    installFetchStub([...connectionRoutes, capabilitiesRoute(true), activityRoute([], 0)])

    render(<App />)
    expect(await screen.findByText('No stored activity events are available.')).toBeInTheDocument()
    const source = await waitForStream(eventSource)
    await act(async () => {
      source.dispatch('open')
      source.dispatch('activity', JSON.stringify(liveEvent))
    })
    await screen.findByText('created memory #902')
    expect(screen.queryByText('No stored activity events are available.')).not.toBeInTheDocument()
    expect(screen.getByText('1 events')).toBeInTheDocument()
  })
})
