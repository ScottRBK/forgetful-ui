import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type {
  ActivityStreamFrame,
  GraphNodeRecord,
  GraphNodeType,
  SubgraphEdge,
} from '../../api/types'
import { EmptyPanel, ErrorPanel } from '../../components/Feedback'
import { CompressIcon, EclipseModeIcon, StackModeIcon, XIcon } from '../../components/Icons'
import type { ActivityStreamStatus } from '../../hooks/useActivityStream'
import { type CapabilityState, featureState } from '../../hooks/useCapabilities'
import type { ConnectionState } from '../../hooks/useConnection'
import { nodeNumber } from '../../lib/format'
import { nodeFocusLabel, nodeTypeLabel } from '../../lib/graphStyle'
import type { GraphFocus, GraphLoadMode, GraphNodeBudget, GraphRoute } from '../../router'
import { memoriesHref, plansHref, primaryFocus, pushNavigate } from '../../router'
import { PlanBoardSection } from '../plans/board'
import {
  BoardBottomControls,
  BoardTopControls,
  CapabilityStatusChip,
  type focusGate,
} from './clusters'
import type { useFocusedGraph, useOverviewGraph } from './data'
import { PANEL_METRIC_CLASS } from './panels'
import type { useMergedGraph } from './patching'
import {
  budgetStepLabel,
  capNoticeText,
  clampBoardSplitPct,
  formatGraphCount,
  type GraphLayoutState,
  graphRouteHref,
  memoryQueryContext,
  sentenceCase,
} from './state'

export const GraphCanvas = lazy(() => import('../../components/GraphCanvas'))

// Every outgoing link carries the full memory filter context, so returning to the
// list never silently changes the request it makes.

export function GraphCanvasPanel({
  nodes,
  edges,
  selectedId,
  onSelect,
  centerId,
  onSkippedEdges,
  theme,
  loading = false,
  depth,
  accessHighlightId = null,
  annotationsHidden = false,
  onNodeFocusGesture,
}: {
  nodes: GraphNodeRecord[]
  edges: SubgraphEdge[]
  selectedId: string | null
  onSelect: (id: string) => void
  centerId?: string
  onSkippedEdges?: (count: number) => void
  theme?: 'light' | 'dark'
  loading?: boolean
  depth?: number
  accessHighlightId?: string | null
  annotationsHidden?: boolean
  onNodeFocusGesture?: (id: string, gesture: 'focus' | 'queue') => void
}) {
  return (
    <div
      className="absolute inset-0"
      aria-busy={loading || undefined}
      data-hide-annotations={annotationsHidden || undefined}
    >
      <Suspense
        fallback={
          <div
            className="flex h-full items-center justify-center bg-surface text-[12px] text-ink-soft"
            aria-busy="true"
          >
            Loading graph library…
          </div>
        }
      >
        <GraphCanvas
          nodes={nodes}
          edges={edges}
          selectedId={selectedId}
          centerId={centerId ?? null}
          onSelect={onSelect}
          onSkippedEdges={onSkippedEdges}
          theme={theme}
          loading={loading}
          depth={depth}
          accessHighlightId={accessHighlightId}
          hideAnnotations={annotationsHidden}
          onNodeFocusGesture={onNodeFocusGesture}
        />
      </Suspense>
      {loading && (
        <div
          className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center"
          aria-hidden="true"
        >
          <div className="flex items-center gap-2">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="h-2.5 w-2.5 animate-pulse rounded-full bg-teal-300/80"
                style={{ animationDelay: `${i * 180}ms` }}
              />
            ))}
          </div>
          <span className="sr-only" role="status">
            Loading graph
          </span>
        </div>
      )}
    </div>
  )
}

/**
 * The selected record's existing write editor, hosted in the inspector
 * instead of linking out to its screen. Only rendered when write mode is
 * on and the detail fetch returned the record; deletes and the long
 * tail stay on the resource link below.
 */

