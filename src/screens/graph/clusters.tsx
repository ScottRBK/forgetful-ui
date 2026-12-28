import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { GraphNodeType, SubgraphEdge } from '../../api/types'
import { ConnectionBadge } from '../../components/ConnectionBadge'
import {
  ArrowLeftIcon,
  FrameIcon,
  ListIcon,
  MoonIcon,
  RefreshIcon,
  ResetIcon,
  SearchIcon,
  SnowflakeIcon,
  SpreadIcon,
  SunIcon,
  TimelineIcon,
} from '../../components/Icons'
import type { ActivityStreamStatus } from '../../hooks/useActivityStream'
import { type CapabilityState, featureState } from '../../hooks/useCapabilities'
import type { ConnectionState } from '../../hooks/useConnection'
import {
  type EdgeGroupId,
  edgeGroupFor,
  edgeGroupsInUse,
  entityRelationshipSubtypes,
} from '../../lib/graphEdges'
import {
  CORE_GRAPH_NODE_TYPES,
  GRAPH_NODE_TYPES,
  nodeFocusLabel,
  nodeTypeLabel,
} from '../../lib/graphStyle'
import type {
  GraphFocus,
  GraphLoadMode,
  GraphNodeBudget,
  GraphObsoleteFilter,
  GraphRoute,
} from '../../router'
import { GRAPH_BUDGET_MAX, GRAPH_BUDGET_MIN, navigate, pushNavigate } from '../../router'
import type { useFocusedGraph } from './data'
import { formatGraphCount, graphRouteHref, OPTIONAL_GRAPH_TYPES } from './state'

/** True when an element's content is wider than its box (visually truncated). */
export function titleIsTruncated(el: { scrollWidth: number; clientWidth: number }): boolean {
  return el.scrollWidth > el.clientWidth + 1
}

/**
 * Ellipsized text with a real hover tooltip: the text truncates
 * (ellipsis) only when its box is narrower than the content, and
 * while truncated a CSS bubble (`role="tooltip"`, revealed on
 * group-hover) shows the full text. The native `title` attribute
 * is deliberately not used — it does not reliably produce a
 * visible tooltip. Untruncated, no bubble is rendered at all.
 */
