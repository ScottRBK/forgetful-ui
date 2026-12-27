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
    expect(screen.getByText('2 events')).toBeInTheDocument()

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

  it('reopens the stream when filters change', async () => {
    window.history.replaceState(null, '', '/#/timeline')
    const eventSource = installEventSourceMock()
    installFetchStub([...connectionRoutes, capabilitiesRoute(true), activityRoute()])

    render(<App />)
    await screen.findByText('updated memory #901')
    const first = await waitForStream(eventSource)
    expect(first?.url).not.toContain('entity_type=')

    await userEvent.selectOptions(screen.getByLabelText('Entity type filter'), 'memory')
    await waitFor(() => expect(eventSource.instances.length).toBeGreaterThan(1))
    const second = eventSource.last()
    expect(first?.closed).toBe(true)
    expect(second?.url).toContain('entity_type=memory')
  })

  it('closes the stream while paused and reconnects on resume', async () => {
    window.history.replaceState(null, '', '/#/timeline')
    const eventSource = installEventSourceMock()
    installFetchStub([...connectionRoutes, capabilitiesRoute(true), activityRoute()])

    render(<App />)
    await screen.findByText('updated memory #901')
    const connected = await waitForStream(eventSource)

    await userEvent.click(screen.getByRole('button', { name: 'Pause live stream' }))
    await waitFor(() => expect(connected?.closed).toBe(true))
    expect(screen.getByText('Live stream paused')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Resume live stream' }))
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

  it('does not trigger catch-up GET on skipped seq numbers when a filter is active', async () => {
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
    expect(source.url).toContain('entity_type=memory')
    await act(async () => {
      source.dispatch('open')
      source.dispatch('activity', JSON.stringify({ ...liveEvent, seq: 10 }))
      source.dispatch('activity', JSON.stringify({ ...liveEvent, seq: 15, entity_id: 903 }))
    })

    await screen.findByText('created memory #903')
    expect(requests.filter((url) => url.pathname === '/api/v1/activity').length).toBe(2)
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
    installFetchStub([
      ...connectionRoutes,
      capabilitiesRoute(true),
      {
        match: '/api/v1/activity',
        handler: (request: { url: URL }) => {
          activityCalls += 1
          const afterResume = activityCalls > 2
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

    await userEvent.click(screen.getByRole('button', { name: 'Pause live stream' }))
    await userEvent.click(screen.getByRole('button', { name: 'Resume live stream' }))
    await waitFor(() => expect(screen.getByText('2 events')).toBeInTheDocument())
    await waitFor(() => expect(screen.getAllByText(/created memory #902/)).toHaveLength(1))
    expect(screen.queryByText('3 events')).not.toBeInTheDocument()
  })

  it('shows live events with reused seq numbers after stream reconnect', async () => {
    window.history.replaceState(null, '', '/#/timeline')
    const eventSource = installEventSourceMock()
    installFetchStub([...connectionRoutes, capabilitiesRoute(true), activityRoute([], 0)])

    render(<App />)
    await screen.findByText('No stored activity events are available.')
    const source = await waitForStream(eventSource)
    await act(async () => {
      source.dispatch('open')
      source.dispatch(
        'activity',
        JSON.stringify({ ...liveEvent, seq: 1, entity_id: 901, action: 'updated' }),
      )
      source.dispatch(
        'activity',
        JSON.stringify({ ...liveEvent, seq: 2, entity_id: 902, action: 'created' }),
      )
    })
    await screen.findByText('created memory #902')

    await act(async () => {
      source.dispatch('open')
      source.dispatch(
        'activity',
        JSON.stringify({ ...liveEvent, seq: 1, entity_id: 905, action: 'created' }),
      )
    })
    await screen.findByText('created memory #905')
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
    expect(screen.getByText('Reconnecting live stream')).toBeInTheDocument()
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
    expect(screen.getByText('Live stream unavailable')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Retry live stream' }))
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
