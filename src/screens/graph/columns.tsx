import { type RefObject, useEffect, useRef, useState } from 'react'
import type { GraphNodeRecord, GraphNodeType } from '../../api/types'
import { ArrowLeftIcon, ResetIcon } from '../../components/Icons'
import { type CapabilityState, featureState } from '../../hooks/useCapabilities'
import type { ConnectionState } from '../../hooks/useConnection'
import { asNumber, nodeNumber } from '../../lib/format'
import { EDGE_GROUP_ORDER, type EdgeGroupId } from '../../lib/graphEdges'
import { graphNodeHref } from '../../lib/graphNodeLinks'
import { nodeTypeLabel, parseGraphNodeId } from '../../lib/graphStyle'
import type { GraphNodeBudget, GraphRoute, PlansRoute } from '../../router'
import { navigate, pushNavigate } from '../../router'
import { EntityDetail } from '../EntitiesScreen'
import { PlanDetailPanel, TaskDetailPanel } from '../plans/panels'
import { SessionDetail } from '../SessionsScreen'
import TimelineScreen from '../TimelineScreen'
import { InViewStatus } from './canvas'
import type { summarizeGraphEdges } from './clusters'
import { focusedNodeTypeHandlers, GraphNodeTypeFilter } from './clusters'
import type { useFocusedGraph, useOverviewGraph } from './data'
import { NodeInspectorPanel } from './inspector'
import {
  BrowserPanel,
  EdgeGroupFilter,
  NodesInViewPanel,
  PanelShell,
  RelationshipTypes,
} from './panels'
import type { useMergedGraph, useNodeDetail } from './patching'
import {
  type ActivityStreamValue,
  clampStreamPct,
  columnWidthFloor,
  type GraphLayoutState,
  graphRouteHref,
  maxColumnWidth,
  type RecordCreatedHandler,
  STREAM_PCT_MAX,
  STREAM_PCT_MIN,
  useMobileLayout,
} from './state'

export const COLUMN_KEYBOARD_STEP = 20

/**
 * Edge resize handle for a pushing column, following the resource
 * panes' separator pattern: pointer drag plus arrow keys (20px,
 * Home/End), with the same aria naming. `direction` is the side the
 * column grows toward the canvas centre.
 */
export function ColumnResizeHandle({
  label,
  controlsId,
  width,
  direction,
  onWidth,
}: {
  label: string
  controlsId: string
  width: number
  direction: 'left' | 'right'
  onWidth: (width: number) => void
}) {
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null)
  const cleanupRef = useRef<(() => void) | null>(null)
  useEffect(() => () => cleanupRef.current?.(), [])
  const clamp = (value: number) => Math.min(Math.max(value, columnWidthFloor()), maxColumnWidth())
  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    cleanupRef.current?.()
    dragRef.current = { startX: event.clientX, startWidth: width }
    const stop = () => {
      dragRef.current = null
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      cleanupRef.current = null
    }
    const move = (pointerEvent: PointerEvent) => {
      const drag = dragRef.current
      if (!drag) return
      pointerEvent.preventDefault()
      const delta = pointerEvent.clientX - drag.startX
      onWidth(clamp(drag.startWidth + (direction === 'left' ? delta : -delta)))
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    cleanupRef.current = stop
  }
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    let next = width
    if (event.key === 'ArrowRight')
      next = width + (direction === 'left' ? COLUMN_KEYBOARD_STEP : -COLUMN_KEYBOARD_STEP)
    else if (event.key === 'ArrowLeft')
      next = width - (direction === 'left' ? COLUMN_KEYBOARD_STEP : -COLUMN_KEYBOARD_STEP)
    else if (event.key === 'Home') next = columnWidthFloor()
    else if (event.key === 'End') next = maxColumnWidth()
    else return
    event.preventDefault()
    onWidth(clamp(next))
  }
  const separatorProps = {
    role: 'separator' as const,
    'aria-label': label,
    'aria-orientation': 'vertical' as const,
    'aria-valuemin': columnWidthFloor(),
    'aria-valuemax': maxColumnWidth(),
    'aria-valuenow': Math.round(width),
    'aria-controls': controlsId,
    tabIndex: 0,
    onPointerDown,
    onKeyDown,
  }
  return (
    <div
      {...separatorProps}
      className={`absolute inset-y-0 z-10 hidden w-[9px] cursor-col-resize touch-none hover:bg-teal/30 focus-visible:outline-2 focus-visible:outline-teal-300 min-[1280px]:block ${
        direction === 'left' ? 'right-0' : 'left-0'
      }`}
    />
  )
}