export function HoverTooltipText({ text, className = '' }: { text: string; className?: string }) {
  const ref = useRef<HTMLSpanElement | null>(null)
  const [truncated, setTruncated] = useState(false)
  const measure = () => {
    const el = ref.current
    setTruncated(el !== null && titleIsTruncated(el))
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure when the text itself changes
  useLayoutEffect(measure, [text])
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-subscribe when the text itself changes
  useEffect(() => {
    measure()
    window.addEventListener('resize', measure)
    const el = ref.current
    let observer: ResizeObserver | null = null
    if (el && typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(measure)
      observer.observe(el)
    }
    return () => {
      window.removeEventListener('resize', measure)
      observer?.disconnect()
    }
  }, [text])
  return (
    <span
      className={`group relative inline-block min-w-0 max-w-full pointer-events-auto ${className}`}
    >
      <span ref={ref} className="block truncate">
        {text}
      </span>
      {truncated && (
        <span
          role="tooltip"
          className="pointer-events-none absolute left-0 top-full z-50 mt-1 hidden w-64 max-w-[80vw] whitespace-normal rounded-md border border-line-dark bg-surface-raised p-2 text-left text-[11px] font-normal leading-relaxed text-ink shadow-lg group-hover:block"
        >
          {text}
        </span>
      )}
    </span>
  )
}
/**
 * Shared top-bar text-label style (the Budget and Depth labels):
 * small, medium, uppercase, tracked. Standalone labels (Obsolete,
 * Load) use it so every top-bar label reads the same way.
 */
const BAR_LABEL_CLASS =
  'text-[10px] font-medium whitespace-nowrap uppercase tracking-[0.1em] text-ink-soft'

/**
 * The board title. It carries no fixed width cap: it takes its full
 * text width and only truncates (ellipsis) when the flex row around
 * it has run out of room — i.e. only when another control would
 * actually overlap it. While truncated, hovering reveals the full
 * text in a real tooltip bubble (see HoverTooltipText).
 */
export function BoardTitle({ text, heading = false }: { text: string; heading?: boolean }) {
  const inner = (
    <HoverTooltipText
      text={text}
      className="text-[13px] font-semibold whitespace-nowrap text-ink"
    />
  )
  return heading ? (
    <h2 className="flex min-w-0">{inner}</h2>
  ) : (
    <span className="flex min-w-0">{inner}</span>
  )
}

export function GraphControlCluster({
  mode,
  budget,
  invalidBudgetParam,
  crossPageEdges,
  onBudgetChange,
  onCrossPageEdgesChange,
  loadMode,
  batchSize,
  onLoadModeChange,
  onBatchSizeChange,
  rootClassName = 'flex flex-wrap items-center gap-x-3 gap-y-2',
  afterBudget,
  crossLabelVisible = true,
  graphObsolete = null,
  onGraphObsoleteChange,
  loadLocked = false,
}: {
  mode: 'overview' | 'focused'
  budget: GraphNodeBudget | null
  invalidBudgetParam: string | null
  crossPageEdges: boolean
  onBudgetChange: (budget: GraphNodeBudget | string | null) => void
  onCrossPageEdgesChange: (enabled: boolean) => void
  loadMode?: GraphLoadMode
  batchSize?: number
  onLoadModeChange?: (mode: GraphLoadMode) => void
  onBatchSizeChange?: (batchSize: number) => void
  rootClassName?: string
  afterBudget?: React.ReactNode
  crossLabelVisible?: boolean
  graphObsolete?: GraphObsoleteFilter | null
  onGraphObsoleteChange?: (value: GraphObsoleteFilter | null) => void
  /**
   * While a graph load is in progress the load-defining controls
   * lock (mode, batch, cross-page, obsolete): the caller cancels
   * nothing because the active load owns the graph until it lands
   * or errors. Address-driven changes mid-load are still handled
   * by cancelling the previous mode's walk in the loader.
   */
  loadLocked?: boolean
}) {
  const helpId = useId()
  const warningId = useId()
  const errorId = useId()
  const crossOffId = useId()
  const loadModeId = useId()
  const obsoleteId = useId()
  const compactTransport = loadMode === 'compact'
  const inputId = useId()
  const routeKey =
    budget === 'all' ? 'all' : budget !== null ? String(budget) : (invalidBudgetParam ?? '')
  const [draft, setDraft] = useState(routeKey)
  const lastRouteKeyRef = useRef(routeKey)
  useEffect(() => {
    if (lastRouteKeyRef.current !== routeKey) {
      lastRouteKeyRef.current = routeKey
      setDraft(routeKey)
    }
  }, [routeKey])
  const unlimited = budget === 'all'
  const showUnlimitedWarning = unlimited
  const describedBy = [
    showUnlimitedWarning ? warningId : null,
    invalidBudgetParam !== null ? errorId : null,
  ]
    .filter(Boolean)
    .join(' ')
  const [helpOpen, setHelpOpen] = useState(false)
  const helpButtonRef = useRef<HTMLButtonElement | null>(null)
  return (
    <div data-budget-help-root className={`relative ${rootClassName}`}>
      <form
        className="flex flex-nowrap items-center gap-1"
        onSubmit={(event) => {
          event.preventDefault()
          const raw = draft.trim()
          onBudgetChange(raw === '' ? null : raw)
        }}
      >
        <label
          htmlFor={inputId}
          className="flex flex-none items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.1em] text-ink-soft"
        >
          Budget
          <input
            id={inputId}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            spellCheck={false}
            className="h-8 w-[5.25rem] rounded border border-line-dark bg-surface-raised px-2 text-[12px] text-ink focus-visible:outline-2 focus-visible:outline-teal-300"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Unlimited"
            aria-label="Node budget"
            aria-invalid={invalidBudgetParam !== null}
            aria-describedby={describedBy || undefined}
          />
        </label>
        {/* No Apply/Unlimited buttons: Enter in the box applies,
            and typing all is the unlimited choice (the placeholder
            names the empty state). Restore default stays. */}
        {(budget !== null || invalidBudgetParam !== null) && (
          <button type="button" className={BOARD_TEXT_BTN} onClick={() => onBudgetChange(null)}>
            Restore default
          </button>
        )}
      </form>
      {afterBudget}
      {onGraphObsoleteChange && (
        <span className="inline-flex flex-none items-center gap-1.5">
          <label htmlFor={obsoleteId} className={BAR_LABEL_CLASS}>
            Obsolete
          </label>
          <select
            id={obsoleteId}
            aria-label="Graph obsolete filter"
            disabled={loadLocked}
            title={
              loadLocked
                ? 'Loading — the obsolete filter applies when the load finishes'
                : undefined
            }
            className="h-8 min-w-[8.75rem] [field-sizing:content] rounded border border-line-dark bg-surface-raised px-1 text-[12px] text-ink focus-visible:outline-2 focus-visible:outline-teal-300 disabled:opacity-60"
            value={graphObsolete ?? ''}
            onChange={(event) =>
              onGraphObsoleteChange(
                event.target.value === 'all' || event.target.value === 'only'
                  ? event.target.value
                  : null,
              )
            }
          >
            <option value="">Not obsolete</option>
            <option value="all">All</option>
            <option value="only">Obsolete only</option>
          </select>
        </span>
      )}
      {mode === 'overview' && onLoadModeChange && (
        <span className="inline-flex flex-none items-center gap-1.5 text-[11px] whitespace-nowrap text-ink-soft">
          <label htmlFor={loadModeId} className={BAR_LABEL_CLASS}>
            Load
          </label>
          <select
            id={loadModeId}
            aria-label="Load mode"
            disabled={loadLocked}
            title={
              loadLocked ? 'Loading — mode switching available when the load finishes' : undefined
            }
            className="h-8 min-w-[8.75rem] [field-sizing:content] rounded border border-line-dark bg-surface-raised px-1 text-[12px] text-ink focus-visible:outline-2 focus-visible:outline-teal-300 disabled:opacity-60"
            value={loadMode ?? 'compact'}
            onChange={(event) => onLoadModeChange(event.target.value as GraphLoadMode)}
          >
            <option value="compact">Compact projection</option>
            <option value="sequential">Sequential pages</option>
            <option value="parallel">Parallel pages</option>
          </select>
          {loadMode === 'parallel' && onBatchSizeChange && (
            <label className={`inline-flex items-center gap-1 ${BAR_LABEL_CLASS}`}>
              Batch
              <input
                key={batchSize}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                spellCheck={false}
                className="h-8 w-12 rounded border border-line-dark bg-surface-raised px-2 text-[12px] text-ink focus-visible:outline-2 focus-visible:outline-teal-300"
                defaultValue={batchSize ?? 6}
                disabled={loadLocked}
                aria-label="Parallel batch size"
                onBlur={(event) => {
                  const parsed = Number(event.target.value)
                  if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 50) {
                    onBatchSizeChange(parsed)
                  } else {
                    event.target.value = String(batchSize ?? 6)
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') (event.target as HTMLInputElement).blur()
                }}
              />
            </label>
          )}
        </span>
      )}
      {/* Cross-page follows the Load group on the overview and is hidden when focused, like Load. */}
      {mode === 'overview' && (
        <label
          className="inline-flex flex-none items-center gap-1.5 text-[11px] whitespace-nowrap text-ink-soft"
          title="Cross-page links include memory links whose endpoints are on different overview pages; the compact projection always includes them."
        >
          <input
            type="checkbox"
            className="accent-teal disabled:opacity-60"
            checked={compactTransport ? true : crossPageEdges}
            disabled={compactTransport || loadLocked}
            onChange={(event) => onCrossPageEdgesChange(event.target.checked)}
            aria-label="Cross-page links"
            aria-describedby={!crossPageEdges && !compactTransport ? crossOffId : undefined}
          />
          {crossLabelVisible && (
            <span className="rounded-full border border-line-dark bg-surface-raised px-1.5 py-0.5">
              Cross-page{compactTransport && ' (included)'}
            </span>
          )}
        </label>
      )}
      <button
        ref={helpButtonRef}
        type="button"
        className="flex-none text-[11px] text-muted-dark underline underline-offset-2 hover:text-ink"
        aria-expanded={helpOpen}
        aria-controls={helpId}
        aria-label="Budget help"
        onClick={() => setHelpOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && helpOpen) setHelpOpen(false)
        }}
      >
        ?
      </button>
      {helpOpen && (
        <p
          id={helpId}
          className="absolute left-0 top-full z-40 mt-1 w-[min(480px,90vw)] rounded-md border border-line-dark bg-surface-raised p-3 text-[11px] leading-relaxed text-ink-soft shadow-lg"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setHelpOpen(false)
              helpButtonRef.current?.focus()
            }
          }}
        >
          {mode === 'focused'
            ? `Whole numbers from ${GRAPH_BUDGET_MIN} to ${formatGraphCount(GRAPH_BUDGET_MAX)} set the focused node limit sent to the server. Empty means unlimited (the server may still cap the neighbourhood). `
            : `Whole numbers from ${GRAPH_BUDGET_MIN} to ${formatGraphCount(GRAPH_BUDGET_MAX)} bound how many paged memories the overview loads. Empty loads every memory page, as before. `}
          Cross-page links include memory links whose endpoints are on different overview pages.
        </p>
      )}
      {invalidBudgetParam !== null && (
        <p
          id={errorId}
          role="alert"
          className="basis-full text-[10px] leading-relaxed text-amber-200"
        >
          “{invalidBudgetParam}” is out of range — enter a whole number from {GRAPH_BUDGET_MIN} to{' '}
          {formatGraphCount(GRAPH_BUDGET_MAX)}, or choose Unlimited. The default budget is in
          effect.
        </p>
      )}
      {mode === 'overview' && !crossPageEdges && !compactTransport && (
        <p id={crossOffId} className="basis-full text-[10px] leading-relaxed text-amber-200">
          Cross-page links off: connections between pages are not shown.
        </p>
      )}
      {showUnlimitedWarning && (
        <p id={warningId} className="basis-full text-[10px] leading-relaxed text-amber-200">
          Unlimited requested. This can return a very large graph and render slowly, and the server
          may still cap its collections. The completeness line reports what was actually returned.
        </p>
      )}
    </div>
  )
}

