import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { listActivity } from '../api/client'
import type { ActivityEventRecord, ActivityStreamFrame, TimelineDisplayEvent } from '../api/types'
import { EmptyPanel, ErrorPanel } from '../components/Feedback'
import { type ActivityStreamStatus, useActivityStream } from '../hooks/useActivityStream'
import { useApiData } from '../hooks/useApiData'
import { featureState, useCapabilities } from '../hooks/useCapabilities'
import { pageItems } from '../lib/pagination'
import { PANEL_METRIC_CLASS } from './graph/panels'
export interface TimelinePanelQuery {
  page: number
  entityType: string | null
  action: string | null
}

import {
  ACTIONS,
  activityIdentityKey,
  EventRow,
  liveRowsAheadOfHistory,
  timelineEventKey,
} from './timeline/eventRow'

/** Default page size when the host does not fit rows to its height. */
const DEFAULT_pageSize = 20

type TimelineLiveOverlay = {
  rows: ActivityStreamFrame[]
  totalBoost: number
}

const emptyTimelineLiveOverlay = (): TimelineLiveOverlay => ({ rows: [], totalBoost: 0 })
const ENTITY_TYPES = [
  'memory',
  'project',
  'document',
  'code_artifact',
  'entity',
  'link',
  'entity_memory_link',
  'entity_relationship',
  'entity_project_link',
  'plan',
  'task',
  'criterion',
  'task_dependency',
  'file',
  'skill',
]
export interface ExternalTimelineStream {
  events: ActivityStreamFrame[]
  status: ActivityStreamStatus
  paused: boolean
  subscribeNonce: number
  gapNonce: number
  onTogglePaused: () => void
  onRetry: () => void
}

export { activityIdentityKey, liveRowsAheadOfHistory } from './timeline/eventRow'

