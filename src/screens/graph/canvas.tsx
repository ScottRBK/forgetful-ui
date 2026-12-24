import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, getSubgraph, isAbortError } from '../../api/client'
import type {
  GraphNodeRecord,
  GraphNodeType,
  SubgraphEdge,
  SubgraphResponse,
} from '../../api/types'
import { connectionLabel } from '../../components/ConnectionBadge'
import { EmptyPanel, ErrorPanel } from '../../components/Feedback'
import type { ActivityStreamStatus } from '../../hooks/useActivityStream'
import type { CapabilityState } from '../../hooks/useCapabilities'
import type { ConnectionState } from '../../hooks/useConnection'
import { EDGE_GROUP_STYLES, edgeGroupFor } from '../../lib/graphEdges'
import { nodeFocusLabel, nodeTypeLabel } from '../../lib/graphStyle'
import { clearIdTitleCache } from '../../lib/idTitles'
import type { GraphFocus, GraphNodeBudget, GraphRoute } from '../../router'
import { memoriesHref } from '../../router'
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
  errorMessage,
  formatGraphCount,
  type GraphLayoutState,
  type GraphState,
  graphRouteHref,
  MAX_NODES,
  maxNodesForBudget,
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
}: {
  nodes: GraphNodeRecord[]
  edges: SubgraphEdge[]
  selectedId: string | null
  onSelect: (id: string) => void
  centerId?: string
  onSkippedEdges?: (count: number) => void
  theme?: 'light' | 'dark'
  loading?: boolean
}) {
  return (
    <div className="absolute inset-0" aria-busy={loading || undefined}>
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
  connection,
  merge,
  writesAdvertised,
  onClearProjectFilter,
  onShowHiddenTypes,
  skippedEdges,
  panelFilteredCount = 0,
  browseNotice = null,
}: {
  isFocused: boolean
  fg: ReturnType<typeof useFocusedGraph>
  ov: ReturnType<typeof useOverviewGraph>
  route: GraphRoute
  focusedBudget: GraphNodeBudget
  focusedNextBudget: GraphNodeBudget | null
  overviewNextBudget: GraphNodeBudget | null
  connection: ConnectionState
  merge: ReturnType<typeof useMergedGraph>
  writesAdvertised: boolean
  onClearProjectFilter: () => void
  onShowHiddenTypes: () => void
  skippedEdges: number
  panelFilteredCount?: number
  browseNotice?: string | null
}) {
  return (
    <div className="shrink-0 border-t border-line-dark px-1 pt-2">
      <p className={PANEL_METRIC_CLASS}>
        {isFocused ? (
          fg.graphState.status === 'ready' ? (
            <>
              Workspace status: {fg.nodes.length} nodes · {fg.visibleEdges.length}{' '}
              {fg.visibleEdges.length === 1 ? 'edge' : 'edges'} · depth {route.depth} ·{' '}
              {fg.graphState.data.meta.truncated ? (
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
              ) : (
                'complete (neighbourhood size not reported)'
              )}{' '}
              ·{' '}
              {writesAdvertised
                ? 'Writes are available on this instance'
                : 'Read-only in this browser'}
            </>
          ) : fg.graphState.status === 'loading' ? (
            'Workspace status: loading…'
          ) : (
            'Workspace status unavailable until the graph loads.'
          )
        ) : ov.overviewState.status === 'ready' ? (
          <>
            Workspace status: {ov.completenessParts.join(' · ')} · {merge.mergedEdges.length}{' '}
            {merge.mergedEdges.length === 1 ? 'edge' : 'edges'} · {merge.mergedNodes.length} nodes ·{' '}
            {ov.rawData?.stoppedByBudget && ov.rawData.memoryBudget !== null ? (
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
            ) : ov.rawData?.collectionTotals === null &&
              ov.effectiveTypes.some((type) => type !== 'memory') ? (
              'per-collection totals unknown'
            ) : (
              'complete'
            )}
            {!route.crossPageEdges && ' · cross-page links are off'} ·{' '}
            {writesAdvertised
              ? 'Writes are available on this instance'
              : 'Read-only in this browser'}
          </>
        ) : ov.overviewState.status === 'loading' ? (
          <>
            Workspace status: loading — {ov.overviewState.loadedMemories} of{' '}
            {ov.overviewState.totalMemories ?? '…'} memories
          </>
        ) : (
          'Workspace status unavailable until the graph loads.'
        )}
        {!isFocused && ov.unavailableSelectedTypes.length > 0 && (
          <> · Some selected node types are unavailable or need Plans and were not requested</>
        )}
        {!isFocused && ov.shownTruncatedCollections.length > 0 && (
          <> · {capNoticeText(ov.shownTruncatedCollections)}</>
        )}
      </p>
      <p className={`mt-1 ${PANEL_METRIC_CLASS}`}>
        Memory and Project are shown by default. The project filter applies to memories in the API;
        other types scope by returned links. Tasks require Plans when filtering by project.
      </p>
      <dl className="mt-1 space-y-0.5 text-[10px] leading-relaxed text-muted-dark">
        <div className="flex gap-1">
          <dt className="shrink-0 font-medium text-ink-soft">Connection</dt>
          <dd>{connectionLabel(connection)}</dd>
        </div>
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
        {panelFilteredCount > 0 && (
          <div className="flex gap-1">
            <dt className="shrink-0 font-medium text-ink-soft">Panel filter</dt>
            <dd>
              {panelFilteredCount} {panelFilteredCount === 1 ? 'node' : 'nodes'} hidden by the open
              panel filter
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
  sheetLayout,
  connection,
  onToggleStream,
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
  sheetLayout: boolean
  connection: ConnectionState
  onToggleStream: () => void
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
  return (
    <section aria-label="Graph canvas" className="relative min-h-0 flex-1">
      <BoardTopControls
        isFocused={isFocused}
        focus={focus}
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
      />
      {showCanvas ? (
        <GraphCanvasPanel
          nodes={merge.mergedNodes}
          edges={merge.mergedEdges}
          selectedId={effectiveId}
          onSelect={selectNode}
          centerId={isFocused ? fg.centerId : undefined}
          onSkippedEdges={onSkippedEdges}
          theme={theme}
          loading={graphLoading}
        />
      ) : (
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
      )}
      <BoardBottomControls
        layout={layout}
        setLayout={setLayout}
        sheetLayout={sheetLayout}
        mirrored={mirrored}
        connection={connection}
        streamOpen={layout.streamOpen}
        onToggleStream={onToggleStream}
        streamStatus={streamStatus}
        streamPaused={streamPaused}
      />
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
      </div>
      {browseNotice !== null && (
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
    </section>
  )
}