/**
 * Stable empty defaults. A fresh `[]` default would change identity on
 * every render, defeating the merged-array memoisation below and making
 * the canvas reheat and refit on unrelated state changes.
 */
export const EMPTY_GRAPH_NODE_TYPES: readonly GraphNodeType[] = []

export function NodeTypeDot({ type }: { type: GraphNodeType }) {
  return (
    <span
      className="h-2 w-2 shrink-0 rounded-full"
      style={{ backgroundColor: `var(--node-${type})` }}
      aria-hidden="true"
    />
  )
}

/**
 * The one checkbox control for graph filters: connection groups
 * and node types render identical rows (accent checkbox, swatch
 * or dot, label, optional count) varying only by content.
 */
export const FILTER_ROW_GRID_CLASS =
  'grid grid-cols-[auto_auto_minmax(0,1fr)_2.5rem] items-center gap-x-2 text-[11px]'
export const FILTER_COUNT_CLASS = 'text-right text-[10px] tabular-nums text-muted'

export function FilterCheckbox({
  checked,
  disabled = false,
  title,
  ariaLabel,
  onChange,
  children,
  grid = false,
}: {
  checked: boolean
  disabled?: boolean
  title?: string
  ariaLabel: string
  onChange: (checked: boolean) => void
  children: React.ReactNode
  grid?: boolean
}) {
  return (
    <label
      className={`${grid ? FILTER_ROW_GRID_CLASS : 'inline-flex items-center gap-1.5 text-[11px]'} ${
        disabled ? 'text-muted' : 'text-ink-soft'
      }`}
      title={title}
    >
      <input
        type="checkbox"
        className="accent-teal"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        aria-label={ariaLabel}
      />
      {children}
    </label>
  )
}

/**
 * Node-type visibility handlers for a focused neighbourhood, where
 * hiding a type is address-bar state like everywhere else (the
 * neighbourhood still loads every type; display filters them).
 */
export function focusedNodeTypeHandlers(route: GraphRoute): {
  onCoreVisible: (type: GraphNodeType, visible: boolean) => void
  onToggleType: (type: GraphNodeType, checked: boolean) => void
} {
  const setHidden = (type: GraphNodeType, hidden: boolean): void => {
    const next = new Set(route.hiddenNodeTypes)
    if (hidden) next.add(type)
    else next.delete(type)
    navigate(graphRouteHref(route, { hiddenNodeTypes: [...next] }))
  }
  return {
    onCoreVisible: (type, visible) => setHidden(type, !visible),
    onToggleType: (type, checked) => setHidden(type, !checked),
  }
}

