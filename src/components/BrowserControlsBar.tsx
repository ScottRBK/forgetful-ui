import { useEffect, useRef, useState } from 'react'
import { FunnelIcon, SearchIcon, XIcon } from './Icons'

/**
 * Close affordance for browser create forms: the bordered-square
 * glyph the detail headers use, pinned to the form wrapper's
 * top-right corner. Every browser's create form carries one so it
 * can be dismissed back to the list without submitting.
 */
export function CreateFormCloseButton({ label, onClose }: { label: string; onClose: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClose}
      className="absolute right-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded border border-line-dark text-muted-dark hover:text-ink focus-visible:outline-2 focus-visible:outline-teal-300"
    >
      <XIcon className="h-3.5 w-3.5" />
    </button>
  )
}

export interface BrowserControlSpec {
  id: string
  /** Estimated rendered width in px, used by the layout planner. */
  width: number
  node: React.ReactNode
}

export interface BrowserControlPlan {
  /** How many leading controls (priority order) render inline. */
  inlineCount: number
  foldedIds: string[]
  searchOwnRow: boolean
}

const GAP = 8
export const BROWSER_SEARCH_MIN_WIDTH = 160

/**
 * The shared browser layout rule, pure so it is unit-testable apart
 * from any browser: given the measured container width and each
 * secondary control's estimated width (in the browser's declared
 * priority order), decide how many render inline and which fold
 * into the Filters popover. Search keeps its minimum width; below
 * roughly 1.75x that minimum it drops to its own row. A summary of
 * active filters reserves room next to the toggle, so a browser
 * with an active filter folds sooner. Width 0 (not yet measured)
 * keeps everything inline.
 */
export function planBrowserControls(input: {
  availableWidth: number
  controls: readonly { id: string; width: number }[]
  hasSearch?: boolean
  searchMinWidth?: number
  badgeWidth?: number
  toggleWidth?: number
  summaryWidth?: number
}): BrowserControlPlan {
  const {
    availableWidth,
    controls,
    hasSearch = true,
    searchMinWidth = BROWSER_SEARCH_MIN_WIDTH,
    badgeWidth = 44,
    toggleWidth = 84,
    summaryWidth = 0,
  } = input
  if (availableWidth <= 0) {
    return { inlineCount: controls.length, foldedIds: [], searchOwnRow: false }
  }
  const sumWidths = (count: number) =>
    controls.slice(0, count).reduce((sum, control) => sum + control.width, 0)
  const oneRowFits = (inlineCount: number): boolean => {
    const folded = controls.length - inlineCount
    const items =
      (hasSearch ? 1 : 0) + inlineCount + (folded > 0 ? 1 : 0) + (badgeWidth > 0 ? 1 : 0)
    return (
      (hasSearch ? searchMinWidth : 0) +
        badgeWidth +
        (folded > 0 ? toggleWidth + summaryWidth : 0) +
        sumWidths(inlineCount) +
        Math.max(0, items - 1) * GAP <=
      availableWidth
    )
  }
  if (oneRowFits(controls.length)) {
    return { inlineCount: controls.length, foldedIds: [], searchOwnRow: false }
  }
  // Wrap tier: search takes its own row (full width) and the
  // secondary row below carries the longest fitting prefix; the
  // toggle and summary sit on that row too when anything folded,
  // while the count badge may wrap freely below them.
  const fitsBelow = (inlineCount: number): boolean => {
    const folded = controls.length - inlineCount
    const items = inlineCount + (folded > 0 ? 1 : 0)
    return (
      sumWidths(inlineCount) +
        (folded > 0 ? toggleWidth + summaryWidth : 0) +
        Math.max(0, items - 1) * GAP <=
      availableWidth
    )
  }
  let inlineCount = controls.length
  while (inlineCount > 0 && !fitsBelow(inlineCount)) inlineCount -= 1
  return {
    inlineCount,
    foldedIds: controls.slice(inlineCount).map((control) => control.id),
    searchOwnRow: hasSearch && controls.length > 0,
  }
}

export interface BrowserControlsBarSearch {
  /** DOM id for the input (restores the label association screens had). */
  inputId?: string
  /** Mark this as the primary search the `/` shortcut focuses. */
  shortcutSearch?: boolean
  value: string
  onChange: (value: string) => void
  placeholder: string
  label: string
  onSubmit?: () => void
  submitLabel?: string
  /** Extra control rendered inside the search group (e.g. memories search mode). */
  extra?: React.ReactNode
  /** Custom clear behaviour; defaults to clearing the value (and submitting). */
  onClear?: () => void
  clearLabel?: string
}