export function UnavailableFocusPanel({
  type,
  route,
  waiting,
  onRetry,
}: {
  type: GraphNodeType
  route: GraphRoute
  waiting: boolean
  onRetry: () => void
}) {
  const label = nodeTypeLabel(type).toLowerCase()
  return (
    <div className="p-4 sm:p-6">
      <div className="max-w-xl rounded-md border border-line-dark bg-surface-raised p-5">
        <p className="text-[13px] font-semibold text-ink">
          {waiting
            ? `Checking whether ${label} graphs are available`
            : `${nodeTypeLabel(type)} graph is not available on this instance`}
        </p>
        <p className="mt-2 text-[12px] leading-relaxed text-ink-soft">
          {waiting
            ? 'Capability discovery has not answered yet, so the graph has not been requested. This panel updates as soon as it does.'
            : `This instance reports that ${label} support is disabled, so no graph request was made. Open a node of another type, or check again once the feature is enabled.`}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <a href={graphRouteHref(route, { focus: null })} className="btn-secondary">
            Overview
          </a>
          <button type="button" className="btn-secondary" onClick={onRetry} disabled={waiting}>
            Check again
          </button>
        </div>
      </div>
    </div>
  )
}

export function GraphCentreOverlay({
  isFocused,
  focus,
  gate,
  fg,
  ov,
  route,
  retryCapabilities,
  refreshGraphData,
}: {
  isFocused: boolean
  focus: GraphFocus | null
  gate: ReturnType<typeof focusGate>
  fg: ReturnType<typeof useFocusedGraph>
  ov: ReturnType<typeof useOverviewGraph>
  route: GraphRoute
  retryCapabilities: () => void
  refreshGraphData: () => void
}) {
  const hasPanel =
    isFocused && focus !== null
      ? gate !== 'open' || fg.graphState.status === 'missing' || fg.graphState.status === 'error'
      : ov.overviewState.status === 'error' ||
        (ov.overviewState.status === 'ready' && ov.display.nodes.length === 0)
  // No panel to show: render nothing rather than an empty layer
  // over the canvas (it would swallow clicks meant for the board).
  if (!hasPanel) return null
  return (
    <div className="on-dark absolute inset-0 z-10 flex items-center justify-center overflow-y-auto p-4">
      <div className="w-full max-w-md">
        {isFocused && focus !== null ? (
          <>
            {gate !== 'open' && (
              <UnavailableFocusPanel
                type={focus.type}
                route={route}
                waiting={gate === 'waiting'}
                onRetry={retryCapabilities}
              />
            )}
            {fg.graphState.status === 'missing' && (
              <div className="rounded-md border border-copper/25 bg-copper-soft/60 p-5">
                <p className="text-[13px] font-semibold text-copper">
                  {nodeTypeLabel(focus.type)} not found
                </p>
                <p className="mt-1 text-[12px] text-ink-soft">
                  {sentenceCase(nodeFocusLabel(focus.type, focus.id))} is unavailable, so no graph
                  can be loaded.
                </p>
                <a
                  href={memoriesHref({
                    page: route.page,
                    projectId: route.projectId,
                    ...memoryQueryContext(route),
                  })}
                  className="mt-3 inline-block text-[12px] font-medium text-teal"
                >
                  Return to memories
                </a>
              </div>
            )}
            {fg.graphState.status === 'error' && (
              <ErrorPanel
                title="Could not load graph"
                message={fg.graphState.message}
                onRetry={refreshGraphData}
              />
            )}
          </>
        ) : (
          <>
            {ov.overviewState.status === 'error' && (
              <ErrorPanel
                title="Could not finish loading overview"
                message={`${ov.overviewState.message} Loaded ${ov.overviewState.loadedMemories} of ${
                  ov.overviewState.totalMemories ?? '…'
                } memories before the failure.`}
                onRetry={ov.refreshGraphData}
              />
            )}
            {ov.overviewState.status === 'ready' &&
              (ov.visibilityEmpty ? (
                <EmptyPanel title="No visible nodes">
                  <p>
                    The loaded records are hidden by the current Memory/Project visibility settings.
                    Restore a node type to show them again.
                  </p>
                </EmptyPanel>
              ) : (
                <EmptyPanel title="No graph records">
                  <p>No memories or projects match this overview filter.</p>
                </EmptyPanel>
              ))}
          </>
        )}
      </div>
    </div>
  )
}