export default function TimelineScreen({
  route,
  externalStream,
  hrefForQuery,
  onQueryChange,
  pageSize = DEFAULT_pageSize,
}: {
  route: TimelinePanelQuery
  externalStream?: ExternalTimelineStream
  hrefForQuery?: (query: TimelinePanelQuery) => string
  onQueryChange?: (query: TimelinePanelQuery) => void
  /** Rows fitting the host's allotted height; the panel never
   *  scrolls, so a shorter allotment reduces the page size. */
  pageSize?: number
}) {
  const capabilities = useCapabilities()
  const activityStreamFeature = featureState(capabilities.state, 'activity')
  const activityStreamEnabled = activityStreamFeature === 'enabled'

  const [ownPaused] = useState(false)
  const [pendingLiveCount, setPendingLiveCount] = useState(0)
  const [liveState, setLiveState] = useState<TimelineLiveOverlay>(emptyTimelineLiveOverlay)
  const [catchUp, setCatchUp] = useState<{ events: ActivityEventRecord[]; total: number } | null>(
    null,
  )
  const [streamRetryNonce, _setStreamRetryNonce] = useState(0)
  const catchUpAbortRef = useRef<AbortController | null>(null)

  const offset = (route.page - 1) * pageSize
  const query = useApiData(
    `timeline-${route.page}-${route.entityType ?? ''}-${route.action ?? ''}`,
    (signal) =>
      listActivity(
        {
          limit: pageSize,
          offset,
          entityType: route.entityType,
          action: route.action,
        },
        signal,
      ),
  )
  const apiEvents = query.state.status === 'ready' ? query.state.data.events : []
  const apiTotal = query.state.status === 'ready' ? query.state.data.total : 0
  const events = catchUp?.events ?? apiEvents
  const total = catchUp?.total ?? apiTotal

  const eventsRef = useRef(events)
  eventsRef.current = events
  const liveStateRef = useRef(liveState)
  liveStateRef.current = liveState
  const routeKeyRef = useRef('')
  routeKeyRef.current = `${route.page}|${route.entityType ?? ''}|${route.action ?? ''}`

  const applyPage1Refresh = useCallback(
    (data: { events: ActivityEventRecord[]; total: number }, routeKey: string) => {
      if (routeKeyRef.current !== routeKey) return
      const kept = liveRowsAheadOfHistory(liveStateRef.current.rows, data.events)
      setCatchUp({ events: data.events, total: data.total })
      setLiveState({ rows: kept, totalBoost: kept.length })
    },
    [],
  )

  const fetchPage1Snapshot = useCallback(
    (routeKey: string, signal?: AbortSignal) => {
      return listActivity(
        {
          limit: pageSize,
          offset: 0,
          entityType: route.entityType,
          action: route.action,
        },
        signal,
      ).then((data) => {
        applyPage1Refresh(data, routeKey)
      })
    },
    [applyPage1Refresh, route.entityType, route.action, pageSize],
  )

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset live overlay when route filters change
  useEffect(() => {
    catchUpAbortRef.current?.abort()
    catchUpAbortRef.current = null
    setPendingLiveCount(0)
    setLiveState(emptyTimelineLiveOverlay())
    setCatchUp(null)
  }, [route.page, route.entityType, route.action])

  const handleLiveEvent = useCallback(
    (event: ActivityStreamFrame) => {
      // The graph-owned stream is unfiltered (the canvas patches from
      // every event), so the panel applies its filters to live rows
      // itself; history rows arrive server-filtered already.
      if (route.entityType !== null && event.entity_type !== route.entityType) return
      if (route.action !== null && event.action !== route.action) return
      if (route.page !== 1) {
        setPendingLiveCount((count) => count + 1)
        return
      }
      const eventKey = activityIdentityKey(event)
      const historyKeys = new Set(eventsRef.current.map((row) => activityIdentityKey(row)))
      if (historyKeys.has(eventKey)) return
      setLiveState((prev) => {
        if (prev.rows.some((row) => activityIdentityKey(row) === eventKey)) return prev
        const rows = [event, ...prev.rows].slice(0, pageSize)
        return { rows, totalBoost: prev.totalBoost + 1 }
      })
    },
    [route.page, route.entityType, route.action, pageSize],
  )

  const handleGap = useCallback(() => {
    if (route.page !== 1) return
    const routeKey = routeKeyRef.current
    catchUpAbortRef.current?.abort()
    const controller = new AbortController()
    catchUpAbortRef.current = controller
    void fetchPage1Snapshot(routeKey, controller.signal).catch(() => {
      // Silent catch-up: keep the current list visible on failure.
    })
  }, [route.page, fetchPage1Snapshot])

  const handleSubscribe = useCallback(() => {
    if (route.page !== 1) return
    const routeKey = routeKeyRef.current
    catchUpAbortRef.current?.abort()
    const controller = new AbortController()
    catchUpAbortRef.current = controller
    void fetchPage1Snapshot(routeKey, controller.signal).catch(() => {
      // Keep current rows if subscribe refresh fails.
    })
  }, [route.page, fetchPage1Snapshot])

  useActivityStream({
    enabled:
      activityStreamEnabled && externalStream === undefined && query.state.status === 'ready',
    paused: ownPaused,
    entityType: route.entityType ?? undefined,
    action: route.action ?? undefined,
    retryNonce: streamRetryNonce,
    onEvent: handleLiveEvent,
    onGap: handleGap,
    onSubscribe: handleSubscribe,
  })

  // Shared-stream feeding: replay provider events the screen has not seen
  // through the same handler the owned socket uses (dedupe by seq there).
  const lastExternalSeqRef = useRef<number | null>(null)
  const externalEvents = externalStream?.events
  useEffect(() => {
    if (!externalEvents) return
    const fresh = externalEvents
      .filter(
        (frame) => lastExternalSeqRef.current === null || frame.seq > lastExternalSeqRef.current,
      )
      .sort((a, b) => a.seq - b.seq)
    for (const frame of fresh) {
      handleLiveEvent(frame)
      lastExternalSeqRef.current = frame.seq
    }
  }, [externalEvents, handleLiveEvent])

  const lastGapNonceRef = useRef(externalStream?.gapNonce ?? 0)
  const externalGapNonce = externalStream?.gapNonce
  useEffect(() => {
    if (externalGapNonce === undefined) return
    if (externalGapNonce !== lastGapNonceRef.current) {
      lastGapNonceRef.current = externalGapNonce
      handleGap()
    }
  }, [externalGapNonce, handleGap])

  const lastSubscribeNonceRef = useRef(externalStream?.subscribeNonce ?? 0)
  const externalSubscribeNonce = externalStream?.subscribeNonce
  useEffect(() => {
    if (externalSubscribeNonce === undefined) return
    if (externalSubscribeNonce !== lastSubscribeNonceRef.current) {
      lastSubscribeNonceRef.current = externalSubscribeNonce
      handleSubscribe()
    }
  }, [externalSubscribeNonce, handleSubscribe])

  const renderedEvents = useMemo((): TimelineDisplayEvent[] => {
    if (route.page !== 1) return events
    const historyKeys = new Set(events.map((item) => activityIdentityKey(item)))
    const extras = liveState.rows.filter((item) => !historyKeys.has(activityIdentityKey(item)))
    const merged: TimelineDisplayEvent[] = [...extras, ...events]
    return merged.length > pageSize ? merged.slice(0, pageSize) : merged
  }, [events, liveState.rows, route.page, pageSize])

  const renderedTotal = route.page === 1 ? total + liveState.totalBoost : total
  const totalPages = Math.max(1, Math.ceil(renderedTotal / pageSize))
  const pages = pageItems(route.page, totalPages)

  function queryHref(query: TimelinePanelQuery): string {
    return hrefForQuery ? hrefForQuery(query) : '#/graph'
  }

  function update(params: { entityType?: string | null; action?: string | null }) {
    const next: TimelinePanelQuery = {
      page: 1,
      entityType: params.entityType === undefined ? route.entityType : params.entityType,
      action: params.action === undefined ? route.action : params.action,
    }
    if (onQueryChange) {
      onQueryChange(next)
    } else if (hrefForQuery) {
      window.location.hash = hrefForQuery(next).replace(/^#/, '')
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col px-3 pb-2">
      <section className="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-0 py-2">
          <label htmlFor="timeline-entity-filter" className="sr-only">
            Entity type filter
          </label>
          <select
            id="timeline-entity-filter"
            aria-label="Entity type filter"
            value={route.entityType ?? ''}
            onChange={(event) => update({ entityType: event.target.value || null })}
            className="field max-w-[170px]"
          >
            <option value="">All entity types</option>
            {ENTITY_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
          <label htmlFor="timeline-action-filter" className="sr-only">
            Action filter
          </label>
          <select
            id="timeline-action-filter"
            aria-label="Action filter"
            value={route.action ?? ''}
            onChange={(event) => update({ action: event.target.value || null })}
            className="field max-w-[140px]"
          >
            <option value="">All actions</option>
            {ACTIONS.map((action) => (
              <option key={action} value={action}>
                {action}
              </option>
            ))}
          </select>
          <span className={`ml-auto ${PANEL_METRIC_CLASS}`}>
            {query.state.status === 'ready'
              ? `${renderedTotal.toLocaleString()} events`
              : 'Loading'}
          </span>
        </div>

        {pendingLiveCount > 0 && route.page > 1 && (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center gap-2 border-b border-line bg-canvas/60 px-0 py-2 text-[11px] text-ink"
          >
            <span>
              {pendingLiveCount} new live event{pendingLiveCount === 1 ? '' : 's'}
            </span>
            <a
              href={queryHref({
                page: 1,
                entityType: route.entityType,
                action: route.action,
              })}
              className="font-medium text-teal hover:underline"
            >
              Jump to page 1
            </a>
            <button
              type="button"
              className="text-muted underline decoration-dotted hover:text-ink"
              onClick={() => setPendingLiveCount(0)}
            >
              Dismiss
            </button>
          </div>
        )}

        {query.state.status === 'loading' && (
          <p className="p-4 text-[12px] text-muted">Loading activity history…</p>
        )}
        {query.state.status === 'error' && (
          <ErrorPanel
            title="Could not load activity history"
            message={query.state.message}
            onRetry={query.retry}
          />
        )}
        {query.state.status === 'ready' &&
          renderedEvents.length === 0 &&
          (total > 0 ? (
            <EmptyPanel title="No activity events on this page">
              <p>
                {route.page > totalPages
                  ? `Page ${route.page} is outside the available range (1–${totalPages}).`
                  : `Page ${route.page} returned no activity events.`}
              </p>
              <p className="mt-3 flex flex-wrap items-center justify-center gap-3">
                <a
                  href={queryHref({
                    page: 1,
                    entityType: route.entityType,
                    action: route.action,
                  })}
                  className="font-medium text-teal hover:underline"
                >
                  First page
                </a>
                <a
                  href={queryHref({
                    page: totalPages,
                    entityType: route.entityType,
                    action: route.action,
                  })}
                  className="font-medium text-teal hover:underline"
                >
                  Last page ({totalPages})
                </a>
                {(route.entityType !== null || route.action !== null) && (
                  <a
                    href={queryHref({ page: 1, entityType: null, action: null })}
                    className="font-medium text-teal hover:underline"
                  >
                    Clear filters
                  </a>
                )}
              </p>
            </EmptyPanel>
          ) : (
            <EmptyPanel title="No activity events">
              <p>
                {route.entityType !== null || route.action !== null
                  ? 'No stored events match the current filters.'
                  : 'No stored activity events are available.'}
              </p>
            </EmptyPanel>
          ))}
        {renderedEvents.length > 0 && (
          <ul aria-label="Activity events" className="min-h-0 flex-1 overflow-y-auto">
            {renderedEvents.map((event) => (
              <EventRow key={timelineEventKey(event)} event={event} />
            ))}
          </ul>
        )}

        {query.state.status === 'ready' && renderedEvents.length > 0 && (
          <div className="pagination-bar shrink-0">
            <p className={PANEL_METRIC_CLASS}>
              Page {route.page} of {totalPages}
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <nav aria-label="Timeline pages" className="page-nav">
                {pages.map((item, index) => {
                  const previous = pages[index - 1]
                  return item === 'gap' ? (
                    <span
                      key={`timeline-gap-after-${String(previous)}`}
                      className="page-gap"
                      aria-hidden="true"
                    >
                      …
                    </span>
                  ) : item === route.page ? (
                    <span key={item} className="page-current" aria-current="page">
                      {item}
                    </span>
                  ) : (
                    <a
                      key={item}
                      href={queryHref({
                        page: item,
                        entityType: route.entityType,
                        action: route.action,
                      })}
                      aria-label={`Page ${item}`}
                      className="page-link"
                    >
                      {item}
                    </a>
                  )
                })}
              </nav>
            </div>
          </div>
        )}
      </section>
      <p className="timeline-caption shrink-0 text-[10px] leading-relaxed text-muted">
        {activityStreamEnabled
          ? 'Timeline lists stored activity history and subscribes to the live activity stream on page 1. Snapshots describe the record at the time of the event.'
          : activityStreamFeature === 'disabled'
            ? 'Timeline reads persisted activity history only. Live streaming is unavailable on this backend. Snapshots describe the record at the time of the event.'
            : 'Timeline reads persisted activity history. Live streaming availability is unknown until capability discovery completes. Snapshots describe the record at the time of the event.'}
      </p>
    </div>
  )
}