export function LeftColumn({
  mirrored = false,
  layout,
  setLayout,
  leftView,
  browseCollection,
  onCloseBrowseCollection,
  onCloseDetail,
  onBackToPlan,
  onOpenBoardPlan,
  boardOpenPlanId,
  detailTitle,
  entitySummaries,
  sessionDetailActive,
  urlMismatch,
  urlCandidates,
  urlPending,
  urlDetailNodeId,
  route,
  capabilities,
  retryCapabilities,
  writesAdvertised,
  effectiveNode,
  focusFallbackNode,
  detail,
  refreshGraphData,
  planContextTask,
  onSelectNodeRequest,
  taskBackRef,
  onRecordCreated,
  onEntitySummaries,
  focusHrefFor,
  connection,
  scopedProjectId,
  onDockClickCapture,
  selectedPlanTask,
}: {
  mirrored?: boolean
  layout: GraphLayoutState
  setLayout: React.Dispatch<React.SetStateAction<GraphLayoutState>>
  leftView: 'browser' | 'detail'
  browseCollection: BrowserCollection | ''
  onCloseBrowseCollection: () => void
  onCloseDetail: () => void
  onBackToPlan: (planId: number, fromTaskId?: number) => void
  onOpenBoardPlan?: (planId: number) => void
  boardOpenPlanId?: number | null
  detailTitle: string
  entitySummaries: Map<number, import('../../api/types').EntitySummary>
  sessionDetailActive: boolean
  urlMismatch?: string | null
  urlCandidates?: { type: GraphNodeType; id: number; label: string; planId?: number }[] | null
  urlPending?: boolean
  urlDetailNodeId?: string | null
  route: GraphRoute
  capabilities: CapabilityState
  retryCapabilities: () => void
  writesAdvertised: boolean
  effectiveNode: GraphNodeRecord | null
  focusFallbackNode: GraphNodeRecord | null
  detail: ReturnType<typeof useNodeDetail>
  refreshGraphData: () => void
  planContextTask?: { planId: number; taskId: number } | null
  onSelectNodeRequest?: (type: GraphNodeType, id: number, label?: string) => void
  taskBackRef?: RefObject<(() => void) | null>
  onRecordCreated?: RecordCreatedHandler
  onEntitySummaries?: (summaries: Map<number, import('../../api/types').EntitySummary>) => void
  focusHrefFor: (node: GraphNodeRecord) => string | null
  connection: ConnectionState
  scopedProjectId: number | null
  onDockClickCapture: (event: React.MouseEvent) => void
  selectedPlanTask?: { planId: number | null; taskId: number | null }
}) {
  const isMobile = useMobileLayout()
  const urlParsed = urlDetailNodeId ? parseGraphNodeId(urlDetailNodeId) : null
  const richTaskId =
    effectiveNode?.type === 'task'
      ? nodeNumber(effectiveNode.id)
      : effectiveNode === null && route.focus?.type === 'task'
        ? route.focus.id
        : urlParsed?.type === 'task'
          ? urlParsed.id
          : null
  const richPlanId =
    effectiveNode?.type === 'plan'
      ? nodeNumber(effectiveNode.id)
      : effectiveNode === null && route.focus?.type === 'plan'
        ? route.focus.id
        : urlParsed?.type === 'plan'
          ? urlParsed.id
          : null
  // The task's plan comes from the task record / in-session plan
  // context, never from browserId (which now names the selected
  // record itself under the url surface model).
  const richTaskPlanId =
    richTaskId !== null
      ? (planContextTask?.planId ??
        (effectiveNode?.type === 'task' ? asNumber(effectiveNode.data.plan_id) : null) ??
        (route.focus?.type === 'plan' ? route.focus.id : null) ??
        route.planAnchorId)
      : null
  const richEntityId =
    effectiveNode?.type === 'entity'
      ? nodeNumber(effectiveNode.id)
      : effectiveNode === null && route.focus?.type === 'entity'
        ? route.focus.id
        : urlParsed?.type === 'entity'
          ? urlParsed.id
          : null

  return (
    <aside
      id="collections-column"
      aria-label="Collections dock"
      onClickCapture={onDockClickCapture}
      className={`absolute inset-y-0 z-20 flex min-h-0 shrink-0 flex-col border-line-dark bg-surface min-[1280px]:relative min-[1280px]:inset-y-auto ${mirrored ? 'right-0 border-l min-[1280px]:right-auto' : 'left-0 border-r min-[1280px]:left-auto'}`}
      style={{ width: isMobile ? '100vw' : `min(${layout.leftWidth}px, 94vw)` }}
    >
      {leftView === 'detail' ? (
        <PanelShell
          id="detail-surface"
          title={detailTitle}
          heading
          onClose={onCloseDetail}
          showClose={false}
          actions={(() => {
            // One neutral back/close glyph for every detail: it
            // returns to whatever is behind this detail (the plan
            // for a task, the browser for a plan or any record
            // opened over its browser) and closes the detail when
            // nothing is behind it. One glyph in one position, so
            // the interaction is uniform across record types; the
            // meaning comes from the state, not the control.
            const back =
              richTaskId !== null
                ? {
                    label: 'Back to plan',
                    onClick: () => {
                      if (taskBackRef?.current) taskBackRef.current()
                      else if (richTaskPlanId !== null) onBackToPlan(richTaskPlanId, richTaskId)
                      else onCloseDetail()
                    },
                  }
                : richPlanId !== null
                  ? { label: 'Back to plans browser', onClick: onCloseDetail }
                  : browseCollection !== ''
                    ? {
                        label: `Back to ${BROWSER_COLLECTION_LABELS[browseCollection]}`,
                        onClick: onCloseDetail,
                      }
                    : { label: 'Close detail', onClick: onCloseDetail }
            return (
              <button
                type="button"
                className="inline-flex h-6 w-6 items-center justify-center rounded border border-line-dark text-muted-dark hover:text-ink focus-visible:outline-2 focus-visible:outline-teal-300"
                aria-label={back.label}
                title={back.label}
                onClick={back.onClick}
              >
                <ArrowLeftIcon className="h-3.5 w-3.5" />
              </button>
            )
          })()}
          className="min-h-0 flex-1"
        >
          {urlCandidates && urlCandidates.length > 0 ? (
            <div className="px-4 py-3 text-[12px] leading-relaxed text-ink-soft">
              <p className="font-semibold text-ink">Which record did you mean?</p>
              <p className="mt-1">
                Id {route.browserId} is ambiguous in the current view. Pick the record to rewrite
                the link with its collection named:
              </p>
              <ul className="mt-2 space-y-1">
                {urlCandidates.map((candidate) => (
                  <li key={`${candidate.type}_${candidate.id}`}>
                    <button
                      type="button"
                      className="text-left font-medium text-teal hover:underline"
                      onClick={() =>
                        pushNavigate(
                          graphRouteHref(route, {
                            browser: browserTypeForNodeType(candidate.type),
                            browserId: candidate.id,
                            planAnchorId: candidate.planId ?? null,
                          }),
                        )
                      }
                    >
                      {candidate.label} ({nodeTypeLabel(candidate.type).toLowerCase()} #
                      {candidate.id})
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : urlMismatch ? (
            <div className="px-4 py-3 text-[12px] leading-relaxed text-ink-soft">
              <p className="font-semibold text-ink">
                {urlMismatch.startsWith('No record with id')
                  ? 'Record not found'
                  : 'Wrong record type'}
              </p>
              <p className="mt-1">{urlMismatch}</p>
            </div>
          ) : urlPending ? (
            <div className="px-4 py-3 text-[12px] leading-relaxed text-ink-soft">
              <p role="status">Resolving record…</p>
            </div>
          ) : sessionDetailActive && route.browserId !== null ? (
            <SessionDetail
              sessionId={route.browserId}
              canRead={featureState(capabilities, 'sessions') === 'enabled'}
              writesAdvertised={writesAdvertised}
            />
          ) : richTaskId !== null ? (
            <TaskDetailPanel
              taskId={richTaskId}
              planIdHint={richTaskPlanId}
              route={
                {
                  kind: 'plans',
                  page: route.page,
                  planId:
                    planContextTask?.planId ??
                    route.planAnchorId ??
                    (route.browser === 'plans' &&
                    route.browserId !== null &&
                    richTaskId !== null &&
                    route.browserId !== richTaskId
                      ? route.browserId
                      : null) ??
                    richTaskPlanId,
                  taskId: richTaskId,
                  projectId: route.projectId,
                  status: route.planStatus,
                  view: route.planView,
                } satisfies PlansRoute
              }
              canRead={featureState(capabilities, 'planning') !== 'disabled'}
              writesAdvertised={writesAdvertised}
              onSelectNodeRequest={onSelectNodeRequest}
              onBackToPlan={onBackToPlan}
              registerBack={(fn) => {
                if (taskBackRef) taskBackRef.current = fn
              }}
              focusHref={
                richTaskId !== null
                  ? focusHrefFor({ id: `task_${richTaskId}`, type: 'task', label: '', data: {} })
                  : null
              }
            />
          ) : richPlanId !== null ? (
            <PlanDetailPanel
              planId={richPlanId}
              route={
                {
                  kind: 'plans',
                  page: route.page,
                  planId: richPlanId,
                  taskId:
                    route.focus?.type === 'task'
                      ? route.focus.id
                      : planContextTask?.planId === richPlanId
                        ? planContextTask.taskId
                        : null,
                  projectId: route.projectId,
                  status: route.planStatus,
                  view: route.planView,
                } satisfies PlansRoute
              }
              capabilities={capabilities}
              retryCapabilities={retryCapabilities}
              writesAdvertised={writesAdvertised}
              onRecordCreated={onRecordCreated}
              onSelectNodeRequest={onSelectNodeRequest}
              onClose={onCloseDetail}
              onOpenBoard={onOpenBoardPlan}
              boardOpen={boardOpenPlanId === richPlanId}
              focusHref={
                richPlanId !== null
                  ? focusHrefFor({ id: `plan_${richPlanId}`, type: 'plan', label: '', data: {} })
                  : null
              }
            />
          ) : richEntityId !== null ? (
            <>
              <EntityDetail
                entityId={richEntityId}
                route={{
                  kind: 'entities',
                  entityId: richEntityId,
                  page: route.page,
                  entityType: route.entityType,
                  q: route.q,
                }}
                summaries={entitySummaries}
                writesAdvertised={writesAdvertised}
                onDeleted={onCloseDetail}
              />
              {(() => {
                const link = graphNodeHref(
                  effectiveNode ?? {
                    id: `entity_${richEntityId}`,
                    type: 'entity',
                    label: '',
                    data: {},
                  },
                )
                const focusHref = effectiveNode ? focusHrefFor(effectiveNode) : null
                return link || focusHref ? (
                  <div className="flex flex-wrap gap-2 border-t border-line p-3">
                    {link && (
                      <a href={link.href} className="btn-secondary">
                        {link.label}
                      </a>
                    )}
                    {focusHref && (
                      <a href={focusHref} className="btn-secondary">
                        Focus neighbourhood
                      </a>
                    )}
                  </div>
                ) : null
              })()}
            </>
          ) : effectiveNode !== null || focusFallbackNode !== null ? (
            <NodeInspectorPanel
              selectedNode={effectiveNode ?? focusFallbackNode}
              detailState={detail.state}
              onRetryDetail={refreshGraphData}
              resourceLink={graphNodeHref(effectiveNode ?? focusFallbackNode!)}
              selectedFocusHref={focusHrefFor(effectiveNode ?? focusFallbackNode!)}
              writesAdvertised={writesAdvertised}
              capabilities={capabilities}
            />
          ) : (
            <p className="p-4 text-[12px] text-muted-dark">Select a record to see its detail.</p>
          )}
        </PanelShell>
      ) : (
        browseCollection !== '' && (
          <PanelShell
            title={BROWSER_COLLECTION_LABELS[browseCollection]}
            ariaLabel="Browse collections"
            closeVariant={browseCollection === 'search' ? 'icon' : 'word'}
            onClose={onCloseBrowseCollection}
            className="min-h-0 flex-1"
          >
            <BrowserPanel
              key={browseCollection}
              collection={browseCollection}
              route={route}
              forgetfulVersion={connection.status === 'online' ? connection.forgetfulVersion : null}
              onRecordCreated={onRecordCreated}
              onSelectNodeRequest={onSelectNodeRequest}
              onEntitySummaries={onEntitySummaries}
              selectedPlanTask={selectedPlanTask}
              capabilities={capabilities}
              retryCapabilities={retryCapabilities}
              writesAdvertised={writesAdvertised}
              scopedProjectId={scopedProjectId}
            />
          </PanelShell>
        )
      )}
      <ColumnResizeHandle
        label="Resize collections column"
        controlsId="collections-column"
        width={layout.leftWidth}
        direction={mirrored ? 'right' : 'left'}
        onWidth={(width) => setLayout((current) => ({ ...current, leftWidth: width }))}
      />
    </aside>
  )
}

/** Chrome reserved inside the activity body (filters, pagination,
 *  caption, padding) when fitting rows to the allotted height. */
const ACTIVITY_CHROME_PX = 150
const ACTIVITY_ROW_PX = 30

/** Rows that fit a measured list height at the measured row height. */
export function fitActivityPageSize(listHeight: number, rowHeight: number): number {
  if (listHeight <= 0 || rowHeight <= 0) return 1
  return Math.max(1, Math.floor(listHeight / rowHeight))
}

export function RightColumn({
  mirrored = false,
  layout,
  setLayout,
  showInView,
  streamOpenEffective,
  route,
  stream,
  merge,
  effectiveId,
  selectNode,
  edgeSummary,
  isFocused,
  ov,
  fg,
  focusedBudget,
  focusedNextBudget,
  overviewNextBudget,
  connection,
  hiddenEdgeCount,
  onClearProjectFilter,
  onShowHiddenTypes,
  skippedEdges,
  browseNotice,
  focusedToggleEdgeGroup,
  capabilities,
  writesAdvertised,
  onCloseStreamPanel,
  onCloseInViewPanel,
}: {
  mirrored?: boolean
  layout: GraphLayoutState
  setLayout: React.Dispatch<React.SetStateAction<GraphLayoutState>>
  showInView: boolean
  streamOpenEffective?: boolean
  route: GraphRoute
  capabilities: CapabilityState
  writesAdvertised: boolean
  stream: ActivityStreamValue
  merge: ReturnType<typeof useMergedGraph>
  effectiveId: string | null
  selectNode: (id: string) => void
  edgeSummary: ReturnType<typeof summarizeGraphEdges>
  isFocused: boolean
  ov: ReturnType<typeof useOverviewGraph>
  fg: ReturnType<typeof useFocusedGraph>
  focusedBudget: GraphNodeBudget
  focusedNextBudget: GraphNodeBudget | null
  overviewNextBudget: GraphNodeBudget | null
  connection: ConnectionState
  hiddenEdgeCount: number | undefined
  onClearProjectFilter: () => void
  onShowHiddenTypes: () => void
  skippedEdges: number
  browseNotice?: string | null
  focusedToggleEdgeGroup: (group: EdgeGroupId, visible: boolean) => void
  // Panel closes go through the url toggles so the stream/inview
  // parameters leave the address instead of lingering behind.
  onCloseStreamPanel?: () => void
  onCloseInViewPanel?: () => void
}) {
  const isMobile = useMobileLayout()
  const focusedHandlers = focusedNodeTypeHandlers(route)
  const fitRef = useRef<HTMLDivElement | null>(null)
  const asideRef = useRef<HTMLElement | null>(null)
  const splitDragRef = useRef(false)
  const streamOpenNow = streamOpenEffective ?? layout.streamOpen
  const bothPanelsOpen = streamOpenNow && showInView
  const streamPct = clampStreamPct(layout.streamPct ?? 50)
  const setStreamPct = (pct: number) => {
    const next = clampStreamPct(pct)
    setLayout((current) => (current.streamPct === next ? current : { ...current, streamPct: next }))
  }
  const onSplitterPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    splitDragRef.current = true
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const onSplitterPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!splitDragRef.current || event.buttons !== 1) return
    const rect = asideRef.current?.getBoundingClientRect()
    if (!rect || rect.height === 0) return
    setStreamPct(((event.clientY - rect.top) / rect.height) * 100)
  }
  const onSplitterPointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    splitDragRef.current = false
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      // Already released.
    }
  }
  const onSplitterKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 10 : 2
    let next: number | null = null
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') next = streamPct + step
    else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') next = streamPct - step
    else if (event.key === 'Home') next = STREAM_PCT_MIN
    else if (event.key === 'End') next = STREAM_PCT_MAX
    else return
    event.preventDefault()
    setStreamPct(next)
  }
  const [activityPageSize, setActivityPageSize] = useState(20)
  // biome-ignore lint/correctness/useExhaustiveDependencies: the fit element only exists while the stream is open, so opening it must re-run the measure
  useEffect(() => {
    const el = fitRef.current
    if (el === null) return
    const measure = () => {
      // No measurable height yet (or no ResizeObserver): keep the
      // default page; fitting only ever shrinks from real numbers.
      if (el.clientHeight <= 0) return
      // Measure the list and its first row as rendered, so the fit
      // tracks the real chrome and row height instead of estimates;
      // the estimates below are only the pre-first-row fallback.
      // No cap: expanded alone, the stream uses the full height.
      const list = el.querySelector('ul[aria-label="Activity events"]')
      const rowHeight = list?.firstElementChild?.getBoundingClientRect().height ?? 0
      if (list !== null && list.clientHeight > 0 && rowHeight > 0) {
        setActivityPageSize(fitActivityPageSize(list.clientHeight, rowHeight))
        return
      }
      const fit = Math.floor((el.clientHeight - ACTIVITY_CHROME_PX) / ACTIVITY_ROW_PX)
      setActivityPageSize(Math.max(1, fit))
    }
    measure()
    if (typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [layout.streamOpen, streamOpenEffective])
  return (
    <aside
      ref={asideRef}
      id="status-column"
      aria-label="Status panels"
      className={`absolute inset-y-0 z-30 flex min-h-0 shrink-0 flex-col border-line-dark bg-surface min-[1280px]:relative min-[1280px]:inset-y-auto ${mirrored ? 'left-0 border-r min-[1280px]:left-auto' : 'right-0 border-l min-[1280px]:right-auto'}`}
      style={{ width: isMobile ? '100vw' : `min(${layout.rightWidth}px, 88vw)` }}
    >
      {streamOpenNow && (
        <div
          className="flex min-h-0 flex-col"
          style={bothPanelsOpen ? { flexBasis: `${streamPct}%`, flexShrink: 0 } : { flexGrow: 1 }}
        >
          <PanelShell
            id="activity-stream-panel"
            title="Activity Stream"
            ariaLabel="Activity stream"
            heading
            closeVariant="icon"
            className={`min-h-0 flex-1 ${showInView ? 'border-b border-line-dark' : ''}`}
            bodyClassName="min-h-0 flex-1 overflow-hidden"
            onClose={() => {
              if (onCloseStreamPanel) onCloseStreamPanel()
              else setLayout((current) => ({ ...current, streamOpen: false }))
              document.getElementById('toggle-stream-panel')?.focus()
            }}
          >
            <div ref={fitRef} className="h-full min-h-0">
              <TimelineScreen
                route={{
                  page: route.streamPage,
                  entityType: route.streamEntity,
                  action: route.streamAction,
                }}
                pageSize={activityPageSize}
                hrefForQuery={(query) =>
                  graphRouteHref(route, {
                    streamOpen: true,
                    streamPage: query.page,
                    streamEntity: query.entityType,
                    streamAction: query.action,
                  })
                }
                onQueryChange={(query) =>
                  navigate(
                    graphRouteHref(route, {
                      streamOpen: true,
                      streamPage: query.page,
                      streamEntity: query.entityType,
                      streamAction: query.action,
                    }),
                  )
                }
                externalStream={{
                  events: stream.events,
                  status: stream.status,
                  paused: stream.paused,
                  subscribeNonce: stream.subscribeNonce,
                  gapNonce: stream.gapNonce,
                  onTogglePaused: stream.togglePaused,
                  onRetry: stream.retry,
                }}
              />
            </div>
          </PanelShell>
        </div>
      )}
      {bothPanelsOpen && (
        <div className="relative shrink-0">
          <div
            {...{
              role: 'separator' as const,
              'aria-orientation': 'horizontal' as const,
              'aria-label': 'Resize activity and in-view panels',
              'aria-valuemin': STREAM_PCT_MIN,
              'aria-valuemax': STREAM_PCT_MAX,
              'aria-valuenow': Math.round(streamPct),
              'aria-valuetext': `${Math.round(streamPct)}% activity`,
              'aria-controls': 'status-column',
              tabIndex: 0,
              onPointerDown: onSplitterPointerDown,
              onPointerMove: onSplitterPointerMove,
              onPointerUp: onSplitterPointerEnd,
              onPointerCancel: onSplitterPointerEnd,
              onKeyDown: onSplitterKeyDown,
            }}
            className="group flex h-3 shrink-0 cursor-row-resize touch-none items-center justify-center focus-visible:outline-2 focus-visible:outline-teal-300"
          >
            <span className="h-1 w-10 rounded-full bg-line group-hover:bg-teal-300" />
          </div>
          <button
            type="button"
            className="absolute top-1/2 right-1 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-muted-dark hover:bg-surface-raised/60 hover:text-ink focus-visible:outline-2 focus-visible:outline-teal-300"
            aria-label="Reset panel split"
            title="Reset panel split"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => setStreamPct(50)}
          >
            <ResetIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {showInView && (
        <PanelShell
          id="in-this-view-panel"
          title="In this view"
          ariaLabel="In this view"
          closeVariant="icon"
          className="min-h-0 flex-1"
          bodyClassName="flex min-h-0 flex-1 flex-col px-3 pb-3"
          onClose={() => {
            if (onCloseInViewPanel) onCloseInViewPanel()
            else setLayout((current) => ({ ...current, inViewOpen: false }))
            document.querySelector<HTMLElement>('[aria-label="Toggle in this view panel"]')?.focus()
          }}
        >
          <NodesInViewPanel
            nodes={merge.mergedNodes}
            selectedId={effectiveId}
            onSelect={selectNode}
            hiddenEdgeCount={hiddenEdgeCount}
          />
          <div className="min-h-0 shrink overflow-y-auto border-t border-line-dark px-1 pt-1">
            <EdgeGroupFilter
              hidden={route.hiddenEdgeGroups}
              onToggle={isFocused ? focusedToggleEdgeGroup : ov.toggleEdgeGroup}
              onSetAllGroups={ov.setAllEdgeGroups}
              counts={edgeSummary.counts}
              displayTotal={
                isFocused
                  ? fg.graphState.status === 'ready'
                    ? fg.visibleEdges.length
                    : null
                  : ov.overviewState.status === 'ready'
                    ? merge.mergedEdges.length
                    : null
              }
            />
            <p className="mt-2 text-[10px] leading-relaxed text-muted-dark">
              Memory and Project are shown by default. The project filter applies to memories in the
              API; other types scope by returned links. Tasks require Plans when filtering by
              project.
            </p>
            <div className="mt-2 flex items-center gap-2 text-[11px] text-ink-soft">
              <label htmlFor="graph-obsolete-filter">Obsolete</label>
              <select
                id="graph-obsolete-filter"
                aria-label="Graph obsolete filter"
                className="field max-w-[170px]"
                value={route.graphObsolete ?? ''}
                onChange={(event) =>
                  navigate(
                    graphRouteHref(route, {
                      graphObsolete:
                        event.target.value === 'all' || event.target.value === 'only'
                          ? event.target.value
                          : null,
                    }),
                  )
                }
              >
                <option value="">Not obsolete</option>
                <option value="all">All</option>
                <option value="only">Obsolete only</option>
              </select>
            </div>
            <GraphNodeTypeFilter
              route={route}
              capabilities={capabilities}
              effectiveTypes={
                isFocused ? [...new Set(fg.nodes.map((node) => node.type))] : ov.effectiveTypes
              }
              onCoreVisible={isFocused ? focusedHandlers.onCoreVisible : ov.setCoreVisible}
              onToggleType={isFocused ? focusedHandlers.onToggleType : ov.toggleType}
              onSetAllTypes={ov.setAllTypes}
              displayTotal={
                isFocused
                  ? fg.graphState.status === 'ready'
                    ? fg.nodes.length
                    : null
                  : ov.overviewState.status === 'ready'
                    ? merge.mergedNodes.length
                    : null
              }
              counts={
                isFocused
                  ? Object.fromEntries(
                      [...new Set(fg.nodes.map((n) => n.type))].map((t) => [
                        t,
                        fg.nodes.filter((n) => n.type === t).length,
                      ]),
                    )
                  : ov.rawData?.collectionTotals !== null &&
                      ov.rawData?.collectionTotals !== undefined
                    ? Object.fromEntries(
                        ov.effectiveTypes.map((t) => [
                          t,
                          ov.rawData?.collectionTotals?.[t] ??
                            merge.mergedNodes.filter((n) => n.type === t).length,
                        ]),
                      )
                    : Object.fromEntries(
                        [...new Set(merge.mergedNodes.map((n) => n.type))].map((t) => [
                          t,
                          merge.mergedNodes.filter((n) => n.type === t).length,
                        ]),
                      )
              }
            />
            {merge.mergedEdges.length === 0 && (
              <p className="mt-1 text-[11px] text-muted-dark">
                {route.hiddenEdgeGroups.length >= EDGE_GROUP_ORDER.length
                  ? 'Every connection group is hidden. Show a group to see its connections.'
                  : 'No connections between the visible nodes.'}
              </p>
            )}
            <RelationshipTypes subtypes={edgeSummary.subtypes} />
          </div>
          <InViewStatus
            isFocused={isFocused}
            fg={fg}
            ov={ov}
            route={route}
            focusedBudget={focusedBudget}
            focusedNextBudget={focusedNextBudget}
            overviewNextBudget={overviewNextBudget}
            merge={merge}
            onClearProjectFilter={onClearProjectFilter}
            onShowHiddenTypes={onShowHiddenTypes}
            skippedEdges={skippedEdges}
            browseNotice={browseNotice}
          />
        </PanelShell>
      )}
      <ColumnResizeHandle
        label="Resize status column"
        controlsId="status-column"
        width={layout.rightWidth}
        direction={mirrored ? 'left' : 'right'}
        onWidth={(width) => setLayout((current) => ({ ...current, rightWidth: width }))}
      />
    </aside>
  )
}

export type BrowserCollection =
  | 'search'
  | 'memories'
  | 'projects'
  | 'documents'
  | 'code'
  | 'files'
  | 'skills'
  | 'entities'
  | 'plans'
  | 'sessions'

export const BROWSER_COLLECTION_LABELS: Record<BrowserCollection, string> = {
  search: 'Search',
  memories: 'Memories',
  projects: 'Projects',
  documents: 'Documents',
  code: 'Code',
  files: 'Files',
  skills: 'Skills',
  entities: 'Entities',
  plans: 'Plans',
  sessions: 'Sessions',
}

export const BROWSER_COLLECTIONS: readonly { type: BrowserCollection; label: string }[] = [
  { type: 'search', label: 'Search' },
  { type: 'memories', label: 'Memories' },
  { type: 'projects', label: 'Projects' },
  { type: 'documents', label: 'Documents' },
  { type: 'code', label: 'Code' },
  { type: 'files', label: 'Files' },
  { type: 'skills', label: 'Skills' },
  { type: 'entities', label: 'Entities' },
  { type: 'plans', label: 'Plans' },
  { type: 'sessions', label: 'Sessions' },
]

export function browserCollectionFromParam(value: string | null): BrowserCollection | '' {
  const found = BROWSER_COLLECTIONS.find((candidate) => candidate.type === value)
  return found ? found.type : ''
}

export function browserTypeForNodeType(type: GraphNodeType): BrowserCollection {
  switch (type) {
    case 'memory':
      return 'memories'
    case 'project':
      return 'projects'
    case 'document':
      return 'documents'
    case 'code_artifact':
      return 'code'
    case 'file':
      return 'files'
    case 'skill':
      return 'skills'
    case 'entity':
      return 'entities'
    case 'plan':
    case 'task':
      return 'plans'
  }
}

/**
 * The left browser hosts the existing per-type screens with their real
 * controls (filters, pagination, create/edit/delete flows and write
 * gating) instead of a parallel list implementation. The synthesized
 * route carries the graph's current scope: the focused record when the
 * deep link named one, the scoped project, and the memory query context.
 */