export interface BrowserControlsBarCount {
  value: number | null
  text: string
}

/**
 * The one header/filter bar every left-column type browser shares.
 * The search input is first-class: an icon, a real minimum width,
 * an inline clear affordance, and its own row when the measured
 * container is narrow. Secondary controls render inline in the
 * browser's priority order until the measured width runs out; the
 * rest fold into a Filters popover behind a funnel toggle, with a
 * summary of active filters left visible beside it. The count is
 * full text when wide and a compact numeric badge when folded.
 * Measurement is of this bar's own container (the column), never
 * a viewport width, so control-heavy browsers fold sooner.
 */
export function BrowserControlsBar({
  search,
  controls = [],
  count,
  activeSummary = null,
  trailing,
  className = '',
}: {
  search?: BrowserControlsBarSearch | null
  controls?: BrowserControlSpec[]
  count?: BrowserControlsBarCount
  activeSummary?: string | null
  trailing?: React.ReactNode
  className?: string
}) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const toggleRef = useRef<HTMLButtonElement | null>(null)
  const popoverWrapRef = useRef<HTMLSpanElement | null>(null)
  const [availableWidth, setAvailableWidth] = useState(0)
  const [popoverOpen, setPopoverOpen] = useState(false)
  const [measuredWidths, setMeasuredWidths] = useState<Record<string, number>>({})
  const controlRefs = useRef(new Map<string, HTMLSpanElement>())

  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    const measure = () => {
      setAvailableWidth(element.clientWidth)
      // Feed the planner real rendered widths (options/fonts vary
      // per browser); static estimates are only the first-frame
      // fallback before the first measure lands.
      const measured: Record<string, number> = {}
      controlRefs.current.forEach((span, id) => {
        // Only inline measurements feed the planner: a folded
        // control re-measures at popover width, which would flip
        // the fold decision back and forth on every resize.
        if (span.offsetWidth > 0 && !span.closest('[role="dialog"]')) {
          measured[id] = span.offsetWidth
        }
      })
      setMeasuredWidths((previous) => {
        // Merge, never shrink: a folded control keeps the width
        // measured while inline (its popover width is not used).
        const merged = { ...previous, ...measured }
        const same =
          Object.keys(merged).length === Object.keys(previous).length &&
          Object.entries(merged).every(([id, width]) => previous[id] === width)
        return same ? previous : merged
      })
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!popoverOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setPopoverOpen(false)
      toggleRef.current?.focus()
    }
    const onPointerDown = (event: PointerEvent) => {
      const wrap = popoverWrapRef.current
      if (wrap && event.target instanceof Node && !wrap.contains(event.target)) {
        setPopoverOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('pointerdown', onPointerDown, true)
    }
  }, [popoverOpen])

  const summaryWidth = activeSummary ? Math.min(160, 24 + activeSummary.length * 6) : 0
  const plan = planBrowserControls({
    availableWidth,
    controls: controls.map((control) => ({
      id: control.id,
      width: measuredWidths[control.id] ?? control.width,
    })),
    hasSearch: search != null,
    badgeWidth: count ? 44 : 0,
    summaryWidth,
  })
  const inlineControls = controls.slice(0, plan.inlineCount)
  const foldedControls = controls.slice(plan.inlineCount)
  const narrow = foldedControls.length > 0 || plan.searchOwnRow

  const clearSearch = () => {
    if (!search) return
    if (search.onClear) {
      search.onClear()
    } else {
      search.onChange('')
      search.onSubmit?.()
    }
    searchInputRef.current?.focus()
  }

  const searchGroup = search && (
    <div
      className={`relative flex min-w-0 flex-1 items-center gap-1.5 ${
        plan.searchOwnRow ? 'basis-full' : ''
      }`}
      style={plan.searchOwnRow ? undefined : { minWidth: BROWSER_SEARCH_MIN_WIDTH }}
    >
      <span className="pointer-events-none absolute left-2.5 z-10 text-muted">
        <SearchIcon className="h-3.5 w-3.5" />
      </span>
      {search.inputId && (
        <label htmlFor={search.inputId} className="sr-only">
          {search.label}
        </label>
      )}
      <input
        ref={searchInputRef}
        id={search.inputId}
        data-shortcut-search={search.shortcutSearch ? '' : undefined}
        type="text"
        aria-label={search.label}
        value={search.value}
        onChange={(event) => search.onChange(event.target.value)}
        placeholder={search.placeholder}
        title={search.placeholder}
        className="field min-w-[13rem] max-w-none flex-1 pl-8 pr-8"
      />
      {search.value !== '' && (
        <button
          type="button"
          aria-label={search.clearLabel ?? 'Clear search'}
          title={search.clearLabel ?? 'Clear search'}
          onClick={clearSearch}
          className="absolute right-1.5 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-teal-300"
        >
          <XIcon className="h-3 w-3" />
        </button>
      )}
    </div>
  )

  return (
    <div
      ref={containerRef}
      data-browser-controls
      className={`relative flex flex-wrap items-center gap-2 ${className}`}
    >
      {search ? (
        search.onSubmit ? (
          <form
            className={`flex min-w-0 items-center gap-1.5 ${
              plan.searchOwnRow ? 'basis-full' : 'flex-1'
            }`}
            style={plan.searchOwnRow ? undefined : { minWidth: BROWSER_SEARCH_MIN_WIDTH }}
            onSubmit={(event) => {
              event.preventDefault()
              search.onSubmit?.()
            }}
          >
            {searchGroup}
            {search.extra}
            {(availableWidth === 0 || availableWidth >= BROWSER_SEARCH_MIN_WIDTH * 1.75) && (
              <button
                type="submit"
                aria-label={search.submitLabel ?? 'Apply search'}
                className="btn-compact"
              >
                Apply
              </button>
            )}
          </form>
        ) : (
          <>
            {searchGroup}
            {search.extra}
          </>
        )
      ) : null}
      {inlineControls.map((control) => (
        <span
          key={control.id}
          data-browser-control={control.id}
          ref={(span) => {
            if (span) controlRefs.current.set(control.id, span)
            else controlRefs.current.delete(control.id)
          }}
          className="inline-flex items-center"
        >
          {control.node}
        </span>
      ))}
      {foldedControls.length > 0 && (
        <>
          {activeSummary && (
            <span
              className="min-w-0 max-w-[10rem] truncate text-[11px] text-muted"
              title={activeSummary}
            >
              {activeSummary}
            </span>
          )}
          {/* The popover anchors to the bar container below (the
              span itself is static), so it always spans exactly
              the container width and its controls wrap inside it
              instead of spilling past the column edge. */}
          <span ref={popoverWrapRef} className="inline-flex">
            <button
              ref={toggleRef}
              type="button"
              className="btn-compact inline-flex items-center gap-1.5"
              aria-expanded={popoverOpen}
              aria-haspopup="dialog"
              aria-label="Filters"
              title="Show filters"
              onClick={() => setPopoverOpen((value) => !value)}
            >
              <FunnelIcon className="h-3.5 w-3.5" />
              Filters
            </button>
            {popoverOpen && (
              <div
                role="dialog"
                aria-label="Filters"
                className="absolute inset-x-0 top-full z-30 mt-1 flex max-w-full flex-wrap items-center gap-2 rounded-md border border-line-dark bg-surface-raised p-3 shadow-lg"
              >
                {foldedControls.map((control) => (
                  <span
                    key={control.id}
                    data-browser-control={control.id}
                    ref={(span) => {
                      if (span) controlRefs.current.set(control.id, span)
                      else controlRefs.current.delete(control.id)
                    }}
                    className="inline-flex items-center"
                  >
                    {control.node}
                  </span>
                ))}
              </div>
            )}
          </span>
        </>
      )}
      {count &&
        (narrow ? (
          <span
            className="inline-flex items-center rounded-full bg-canvas px-2 py-0.5 text-[10px] font-medium text-muted"
            title={count.text}
          >
            <span aria-hidden="true">{count.value ?? '…'}</span>
            <span className="sr-only">{count.text}</span>
          </span>
        ) : (
          <span className="text-[11px] text-muted">{count.text}</span>
        ))}
      {trailing && <span className="ml-auto inline-flex items-center gap-2">{trailing}</span>}
    </div>
  )
}