export function InViewStatus({
  isFocused,
  fg,
  ov,
  route,
  focusedBudget,
  focusedNextBudget,
  overviewNextBudget,
  merge,
  onClearProjectFilter,
  onShowHiddenTypes,
  skippedEdges,
  browseNotice = null,
}: {
  isFocused: boolean
  fg: ReturnType<typeof useFocusedGraph>
  ov: ReturnType<typeof useOverviewGraph>
  route: GraphRoute
  focusedBudget: GraphNodeBudget
  focusedNextBudget: GraphNodeBudget | null
  overviewNextBudget: GraphNodeBudget | null
  merge: ReturnType<typeof useMergedGraph>
  onClearProjectFilter: () => void
  onShowHiddenTypes: () => void
  skippedEdges: number
  browseNotice?: string | null
}) {
  return (
    <div className="shrink-0 border-t border-line-dark px-1 pt-2">
      {(() => {
        // Only server-known facts stay here (sampled/truncated/budget-stop
        // and unavailable types). Per-type totals live on the node-type
        // options, the node total beside the budget control, the edge
        // count beside Cross-page, and write availability is carried by
        // the write-mode notice — the old one-line workspace status that
        // repeated all of those is deleted.
        const parts: Array<{ id: string; node: React.ReactNode }> = []
        if (isFocused) {
          if (fg.graphState.status === 'ready' && fg.graphState.data.meta.truncated) {
            parts.push({
              id: 'focused-truncated',
              node: (
                <>
                  truncated at the node limit (
                  {focusedBudget === 'all'
                    ? 'an unlimited budget'
                    : `a budget of ${formatGraphCount(focusedBudget)}`}
                  ) — full neighbourhood size unknown
                  {focusedBudget === 'all' && '; the server still capped this view'}
                  {focusedNextBudget === null ? (
                    '. No larger budget is available to request.'
                  ) : (
                    <>
                      {' '}
                      <a
                        href={graphRouteHref(route, { budget: focusedNextBudget })}
                        className="font-medium text-teal underline"
                      >
                        {focusedNextBudget === 'all'
                          ? 'Load unlimited nodes'
                          : `Raise node budget to ${budgetStepLabel(focusedNextBudget)}`}
                      </a>
                    </>
                  )}
                </>
              ),
            })
          }
        } else if (ov.overviewState.status === 'ready') {
          if (ov.rawData?.compactFallback) {
            parts.push({
              id: 'compact-fallback',
              node: 'compact projection unavailable from this server; loaded with the paginated walk',
            })
          }
          if (ov.sampled) {
            parts.push({
              id: 'sampled',
              node: `not complete — sampled view (showing ${merge.mergedNodes.length} of ${ov.rawData?.nodesTotal !== null && ov.rawData?.nodesTotal !== undefined ? formatGraphCount(ov.rawData.nodesTotal) : 'unknown'} nodes; use Load more below to widen the cap)`,
            })
          }
          if (ov.rawData?.stoppedByBudget && ov.rawData.memoryBudget !== null) {
            parts.push({
              id: 'budget-stopped',
              node: (
                <>
                  paging stopped at the {formatGraphCount(ov.rawData.memoryBudget)} node budget
                  {overviewNextBudget !== null && (
                    <>
                      {' '}
                      <a
                        href={graphRouteHref(route, { budget: overviewNextBudget })}
                        className="font-medium text-teal underline"
                      >
                        {overviewNextBudget === 'all'
                          ? 'Load all memories'
                          : `Raise node budget to ${budgetStepLabel(overviewNextBudget)}`}
                      </a>
                    </>
                  )}
                </>
              ),
            })
          }
          if (
            ov.rawData?.collectionTotals === null &&
            ov.effectiveTypes.some((t) => t !== 'memory')
          ) {
            parts.push({ id: 'totals-unknown', node: 'per-collection totals unknown' })
          }
          if (ov.shownTruncatedCollections.length > 0) {
            parts.push({
              id: 'capped-collections',
              node: capNoticeText(ov.shownTruncatedCollections),
            })
          }
          if (ov.unavailableSelectedTypes.length > 0) {
            parts.push({
              id: 'unavailable-types',
              node: 'Some selected node types are unavailable or need Plans and were not requested',
            })
          }
          if (!route.crossPageEdges) {
            parts.push({ id: 'cross-page-off', node: 'cross-page links are off' })
          }
        }
        if (parts.length === 0) return null
        return (
          <p className={PANEL_METRIC_CLASS}>
            {parts.map((part, i) => (
              <span key={part.id}>
                {i > 0 && ' · '}
                {part.node}
              </span>
            ))}
          </p>
        )
      })()}
      <dl className="mt-1 space-y-0.5 text-[10px] leading-relaxed text-muted-dark">
        {!isFocused && ov.hasMore && (
          <div className="flex gap-1">
            <dt className="shrink-0 font-medium text-ink-soft">More memories</dt>
            <dd>
              <button
                type="button"
                className="font-medium underline"
                disabled={ov.loadMorePending}
                onClick={() => ov.loadMore()}
                aria-label="Load more memories"
              >
                {ov.loadMorePending ? 'Loading more…' : 'Load more'}
              </button>
            </dd>
          </div>
        )}
        {!isFocused && ov.loadMoreError !== null && (
          <div className="flex gap-1">
            <dt className="shrink-0 font-medium text-ink-soft">Load more failed</dt>
            <dd>
              {ov.loadMoreError}{' '}
              <button type="button" className="font-medium underline" onClick={() => ov.loadMore()}>
                Retry
              </button>
            </dd>
          </div>
        )}
        {browseNotice !== null && (
          <div className="flex gap-1">
            <dt className="shrink-0 font-medium text-ink-soft">Outside this view</dt>
            <dd>
              {browseNotice} is not in the current view — clear a filter or widen scope to see it.
            </dd>
          </div>
        )}
        {skippedEdges > 0 && (
          <div className="flex gap-1">
            <dt className="shrink-0 font-medium text-ink-soft">Outside this view</dt>
            <dd>
              {skippedEdges} {skippedEdges === 1 ? 'connection' : 'connections'} to records outside
              this view were not drawn
            </dd>
          </div>
        )}
        {merge.leftOutCount > 0 && (
          <div className="flex gap-1">
            <dt className="shrink-0 font-medium text-ink-soft">Left out</dt>
            <dd>
              {merge.leftOutCount} new {merge.leftOutCount === 1 ? 'record' : 'records'} (budget
              full)
            </dd>
          </div>
        )}
      </dl>
      {(merge.leftOutCount > 0 ||
        route.projectId !== null ||
        (!isFocused && route.hiddenNodeTypes.length > 0)) && (
        <p className="mt-1 flex flex-wrap gap-1.5">
          {route.projectId !== null && (
            <button type="button" className="btn-dark px-2" onClick={onClearProjectFilter}>
              Clear project filter
            </button>
          )}
          {!isFocused && route.hiddenNodeTypes.length > 0 && (
            <button type="button" className="btn-dark px-2" onClick={onShowHiddenTypes}>
              Show hidden types
            </button>
          )}
        </p>
      )}
    </div>
  )
}