export function GraphNodeTypeFilter({
  route,
  capabilities,
  effectiveTypes,
  onCoreVisible,
  onToggleType,
  onSetAllTypes,
  counts,
  displayTotal,
}: {
  route: GraphRoute
  capabilities: CapabilityState
  effectiveTypes: GraphNodeType[]
  onCoreVisible: (type: GraphNodeType, visible: boolean) => void
  onToggleType: (type: GraphNodeType, checked: boolean) => void
  onSetAllTypes?: (checked: boolean) => void
  counts?: Partial<Record<GraphNodeType, number>>
  displayTotal?: number | null
}) {
  const typeVisible = (type: GraphNodeType) =>
    CORE_GRAPH_NODE_TYPES.includes(type)
      ? !route.hiddenNodeTypes.includes(type)
      : effectiveTypes.includes(type)
  const applicable = GRAPH_NODE_TYPES.filter(
    (type) => !typeDisabledByCapability(type, capabilities),
  )
  const allOn = applicable.every(typeVisible)
  const allOff = applicable.every((type) => !typeVisible(type))
  const totalNodes = displayTotal ?? null
  return (
    <fieldset className="mt-2 min-w-0">
      <legend className="sr-only">Node types</legend>
      <div className="flex items-center justify-between gap-2">
        <span
          aria-hidden="true"
          className="text-[10px] font-medium uppercase tracking-[0.12em] text-muted-dark"
        >
          Node types
        </span>
        {totalNodes !== null && (
          <span className="text-[10px] text-muted-dark">{formatGraphCount(totalNodes)} nodes</span>
        )}
      </div>
      {onSetAllTypes && (
        <div className="mt-1 flex items-center gap-3 text-[11px] text-ink-soft">
          <label className="inline-flex items-center gap-1.5">
            <input
              type="checkbox"
              className="accent-teal"
              checked={allOn}
              ref={(el) => {
                if (el) el.indeterminate = !allOn && !allOff
              }}
              onChange={() => onSetAllTypes(true)}
              aria-label="Enable all node types"
            />
            All
          </label>
          <button
            type="button"
            className="text-[11px] font-medium text-teal hover:underline"
            onClick={() => onSetAllTypes(false)}
            aria-label="Disable all node types"
            disabled={allOff}
          >
            Disable all
          </button>
        </div>
      )}
      <div className="mt-1 grid gap-y-1.5">
        {CORE_GRAPH_NODE_TYPES.map((type) => (
          <FilterCheckbox
            key={type}
            grid
            checked={!route.hiddenNodeTypes.includes(type)}
            onChange={(checked) => onCoreVisible(type, checked)}
            ariaLabel={nodeTypeLabel(type)}
          >
            <NodeTypeDot type={type} />
            <span className="truncate">{nodeTypeLabel(type)}</span>
            {(counts?.[type] ?? 0) > 0 && (
              <span className={FILTER_COUNT_CLASS}>· {counts?.[type]}</span>
            )}
          </FilterCheckbox>
        ))}
        {OPTIONAL_GRAPH_TYPES.map((type) => {
          const reason = typeDisabledReason(type, capabilities, route.projectId, effectiveTypes)
          const checked = effectiveTypes.includes(type)
          return (
            <FilterCheckbox
              key={type}
              grid
              checked={checked}
              disabled={reason !== null}
              title={reason ?? undefined}
              onChange={(nextChecked) => onToggleType(type, nextChecked)}
              ariaLabel={`Include ${nodeTypeLabel(type)}`}
            >
              <NodeTypeDot type={type} />
              <span className="truncate">{nodeTypeLabel(type)}</span>
              {(counts?.[type] ?? 0) > 0 && (
                <span className={FILTER_COUNT_CLASS}>· {counts?.[type]}</span>
              )}
            </FilterCheckbox>
          )
        })}
      </div>
    </fieldset>
  )
}

// Top-bar controls carry opaque backgrounds: they paint over the
// live canvas, and a transparent control lets graph ink show
// through its face and read as part of the control.
const BOARD_ICON_BTN =
  'inline-flex items-center justify-center rounded bg-surface-raised px-2 py-1 text-ink-soft shadow-sm hover:text-ink hover:bg-surface focus-visible:outline-2 focus-visible:outline-teal-300'

// Text variant of the board buttons, opaque at rest for the same reason.
const BOARD_TEXT_BTN =
  'rounded bg-surface-raised px-2 py-1 text-[11px] font-medium text-ink-soft shadow-sm hover:text-ink hover:bg-surface focus-visible:outline-2 focus-visible:outline-teal-300'

/**
 * The board's own controls, painted flat on the graph surface along
 * its top edge: no container, no bordered raised bar. Every control
 * keeps its accessible name and stays keyboard reachable; the strip
 * itself ignores pointer events so the canvas underneath stays live.
 * Responsive rule, one at every width: the row never wraps and
 * nothing hides without a route to it. Below a measured row width
 * of 900px the strip shows only the title and the labelled More
 * menu; everything else lives in that menu in a fixed order:
 * budget, depth, cross-page, readouts, return, then the actions.
 * At or above 900px the same controls ride inline in that order.
 * The threshold never moves with focus. The strip measures its own
 * width because the pushed canvas, not the viewport, is what the
 * single row must fit.
 */