/**
 * The canvas section: board controls painted on the surface (top
 * edge + bottom-right status stack), the canvas itself or its
 * centre overlay, the capability chip at bottom-left, and the
 * out-of-scope notice. No bar container anywhere.
 */

function TaskBoardSurface({
  planId,
  route,
  capabilities,
  writesAdvertised,
  selectedTaskId,
  onCloseBoard,
  onSelectTask,
  liveFrames,
  boardMode = 'eclipse',
  boardSizePct = 50,
  onBoardSizeChange,
  boardDetailLabel,
  onShowBoardDetail,
  onNewTask,
}: {
  planId: number
  route: GraphRoute
  capabilities: CapabilityState
  writesAdvertised: boolean
  selectedTaskId: number | null
  onCloseBoard?: () => void
  onSelectTask?: (taskId: number) => void
  // Latest mutation-frame batch for this board's plan; the board
  // patches its task summaries from the payloads (no polling).
  liveFrames?: readonly ActivityStreamFrame[]
  boardMode?: 'eclipse' | 'stacked'
  boardSizePct?: number
  onBoardSizeChange?: (pct: number) => void
  boardDetailLabel?: string | null
  onShowBoardDetail?: () => void
  onNewTask?: () => void
}) {
  const stageRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    stageRef.current?.focus({ preventScroll: true })
  }, [])
  const stageRoute = {
    kind: 'plans' as const,
    page: route.page,
    planId,
    taskId: selectedTaskId,
    projectId: route.projectId,
    status: route.planStatus,
    view: route.planView,
  }
  const viewHref = (view: 'board' | 'deps') =>
    plansHref({
      planId,
      taskId: null,
      page: route.page,
      projectId: route.projectId,
      status: route.planStatus,
      view,
    })
  const stacked = boardMode === 'stacked'
  return (
    <div
      ref={stageRef}
      tabIndex={-1}
      data-plan-stage
      data-board-mode={boardMode}
      id="task-board-surface"
      style={stacked ? { height: `${boardSizePct}%` } : undefined}
      className={
        stacked
          ? 'relative flex shrink-0 flex-col overflow-hidden border-t border-line-dark bg-canvas p-4 outline-none'
          : 'absolute inset-0 flex flex-col overflow-hidden bg-canvas p-4 outline-none'
      }
    >
      <div className="mb-3 flex shrink-0 flex-wrap items-center gap-2">
        <fieldset className="inline-flex overflow-hidden rounded border border-line-dark p-0">
          <legend className="sr-only">Plan view</legend>
          <a
            href={viewHref('board')}
            data-plan-view="board"
            aria-current={route.planView === 'board' ? 'true' : undefined}
            className={`px-3 py-1.5 text-[11px] font-medium ${
              route.planView === 'board'
                ? 'bg-teal-soft text-teal-ink'
                : 'text-ink-soft hover:text-ink'
            }`}
          >
            Board
          </a>
          <a
            href={viewHref('deps')}
            data-plan-view="deps"
            aria-current={route.planView === 'deps' ? 'true' : undefined}
            className={`border-l border-line-dark px-3 py-1.5 text-[11px] font-medium ${
              route.planView === 'deps'
                ? 'bg-teal-soft text-teal-ink'
                : 'text-ink-soft hover:text-ink'
            }`}
          >
            Dependencies
          </a>
        </fieldset>
        <button
          type="button"
          aria-pressed={stacked}
          aria-label="Toggle board display mode"
          title={stacked ? 'Show board eclipsing graph' : 'Show board stacked under graph'}
          onClick={() =>
            pushNavigate(graphRouteHref(route, { boardMode: stacked ? 'eclipse' : 'stacked' }))
          }
          className="inline-flex h-7 w-9 items-center justify-center rounded border border-line-dark text-ink-soft hover:text-ink focus-visible:outline-2 focus-visible:outline-teal-300"
        >
          {stacked ? (
            <EclipseModeIcon className="h-4 w-4" />
          ) : (
            <StackModeIcon className="h-4 w-4" />
          )}
        </button>
        {boardDetailLabel && (
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-full bg-surface-raised px-2.5 py-1 text-[11px] font-medium whitespace-nowrap text-ink-soft shadow-sm hover:text-ink focus-visible:outline-2 focus-visible:outline-teal-300"
            onClick={onShowBoardDetail}
          >
            {boardDetailLabel}
          </button>
        )}
        <button
          type="button"
          className="btn-secondary ml-auto inline-flex items-center gap-1.5"
          aria-label="Close task board"
          title="Close task board"
          onClick={() => onCloseBoard?.()}
        >
          <CompressIcon className="h-3.5 w-3.5" />
        </button>
      </div>
      <PlanBoardSection
        route={stageRoute}
        planId={planId}
        canRead={featureState(capabilities, 'planning') !== 'disabled'}
        writesAdvertised={writesAdvertised}
        onSelectTask={onSelectTask}
        liveFrames={liveFrames}
        onNewTask={onNewTask}
      />
    </div>
  )
}

export function GraphBoardSection({
  isFocused,
  focus,
  fg,
  ov,
  route,
  gate,
  overviewHref,
  onBudgetChange,
  onCrossPageEdgesChange,
  resetLayout,
  refreshGraphData,
  theme,
  onToggleTheme,
  showCanvas,
  graphLoading,
  merge,
  effectiveId,
  selectNode,
  onSkippedEdges,
  layout,
  setLayout,
  connection,
  onToggleStream,
  onToggleStreamPanel,
  effectiveStreamOpen,
  effectiveInViewOpen,
  sheetCovering,
  titleCovered,
  boardPlanId,
  boardMode,
  boardFrames,
  boardDetailLabel,
  onShowBoardDetail,
  onNewTask,
  accessHighlightId = null,
  focuses = [],
  pendingFocuses = [],
  onRemoveFocus,
  onNodeFocusGesture,
  onLoadModeChange,
  onBatchSizeChange,
  focusDetailLabel,
  onShowFocusDetail,
  onStageSelectTask,
  writesAdvertised,
  onCloseBoard,
  onToggleInView,
  streamStatus,
  streamPaused,
  capabilities,
  disabledFeatures,
  retryCapabilities,
  effectiveNode,
  sessionInspectorActive,
  mirrored = false,
  browseNotice,
  onDismissNotice,
  onClearProjectFilter,
}: {
  isFocused: boolean
  focus: GraphFocus | null
  fg: ReturnType<typeof useFocusedGraph>
  ov: ReturnType<typeof useOverviewGraph>
  route: GraphRoute
  gate: ReturnType<typeof focusGate>
  overviewHref: string
  onBudgetChange: (next: GraphNodeBudget | string | null) => void
  onCrossPageEdgesChange: (enabled: boolean) => void
  resetLayout: () => void
  refreshGraphData: () => void
  theme?: 'light' | 'dark'
  onToggleTheme?: () => void
  showCanvas: boolean
  graphLoading: boolean
  merge: ReturnType<typeof useMergedGraph>
  effectiveId: string | null
  selectNode: (id: string) => void
  onSkippedEdges: (count: number) => void
  layout: GraphLayoutState
  setLayout: React.Dispatch<React.SetStateAction<GraphLayoutState>>
  connection: ConnectionState
  onToggleStream: () => void
  onToggleStreamPanel: () => void
  effectiveStreamOpen?: boolean
  effectiveInViewOpen?: boolean
  sheetCovering?: boolean
  titleCovered?: boolean
  boardPlanId?: number | null
  boardMode?: 'eclipse' | 'stacked'
  boardFrames?: readonly ActivityStreamFrame[]
  boardDetailLabel?: string | null
  onShowBoardDetail?: () => void
  onNewTask?: () => void
  accessHighlightId?: string | null
  /** The focused anchor set; `focus` is its primary (or gated) anchor. */
  focuses?: GraphFocus[]
  /** Shift-queued anchors awaiting the Shift release commit. */
  pendingFocuses?: GraphFocus[]
  onRemoveFocus?: (focus: GraphFocus) => void
  onNodeFocusGesture?: (id: string, gesture: 'focus' | 'queue') => void
  onLoadModeChange?: (mode: GraphLoadMode) => void
  onBatchSizeChange?: (batchSize: number) => void
  focusDetailLabel?: string | null
  onShowFocusDetail?: () => void
  onStageSelectTask?: (taskId: number) => void
  writesAdvertised?: boolean
  onCloseBoard?: () => void
  onToggleInView?: () => void
  streamStatus: ActivityStreamStatus | null
  streamPaused: boolean
  capabilities: CapabilityState
  disabledFeatures: string[]
  retryCapabilities: () => void
  effectiveNode: GraphNodeRecord | null
  sessionInspectorActive: boolean
  mirrored?: boolean
  browseNotice: string | null
  onDismissNotice: () => void
  onClearProjectFilter: () => void
}) {
  // Stacked board's share of the canvas column height, persisted
  // in the graph layout (so the canvas reset restores 50% with
  // every other column measure).
  const boardSizePct = layout.boardSplitPct ?? 50
  const setBoardSizePct = (pct: number) =>
    setLayout((current) => ({ ...current, boardSplitPct: clampBoardSplitPct(pct) }))
  const onBoardSplitPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    const section = event.currentTarget.closest('section')
    const containerHeight = section?.getBoundingClientRect().height || window.innerHeight
    const startY = event.clientY
    const startPct = boardSizePct
    const move = (pointerEvent: PointerEvent) => {
      pointerEvent.preventDefault()
      setBoardSizePct(startPct - ((pointerEvent.clientY - startY) / containerHeight) * 100)
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
  }
  const onBoardSplitKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    let next = boardSizePct
    if (event.key === 'ArrowDown') next = boardSizePct - 2
    else if (event.key === 'ArrowUp') next = boardSizePct + 2
    else if (event.key === 'PageDown') next = boardSizePct - 10
    else if (event.key === 'PageUp') next = boardSizePct + 10
    else if (event.key === 'Home') next = 20
    else if (event.key === 'End') next = 85
    else return
    event.preventDefault()
    setBoardSizePct(next)
  }
  const boardSplitProps = {
    role: 'separator' as const,
    'aria-orientation': 'horizontal' as const,
    'aria-label': 'Resize board',
    'aria-controls': 'task-board-surface',
    'aria-valuemin': 20,
    'aria-valuemax': 85,
    'aria-valuenow': Math.round(boardSizePct),
    'aria-valuetext': `${Math.round(boardSizePct)}% board`,
    tabIndex: 0,
    onPointerDown: onBoardSplitPointerDown,
    onKeyDown: onBoardSplitKeyDown,
  }
  const resolvedBoardMode = boardMode ?? route.boardMode
  const boardEclipsed =
    boardPlanId !== null && boardPlanId !== undefined && resolvedBoardMode !== 'stacked'
  const primary = primaryFocus(route)
  return (
    <section aria-label="Graph canvas" className="relative flex min-h-0 flex-1 flex-col">
      <div className="relative min-h-0 flex-1">
        {!sheetCovering && (
          <div
            data-eclipsed-topbar={boardEclipsed || undefined}
            className={boardEclipsed ? 'hidden' : undefined}
            style={boardEclipsed ? { display: 'none' } : undefined}
          >
            <BoardTopControls
              onLoadModeChange={onLoadModeChange}
              onBatchSizeChange={onBatchSizeChange}
              titleCovered={titleCovered}
              focusDetailLabel={focusDetailLabel}
              onShowFocusDetail={onShowFocusDetail}
              isFocused={isFocused}
              focus={focus}
              focuses={focuses}
              fg={fg}
              route={route}
              gate={gate}
              overviewHref={overviewHref}
              onBudgetChange={onBudgetChange}
              onCrossPageEdgesChange={onCrossPageEdgesChange}
              resetLayout={resetLayout}
              refreshGraphData={refreshGraphData}
              theme={theme}
              onToggleTheme={onToggleTheme}
              loadLocked={graphLoading}
              streamOpen={effectiveStreamOpen ?? layout.streamOpen}
              inViewOpen={effectiveInViewOpen}
              onToggleStreamPanel={onToggleStreamPanel}
              onToggleInView={onToggleInView}
            />
          </div>
        )}
        {showCanvas ? (
          <div
            className={
              boardEclipsed ? 'invisible absolute inset-0 pointer-events-none' : 'absolute inset-0'
            }
          >
            <GraphCanvasPanel
              nodes={merge.mergedNodes}
              edges={merge.mergedEdges}
              selectedId={effectiveId}
              onSelect={selectNode}
              centerId={isFocused ? fg.centerId : undefined}
              onSkippedEdges={onSkippedEdges}
              theme={theme}
              loading={graphLoading}
              accessHighlightId={accessHighlightId}
              annotationsHidden={boardEclipsed}
              onNodeFocusGesture={onNodeFocusGesture}
              depth={route.depth}
            />
          </div>
        ) : boardPlanId === null || boardPlanId === undefined ? (
          <GraphCentreOverlay
            isFocused={isFocused}
            focus={focus}
            gate={gate}
            fg={fg}
            ov={ov}
            route={route}
            retryCapabilities={retryCapabilities}
            refreshGraphData={refreshGraphData}
          />
        ) : null}
        <BoardBottomControls
          mirrored={mirrored}
          connection={connection}
          onToggleStream={onToggleStream}
          streamStatus={streamStatus}
          streamPaused={streamPaused}
        />
        {!boardEclipsed && (
          <div
            className={`absolute bottom-3 z-10 flex flex-col gap-1.5 ${mirrored ? 'right-3 items-end' : 'left-3 items-start'}`}
          >
            <CapabilityStatusChip
              capabilities={capabilities}
              disabledFeatures={disabledFeatures}
              onRetry={retryCapabilities}
            />
            {effectiveNode === null && !sessionInspectorActive && (
              <p className="pointer-events-none text-[11px] text-ink-soft">
                Select a node to inspect its record.
              </p>
            )}
            {focuses.length === 0 && pendingFocuses.length === 0 && (
              <p className="pointer-events-none text-[11px] text-ink-soft">
                Shift-click a node to focus its neighbourhood. Ctrl-click to queue several.
              </p>
            )}
          </div>
        )}
        {!boardEclipsed && browseNotice !== null && (
          <div
            role="status"
            className="absolute left-1/2 top-14 z-30 flex -translate-x-1/2 items-center gap-2 rounded-md border border-line-dark bg-surface-raised px-3 py-2 text-[11px] text-ink-soft shadow-md"
          >
            <span>{browseNotice} is outside the current view scope.</span>
            {route.projectId !== null ? (
              <button
                type="button"
                className="btn-compact"
                onClick={() => {
                  onDismissNotice()
                  onClearProjectFilter()
                }}
              >
                Clear project filter
              </button>
            ) : isFocused ? (
              <a href={overviewHref} className="btn-compact" onClick={onDismissNotice}>
                Open overview
              </a>
            ) : null}
            <button
              type="button"
              className="text-muted-dark underline underline-offset-2 hover:text-ink"
              aria-label="Dismiss out-of-scope notice"
              onClick={onDismissNotice}
            >
              Dismiss
            </button>
          </div>
        )}
      </div>
      {!boardEclipsed && boardPlanId !== null && boardPlanId !== undefined && (
        <div
          {...boardSplitProps}
          className="group relative z-10 flex h-2.5 shrink-0 cursor-row-resize touch-none items-center justify-center outline-none hover:bg-teal/20 focus-visible:outline-2 focus-visible:outline-teal-300"
        >
          <span className="h-px w-full bg-line-dark group-hover:bg-teal" />
        </div>
      )}
      {boardPlanId !== null && boardPlanId !== undefined && (
        <TaskBoardSurface
          liveFrames={boardFrames}
          boardMode={resolvedBoardMode}
          boardSizePct={boardSizePct}
          onBoardSizeChange={setBoardSizePct}
          boardDetailLabel={boardDetailLabel}
          onShowBoardDetail={onShowBoardDetail}
          onNewTask={onNewTask}
          planId={boardPlanId}
          route={route}
          capabilities={capabilities}
          writesAdvertised={writesAdvertised ?? false}
          selectedTaskId={
            effectiveNode?.type === 'task'
              ? nodeNumber(effectiveNode.id)
              : primary?.type === 'task'
                ? primary.id
                : null
          }
          onCloseBoard={onCloseBoard}
          onSelectTask={onStageSelectTask}
        />
      )}
      {(focuses.length > 0 || pendingFocuses.length > 0) && (
        <fieldset className="pointer-events-none absolute left-1/2 top-14 z-20 m-0 flex max-w-[85%] -translate-x-1/2 flex-wrap justify-center gap-1.5 border-0 p-0">
          <legend className="sr-only">Focused neighbourhoods</legend>
          {focuses.map((anchor) => {
            const anchorId = `${anchor.type}_${anchor.id}`
            const label = nodeFocusLabel(anchor.type, anchor.id)
            return (
              <span
                key={anchorId}
                className="pointer-events-auto inline-flex items-center gap-1 rounded-full border border-line-dark bg-surface-raised py-0.5 pl-2.5 pr-1 text-[11px] font-medium whitespace-nowrap text-ink shadow-sm"
              >
                {label}
                <button
                  type="button"
                  aria-label={`Remove ${label} from focused set`}
                  title={`Remove ${label} from focused set`}
                  className="inline-flex h-5 w-5 items-center justify-center rounded-full text-muted-dark hover:text-ink focus-visible:outline-2 focus-visible:outline-teal-300"
                  onClick={() => onRemoveFocus?.(anchor)}
                >
                  <XIcon className="h-3 w-3" />
                </button>
              </span>
            )
          })}
          {pendingFocuses.map((anchor) => {
            const anchorId = `${anchor.type}_${anchor.id}`
            const label = nodeFocusLabel(anchor.type, anchor.id)
            return (
              <span
                key={`pending-${anchorId}`}
                title="Pending — release Shift to focus together, Escape to cancel"
                className="pointer-events-auto inline-flex items-center rounded-full border border-dashed border-line-dark bg-surface-raised/80 px-2.5 py-1 text-[11px] font-medium whitespace-nowrap text-ink-soft shadow-sm"
              >
                {label}
                <span className="sr-only">(pending focus)</span>
              </span>
            )
          })}
        </fieldset>
      )}
    </section>
  )
}