export function BoardTopControls({
  isFocused,
  focus,
  fg,
  route,
  gate,
  overviewHref,
  onBudgetChange,
  onCrossPageEdgesChange,
  onLoadModeChange,
  onBatchSizeChange,
  resetLayout,
  refreshGraphData,
  theme = 'light',
  onToggleTheme,
  focusDetailLabel,
  onShowFocusDetail,
  titleCovered = false,
  loadLocked = false,
  streamOpen = false,
  inViewOpen = false,
  onToggleStreamPanel,
  onToggleInView,
  layoutFrozen = false,
  layoutSpread = false,
  onToggleLayoutFreeze,
  onToggleLayoutSpread,
}: {
  isFocused: boolean
  focus: GraphFocus | null
  fg: ReturnType<typeof useFocusedGraph>
  route: GraphRoute
  gate: ReturnType<typeof focusGate>
  overviewHref: string
  onBudgetChange: (next: GraphNodeBudget | string | null) => void
  onCrossPageEdgesChange: (enabled: boolean) => void
  onLoadModeChange?: (mode: GraphLoadMode) => void
  onBatchSizeChange?: (batchSize: number) => void
  resetLayout: () => void
  refreshGraphData: () => void
  theme?: 'light' | 'dark'
  onToggleTheme?: () => void
  // Label for the focussed node's detail while that detail is
  // closed ('Show detail'); null when the detail already shows.
  focusDetailLabel?: string | null
  onShowFocusDetail?: () => void
  // A sheet-width left surface covers the strip's left edge; the
  // title would paint over its heading, so it steps aside while
  // the right-hand controls stay reachable.
  titleCovered?: boolean
  // While a load is in progress, load-mode switching is disabled
  // (see GraphControlCluster.loadLocked).
  loadLocked?: boolean
  // Panel toggles ride in the top bar as icon-only buttons in both
  // the inline and collapsed layouts, so their state is always
  // visible and reachable without opening the More menu.
  streamOpen?: boolean
  inViewOpen?: boolean
  onToggleStreamPanel?: () => void
  onToggleInView?: () => void
  // Canvas layout modes (see GraphCanvas): freeze pins every node;
  // spread fans projects out by their cross-link coupling. Pressed
  // state is the visible
  // indicator, plus a tinted face while active.
  layoutFrozen?: boolean
  layoutSpread?: boolean
  onToggleLayoutFreeze?: () => void
  onToggleLayoutSpread?: () => void
}) {
  const rootRef = useRef<HTMLDivElement | null>(null)
  const centerRef = useRef<HTMLDivElement | null>(null)
  const [rowWidth, setRowWidth] = useState(0)
  // Measure before first paint so narrow widths never flash the
  // inline row before collapsing to the menu.
  useLayoutEffect(() => {
    const el = rootRef.current
    if (el) setRowWidth(el.clientWidth)
  }, [])
  useEffect(() => {
    const el = rootRef.current
    if (!el || typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? 0
      setRowWidth((prev) => (Math.abs(prev - width) < 1 ? prev : width))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  // One rule at every width: below a 900px measured row the strip
  // shows only the title and the labelled More menu (budget, depth,
  // cross-page, readouts, then actions, in that order); at or above
  // it everything rides inline. The threshold never moves with focus.
  // The focussed row carries more than the overview row (depth, the
  // show-detail pill, a restore-default button when a budget is
  // set), so at wide viewports with columns open its content can
  // exceed a row that is still over the threshold: when the inline
  // content measures wider than the row, latch into the same menu
  // instead of clipping, and release only when the row is wide
  // enough for the measured content (or the pill goes away and the
  // row measures clean again).
  const [overflowLatch, setOverflowLatch] = useState<{
    needed: number
    withPill: boolean
  } | null>(null)
  const compactByWidth = rowWidth > 0 && rowWidth < 900
  const compact = compactByWidth || overflowLatch !== null
  // Measured after every commit (no dependency array) so content
  // growth (a set budget's Restore default button, the show-detail
  // pill, the obsolete select) re-measures instead of clipping
  // until something else happens to change.
  useLayoutEffect(() => {
    if (compact) return
    const root = rootRef.current
    const center = centerRef.current
    if (!root || !center || root.clientWidth <= 0) return
    // The centered controls group shrinks internally (min-w-0)
    // instead of pushing the row wider, so its own scroll overflow
    // is the clipping signal (the title zone truncates on its own
    // and never latches the menu); extrapolate from it.
    const overflowPx = Math.max(0, center.scrollWidth - center.clientWidth)
    const rootOverflowPx = Math.max(0, root.scrollWidth - root.clientWidth)
    const extra = Math.max(overflowPx, rootOverflowPx)
    if (extra > 4) {
      setOverflowLatch({
        needed: root.clientWidth + extra,
        withPill: focusDetailLabel !== null,
      })
    }
  })
  useEffect(() => {
    if (overflowLatch === null) return
    if (
      (overflowLatch.withPill && focusDetailLabel === null) ||
      rowWidth >= overflowLatch.needed + 16
    ) {
      setOverflowLatch(null)
    }
  }, [focusDetailLabel, overflowLatch, rowWidth])
  const depthInline = !compact
  const showMenu = compact
  const [menuOpen, setMenuOpen] = useState(false)
  const [menuBudgetDraft, setMenuBudgetDraft] = useState('')
  const [menuHelpOpen, setMenuHelpOpen] = useState(false)
  useEffect(() => {
    if (menuOpen) {
      setMenuBudgetDraft(
        route.budget === 'all' ? 'all' : route.budget !== null ? String(route.budget) : '',
      )
    }
  }, [menuOpen, route.budget])
  const menuButtonRef = useRef<HTMLButtonElement | null>(null)
  const closeMenu = () => {
    setMenuOpen(false)
    menuButtonRef.current?.focus()
  }
  const depthNav =
    isFocused && focus !== null ? (
      <>
        <span className="flex-none text-[10px] font-medium whitespace-nowrap uppercase tracking-[0.1em] text-ink-soft">
          Depth
        </span>
        <nav
          aria-label="Graph depth"
          className="pointer-events-auto flex shrink-0 items-center gap-0.5"
        >
          {[1, 2, 3].map((depth) => {
            const active = route.depth === depth
            return (
              <a
                key={depth}
                href={graphRouteHref(route, { focus, depth })}
                aria-current={active ? 'page' : undefined}
                aria-label={`Depth ${depth}`}
                className={`rounded px-0.5 py-1 text-[11px] font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-teal-300 ${
                  active
                    ? 'bg-teal-soft text-teal-ink'
                    : 'bg-surface-raised text-ink-soft shadow-sm hover:bg-surface hover:text-ink'
                }`}
              >
                {depth}
              </a>
            )
          })}
        </nav>
      </>
    ) : undefined
  const menuItemClass =
    'flex items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] font-medium whitespace-nowrap text-ink-soft hover:bg-surface-raised/60 hover:text-ink focus-visible:outline-2 focus-visible:outline-teal-300'
  const returnPill = isFocused ? (
    <a
      href={overviewHref}
      className="inline-flex items-center gap-1.5 rounded-full bg-surface-raised px-2 py-1 text-[11px] font-medium whitespace-nowrap text-ink-soft shadow-sm hover:text-ink focus-visible:outline-2 focus-visible:outline-teal-300"
    >
      <ArrowLeftIcon className="h-3.5 w-3.5" />
      Return to graph
    </a>
  ) : null
  const focusDetailButton = focusDetailLabel ? (
    <button
      type="button"
      className="inline-flex items-center gap-1.5 rounded-full bg-surface-raised px-2 py-1 text-[11px] font-medium whitespace-nowrap text-ink-soft shadow-sm hover:text-ink focus-visible:outline-2 focus-visible:outline-teal-300"
      aria-label={focusDetailLabel}
      title={focusDetailLabel}
      onClick={onShowFocusDetail}
    >
      {focusDetailLabel}
    </button>
  ) : null
  // Panel toggles as icon-only top-bar buttons (accessible name,
  // tooltip, pressed state; no visible text), matching the other
  // top-right icon controls. Rendered in both the inline row and
  // beside the More button when collapsed, so they stay reachable
  // at every width without opening the menu.
  const panelToggleButtons = (
    <>
      <button
        id="toggle-stream-panel"
        type="button"
        className={BOARD_ICON_BTN}
        aria-pressed={streamOpen}
        aria-label="Toggle activity stream panel"
        title="Activity stream"
        onClick={onToggleStreamPanel}
      >
        <TimelineIcon className="h-3.5 w-3.5" />
      </button>
      <button
        id="toggle-inview-panel"
        type="button"
        className={BOARD_ICON_BTN}
        aria-pressed={inViewOpen}
        aria-label="Toggle in this view panel"
        title="In this view"
        onClick={onToggleInView}
      >
        <ListIcon className="h-3.5 w-3.5" />
      </button>
    </>
  )
  const inlineActions = (
    <>
      {focusDetailButton}
      {returnPill}
      {panelToggleButtons}
      <button
        type="button"
        className={BOARD_ICON_BTN}
        aria-pressed={layoutFrozen}
        aria-label={layoutFrozen ? 'Resume layout' : 'Freeze layout'}
        title={
          layoutFrozen
            ? 'Resume layout — let the simulation run'
            : 'Freeze layout — hold every node in place'
        }
        style={layoutFrozen ? { backgroundColor: 'var(--color-teal-soft)' } : undefined}
        onClick={onToggleLayoutFreeze}
      >
        <SnowflakeIcon className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        className={BOARD_ICON_BTN}
        aria-pressed={layoutSpread}
        aria-label="Spread by project"
        title={
          layoutSpread
            ? 'Unspread — back to the default arrangement'
            : 'Spread by project — fan projects apart by their cross-links'
        }
        style={layoutSpread ? { backgroundColor: 'var(--color-teal-soft)' } : undefined}
        onClick={onToggleLayoutSpread}
      >
        <SpreadIcon className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        className={BOARD_ICON_BTN}
        aria-label="Reset layout"
        title="Reset columns, panels and widths to defaults"
        onClick={resetLayout}
      >
        <ResetIcon className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        className={BOARD_ICON_BTN}
        onClick={refreshGraphData}
        aria-label={isFocused ? 'Refresh graph' : 'Refresh overview'}
        title={isFocused ? 'Refresh graph' : 'Refresh overview'}
      >
        <RefreshIcon className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        className={BOARD_ICON_BTN}
        aria-label="Re-frame graph"
        title="Re-frame graph"
        onClick={() => window.dispatchEvent(new CustomEvent('forgetful-ui:reframe-graph'))}
      >
        <FrameIcon className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        className={BOARD_ICON_BTN}
        aria-label="Open search"
        aria-pressed={route.browser === 'search'}
        title="Search selected node types"
        onClick={() =>
          pushNavigate(
            graphRouteHref(route, {
              browser: route.browser === 'search' ? null : 'search',
              browserId: null,
              browserIdRaw: null,
            }),
          )
        }
      >
        <SearchIcon className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        className={BOARD_ICON_BTN}
        aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        aria-pressed={theme === 'dark'}
        title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        onClick={onToggleTheme}
      >
        {theme === 'dark' ? (
          <SunIcon className="h-3.5 w-3.5" />
        ) : (
          <MoonIcon className="h-3.5 w-3.5" />
        )}
      </button>
    </>
  )
  return (
    <div
      ref={rootRef}
      className="pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-nowrap items-center gap-x-1 px-3 pt-2"
    >
      <div data-topbar-zone="title" className="flex min-w-0 flex-nowrap items-center">
        {titleCovered ? null : isFocused && focus !== null ? (
          <BoardTitle heading text={`Graph around ${nodeFocusLabel(focus.type, focus.id)}`} />
        ) : (
          <BoardTitle text="Graph overview" />
        )}
      </div>
      <div
        ref={centerRef}
        data-topbar-zone="controls"
        className="flex min-w-0 flex-1 justify-center"
      >
        {!compact && (
          <GraphControlCluster
            mode={isFocused ? 'focused' : 'overview'}
            budget={route.budget}
            invalidBudgetParam={route.invalidBudgetParam}
            crossPageEdges={route.crossPageEdges}
            onBudgetChange={onBudgetChange}
            onCrossPageEdgesChange={onCrossPageEdgesChange}
            loadMode={route.loadMode}
            batchSize={route.batchSize}
            onLoadModeChange={onLoadModeChange}
            onBatchSizeChange={onBatchSizeChange}
            rootClassName="pointer-events-auto flex flex-none flex-nowrap items-center gap-x-2"
            afterBudget={depthInline ? depthNav : undefined}
            graphObsolete={route.graphObsolete}
            onGraphObsoleteChange={(value) =>
              navigate(graphRouteHref(route, { graphObsolete: value }))
            }
            loadLocked={loadLocked}
          />
        )}
      </div>
      <div
        data-topbar-zone="tools"
        className="pointer-events-auto relative flex h-8 flex-none items-center gap-0.5"
      >
        {!showMenu ? (
          inlineActions
        ) : (
          <>
            {panelToggleButtons}
            <button
              type="button"
              ref={menuButtonRef}
              className={`${BOARD_TEXT_BTN} inline-flex items-center gap-1`}
              aria-label="More actions"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((value) => !value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && menuOpen) closeMenu()
              }}
            >
              <ListIcon className="h-3.5 w-3.5" />
              More
            </button>
            {menuOpen && (
              <div
                role="menu"
                aria-label="Graph actions"
                className="absolute right-0 top-full z-40 mt-1 flex max-h-[70vh] min-w-44 flex-col overflow-y-auto rounded-md border border-line-dark bg-surface-raised p-1 shadow-lg"
                onKeyDown={(event) => {
                  if (event.key === 'Escape') closeMenu()
                }}
              >
                <form
                  className="border-b border-line-dark px-2 py-1.5"
                  onSubmit={(event) => {
                    event.preventDefault()
                    const raw = menuBudgetDraft.trim()
                    onBudgetChange(raw === '' ? null : raw)
                    setMenuOpen(false)
                  }}
                >
                  <label className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.1em] text-ink-soft">
                    Budget
                    <input
                      className="h-8 w-[5.25rem] rounded border border-line-dark bg-surface-raised px-2 text-[12px] text-ink focus-visible:outline-2 focus-visible:outline-teal-300"
                      value={menuBudgetDraft}
                      onChange={(event) => setMenuBudgetDraft(event.target.value)}
                      placeholder="Unlimited"
                      aria-label="Node budget"
                    />
                  </label>
                  <div className="mt-1 flex items-center gap-1">
                    {route.budget !== null && (
                      <button
                        type="button"
                        className={BOARD_TEXT_BTN}
                        onClick={() => {
                          onBudgetChange(null)
                          setMenuOpen(false)
                        }}
                      >
                        Restore default
                      </button>
                    )}
                  </div>
                </form>
                {isFocused && focus !== null && (
                  <div className="flex items-center gap-1 px-2 py-1.5">
                    <span className="text-[10px] font-medium uppercase tracking-[0.1em] text-ink-soft">
                      Depth
                    </span>
                    {[1, 2, 3].map((depth) => {
                      const active = route.depth === depth
                      return (
                        <a
                          key={depth}
                          href={graphRouteHref(route, { focus, depth })}
                          aria-current={active ? 'page' : undefined}
                          aria-label={`Depth ${depth}`}
                          onClick={() => setMenuOpen(false)}
                          className={`rounded px-0.5 py-1 text-[11px] font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-teal-300 ${
                            active
                              ? 'bg-teal-soft text-teal-ink'
                              : 'bg-surface-raised text-ink-soft shadow-sm hover:bg-surface hover:text-ink'
                          }`}
                        >
                          {depth}
                        </a>
                      )
                    })}
                  </div>
                )}
                <div className="border-b border-line-dark px-2 py-1.5">
                  <div className="mt-1.5 flex items-center gap-1.5 text-[11px] whitespace-nowrap text-ink-soft">
                    <label htmlFor="menu-graph-obsolete" className={BAR_LABEL_CLASS}>
                      Obsolete
                    </label>
                    <select
                      id="menu-graph-obsolete"
                      aria-label="Graph obsolete filter"
                      disabled={loadLocked}
                      title={
                        loadLocked
                          ? 'Loading — the obsolete filter applies when the load finishes'
                          : undefined
                      }
                      className="h-8 min-w-[8.75rem] [field-sizing:content] rounded border border-line-dark bg-surface-raised px-1 text-[12px] text-ink focus-visible:outline-2 focus-visible:outline-teal-300 disabled:opacity-60"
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
                  {!isFocused && onLoadModeChange && (
                    <div className="mt-1.5 flex items-center gap-1.5 text-[11px] whitespace-nowrap text-ink-soft">
                      <label htmlFor="menu-load-mode" className={BAR_LABEL_CLASS}>
                        Load
                      </label>
                      <select
                        id="menu-load-mode"
                        aria-label="Load mode"
                        disabled={loadLocked}
                        title={
                          loadLocked
                            ? 'Loading — mode switching available when the load finishes'
                            : undefined
                        }
                        className="h-8 min-w-[8.75rem] [field-sizing:content] rounded border border-line-dark bg-surface-raised px-1 text-[12px] text-ink focus-visible:outline-2 focus-visible:outline-teal-300 disabled:opacity-60"
                        value={route.loadMode}
                        onChange={(event) => onLoadModeChange(event.target.value as GraphLoadMode)}
                      >
                        <option value="compact">Compact projection</option>
                        <option value="sequential">Sequential pages</option>
                        <option value="parallel">Parallel pages</option>
                      </select>
                      {route.loadMode === 'parallel' && onBatchSizeChange && (
                        <label className={`inline-flex items-center gap-1 ${BAR_LABEL_CLASS}`}>
                          Batch
                          <input
                            key={route.batchSize}
                            type="text"
                            inputMode="numeric"
                            autoComplete="off"
                            spellCheck={false}
                            className="h-8 w-12 rounded border border-line-dark bg-surface-raised px-2 text-[12px] text-ink focus-visible:outline-2 focus-visible:outline-teal-300"
                            defaultValue={route.batchSize}
                            disabled={loadLocked}
                            aria-label="Parallel batch size"
                            onBlur={(event) => {
                              const parsed = Number(event.target.value)
                              if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 50) {
                                onBatchSizeChange(parsed)
                              } else {
                                event.target.value = String(route.batchSize)
                              }
                            }}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') (event.target as HTMLInputElement).blur()
                            }}
                          />
                        </label>
                      )}
                    </div>
                  )}
                  {!isFocused && (
                    <label
                      className="inline-flex items-center gap-1.5 text-[11px] whitespace-nowrap text-ink-soft"
                      title="Cross-page links include memory links whose endpoints are on different overview pages; the compact projection always includes them."
                    >
                      <input
                        type="checkbox"
                        className="accent-teal disabled:opacity-60"
                        checked={route.loadMode === 'compact' ? true : route.crossPageEdges}
                        disabled={route.loadMode === 'compact' || loadLocked}
                        onChange={(event) => onCrossPageEdgesChange(event.target.checked)}
                        aria-label="Cross-page links"
                      />
                      <span className="rounded-full border border-line-dark bg-surface-raised px-1.5 py-0.5">
                        Cross-page{route.loadMode === 'compact' && ' (included)'}
                      </span>
                    </label>
                  )}
                  <button
                    type="button"
                    className="ml-2 text-[11px] text-muted-dark underline underline-offset-2 hover:text-ink"
                    aria-expanded={menuHelpOpen}
                    aria-label="Budget help"
                    onClick={() => setMenuHelpOpen((value) => !value)}
                  >
                    ?
                  </button>
                  {menuHelpOpen && (
                    <p className="mt-1 text-[11px] leading-relaxed text-ink-soft">
                      Cross-page links include memory links whose endpoints are on different
                      overview pages. The budget bounds how many records the graph loads; empty or
                      Unlimited loads everything the server allows.
                    </p>
                  )}
                </div>
                {compact && isFocused && (
                  <a
                    href={overviewHref}
                    className={menuItemClass}
                    onClick={() => setMenuOpen(false)}
                  >
                    <ArrowLeftIcon className="h-3.5 w-3.5" /> Return to graph
                  </a>
                )}
                {focusDetailLabel && (
                  <button
                    type="button"
                    className={menuItemClass}
                    aria-label={focusDetailLabel}
                    onClick={() => {
                      onShowFocusDetail?.()
                      setMenuOpen(false)
                    }}
                  >
                    {focusDetailLabel}
                  </button>
                )}
                <button
                  type="button"
                  className={menuItemClass}
                  onClick={() => {
                    resetLayout()
                    setMenuOpen(false)
                  }}
                >
                  <ResetIcon className="h-3.5 w-3.5" /> Reset layout
                </button>
                <button
                  type="button"
                  className={menuItemClass}
                  aria-label={isFocused ? 'Refresh graph' : 'Refresh overview'}
                  onClick={() => {
                    refreshGraphData()
                    setMenuOpen(false)
                  }}
                >
                  <RefreshIcon className="h-3.5 w-3.5" />
                  {isFocused ? 'Refresh graph' : 'Refresh overview'}
                </button>
                <button
                  type="button"
                  className={menuItemClass}
                  aria-label="Re-frame graph"
                  onClick={() => {
                    window.dispatchEvent(new CustomEvent('forgetful-ui:reframe-graph'))
                    setMenuOpen(false)
                  }}
                >
                  <FrameIcon className="h-3.5 w-3.5" /> Re-frame graph
                </button>
                <button
                  type="button"
                  className={menuItemClass}
                  aria-pressed={layoutFrozen}
                  aria-label={layoutFrozen ? 'Resume layout' : 'Freeze layout'}
                  onClick={() => {
                    onToggleLayoutFreeze?.()
                    setMenuOpen(false)
                  }}
                >
                  <SnowflakeIcon className="h-3.5 w-3.5" />
                  {layoutFrozen ? 'Resume layout' : 'Freeze layout'}
                </button>
                <button
                  type="button"
                  className={menuItemClass}
                  aria-pressed={layoutSpread}
                  aria-label="Spread by project"
                  onClick={() => {
                    onToggleLayoutSpread?.()
                    setMenuOpen(false)
                  }}
                >
                  <SpreadIcon className="h-3.5 w-3.5" /> Spread by project
                </button>
                <button
                  type="button"
                  className={menuItemClass}
                  aria-label="Open search"
                  onClick={() => {
                    setMenuOpen(false)
                    pushNavigate(
                      graphRouteHref(route, {
                        browser: route.browser === 'search' ? null : 'search',
                        browserId: null,
                        browserIdRaw: null,
                      }),
                    )
                  }}
                >
                  <SearchIcon className="h-3.5 w-3.5" /> Search
                </button>
                <button
                  type="button"
                  className={menuItemClass}
                  aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                  onClick={() => {
                    onToggleTheme?.()
                    setMenuOpen(false)
                  }}
                >
                  {theme === 'dark' ? (
                    <SunIcon className="h-3.5 w-3.5" />
                  ) : (
                    <MoonIcon className="h-3.5 w-3.5" />
                  )}
                  {theme === 'dark' ? 'Light theme' : 'Dark theme'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/**
 * Connection state at the board's bottom-right corner ON the
 * canvas. This Connected/Paused/Error button is the client
 * connection control (pause, resume, reconnect); the panel
 * toggles live in the top bar as icon-only controls.
 */
export function BoardBottomControls({
  mirrored = false,
  connection,
  streamStatus,
  streamPaused,
  onToggleStream,
}: {
  mirrored?: boolean
  connection: ConnectionState
  streamStatus: ActivityStreamStatus | null
  streamPaused: boolean
  onToggleStream: () => void
}) {
  return (
    <div
      className={`absolute bottom-3 z-10 flex flex-col gap-1.5 ${mirrored ? 'left-3 items-start' : 'right-3 items-end'}`}
    >
      <ConnectionBadge
        state={connection}
        onClick={streamStatus === null || streamStatus === 'disabled' ? undefined : onToggleStream}
        streamStatus={streamStatus}
        streamPaused={streamPaused}
      />
    </div>
  )
}

/**
 * Capability discovery status with its retry, painted on the board
 * at the bottom-left with the other workspace-status text. It is a
 * continuing condition of the board, not a control competing for
 * the top edge and not a line buried in a panel the user may never
 * open — so it sits where the board's status already lives.
 */
export function CapabilityStatusChip({
  capabilities,
  disabledFeatures,
  onRetry,
}: {
  capabilities: CapabilityState
  disabledFeatures: string[]
  onRetry: () => void
}) {
  if (capabilities.status !== 'unknown' && disabledFeatures.length === 0) return null
  return (
    <div
      role="status"
      className="flex items-center gap-2 rounded-full bg-surface-raised px-2.5 py-1 text-[11px] text-ink-soft shadow-sm"
    >
      {capabilities.status === 'unknown' ? (
        <>
          <span>Optional features status unknown.</span>
          <button type="button" onClick={onRetry} className="font-medium underline hover:text-ink">
            Retry status
          </button>
        </>
      ) : (
        <span>Unavailable here: {disabledFeatures.join(', ')}</span>
      )}
    </div>
  )
}

export function summarizeGraphEdges(edges: SubgraphEdge[]) {
  const counts = new Map<EdgeGroupId, number>()
  for (const edge of edges) {
    const group = edgeGroupFor(edge.type)
    counts.set(group, (counts.get(group) ?? 0) + 1)
  }
  return {
    groups: edgeGroupsInUse(edges),
    counts,
    subtypes: entityRelationshipSubtypes(edges),
  }
}

export function focusGate(
  type: GraphNodeType,
  capabilities: CapabilityState,
): 'open' | 'waiting' | 'closed' {
  if (featureForType(type) === null) return 'open'
  if (capabilities.status === 'loading') return 'waiting'
  if (typeDisabledByCapability(type, capabilities)) return 'closed'
  return 'open'
}

export function featureForType(type: GraphNodeType): 'planning' | 'skills' | 'files' | null {
  if (type === 'plan' || type === 'task') return 'planning'
  if (type === 'skill') return 'skills'
  if (type === 'file') return 'files'
  return null
}

export function typeDisabledByCapability(
  type: GraphNodeType,
  capabilities: CapabilityState,
): boolean {
  const feature = featureForType(type)
  if (feature === null) return false
  return featureState(capabilities, feature) === 'disabled'
}

export function typeDisabledReason(
  type: GraphNodeType,
  capabilities: CapabilityState,
  projectId: number | null,
  effectiveTypes: GraphNodeType[],
): string | null {
  if (capabilities.status === 'loading') return 'Checking availability…'
  if (typeDisabledByCapability(type, capabilities)) return 'Unavailable on this instance'
  if (type === 'task' && projectId !== null && !effectiveTypes.includes('plan')) {
    return 'Select Plans to scope tasks by project'
  }
  return null
}

/**
 * The budget control lives on the canvas panel in both graph modes;
 * cross-page is overview-only, like the load-mode control. Both
 * choices live in the URL, so a shared link reproduces the exact
 * view. An absent budget parameter keeps the behaviour each view had
 * before this control existed (an unlimited focused neighbourhood;
 * every overview memory page). Typing `all` is the explicit
 * unlimited step and carries its warning inline rather than hiding
 * behind a dialog; there are no Apply/Unlimited buttons beside the
 * box, Enter applies what is typed.
 */
