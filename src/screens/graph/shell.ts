import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  getCodeArtifact,
  getDocument,
  getEntity,
  getFile,
  getMemory,
  getPlan,
  getProject,
  getSkill,
  getSubgraph,
  getTask,
} from '../../api/client'
import type { GraphNodeRecord, GraphNodeType } from '../../api/types'
import type { CapabilityState } from '../../hooks/useCapabilities'
import { featureState } from '../../hooks/useCapabilities'
import { asNumber, nodeNumber } from '../../lib/format'
import { nodeTypeLabel, parseGraphNodeId } from '../../lib/graphStyle'
import {
  type GraphFocus,
  type GraphRoute,
  graphRouteHref,
  navigate,
  primaryFocus,
  pushNavigate,
  replaceNavigate,
} from '../../router'
import { typeDisabledByCapability } from './clusters'
import type { BrowserCollection } from './columns'
import { browserCollectionFromParam, browserTypeForNodeType } from './columns'
import type { useMergedGraph } from './patching'
import { type GraphLayoutState, readGraphPrefs, saveGraphPrefs } from './state'

export function useBrowserSelect({
  merge,
  selectNode,
  setBrowseNotice,
  route,
  selectedRef,
}: {
  merge: ReturnType<typeof useMergedGraph>
  selectNode: (id: string) => void
  setBrowseNotice: (notice: string | null) => void
  route: GraphRoute
  selectedRef?: React.RefObject<GraphNodeRecord | null>
}): {
  onDockClickCapture: (event: React.MouseEvent) => void
  selectRecord: (
    type: GraphNodeType,
    id: number,
    label?: string,
    planAnchorId?: number | null,
  ) => void
  handleRecordCreated: (type: GraphNodeType, id: number, label?: string) => Promise<void>
} {
  const handleBrowserSelect = useCallback(
    async (type: GraphNodeType, id: number, rowLabel?: string, taskPlanId?: number | null) => {
      // Selection writes the url (push): browser + browserId open
      // the detail in front of that collection's browser, so Back
      // steps detail to browser to overview. Re-picking the record
      // already showing toggles it off and clears browserId.
      const selectInPlace = (nodeId: string) => {
        const alreadyShowing = selectedRef?.current?.id === nodeId
        selectNode(nodeId)
        if (alreadyShowing) {
          pushNavigate(graphRouteHref(route, { browserId: null, browserIdRaw: null }))
        } else {
          pushNavigate(
            graphRouteHref(route, {
              browser: browserTypeForNodeType(type),
              browserId: id,
              browserIdRaw: directBrowserIdRaw(type, id),
              // A task selection carries its plan as the anchor, so a
              // reload can tell task <id> from plan <id> with no
              // in-session context.
              ...(type === 'task'
                ? {
                    planAnchorId:
                      taskPlanId ??
                      (merge.mergedNodes.find((node) => node.id === nodeId)?.data.plan_id as
                        | number
                        | undefined) ??
                      route.planAnchorId ??
                      null,
                  }
                : { planAnchorId: null }),
            }),
          )
        }
      }
      const nodeId = `${type}_${id}`
      // Hopping between focused projects: a different project than
      // the current focus changes the neighbourhood (focus), it is
      // not an out-of-scope pick.
      const routePrimary = primaryFocus(route)
      if (
        type === 'project' &&
        routePrimary?.type === 'project' &&
        routePrimary.id !== id &&
        !merge.mergedNodes.some((node) => node.id === nodeId)
      ) {
        pushNavigate(graphRouteHref(route, { focus: { type: 'project', id }, depth: 1 }))
        return
      }
      if (merge.mergedNodes.some((node) => node.id === nodeId)) {
        selectInPlace(nodeId)
        return
      }
      let label = rowLabel ?? `${nodeTypeLabel(type)} #${id}`
      try {
        const incoming = await getSubgraph({ nodeId, depth: 1, maxNodes: 25 })
        label = incoming.nodes.find((node) => node.id === nodeId)?.label ?? label
        if (merge.addGraphNodes(incoming.nodes, incoming.edges, nodeId)) {
          selectInPlace(nodeId)
          return
        }
      } catch {
        // Fall through to adding the picked record on its own below.
      }
      // The subgraph fetch failed or did not carry the record (lagging
      // graph endpoint): add the picked record itself, labelled from its
      // row, so the inspector can still open it in place.
      const fallbackNode: GraphNodeRecord = { id: nodeId, type, label, data: {} }
      if (merge.addGraphNodes([fallbackNode], [], nodeId)) {
        selectInPlace(nodeId)
        return
      }
      setBrowseNotice(label)
    },
    [
      merge.addGraphNodes,
      merge.mergedNodes,
      selectNode,
      setBrowseNotice,
      route,
      selectedRef?.current?.id,
    ],
  )

  const onDockClickCapture = (event: React.MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return
    }
    const anchor = (event.target as HTMLElement).closest('a[href]') as HTMLAnchorElement | null
    if (anchor === null) return
    const href = anchor.getAttribute('href') ?? ''
    if (!href.startsWith('#/graph?')) return
    const params = new URLSearchParams(href.slice('#/graph?'.length))
    // Panel-internal links carry their collection; graph navigation
    // links (Open graph, focus) do not and must navigate normally.
    // Plan and task links alike select in place: selection shows the
    // detail without writing a focus parameter or re-anchoring the
    // camera (the board keys off the in-place selection). Focus is
    // the explicit Focus neighbourhood control on the detail itself.
    if (params.get('browser') === null) return
    const parsed = parseGraphNodeId(params.get('node') ?? '')
    if (parsed === null) return
    // A cross-link to the record already showing in the detail
    // surface (record links) navigates normally
    // instead of toggling its own selection off.
    if (selectedRef?.current?.id === `${parsed.type}_${parsed.id}`) return
    event.preventDefault()
    const rowLabel = anchor.textContent?.replace(/\s+/g, ' ').trim().slice(0, 80)
    void handleBrowserSelect(
      parsed.type,
      parsed.id,
      rowLabel && rowLabel !== '' ? rowLabel : undefined,
    )
  }
  // Create-reveal: fetch the new record's neighbourhood slice, honour
  // the merged-graph scope (browser list filters never hide a record
  // from the graph), then select it in place (pan + detail). When
  // scope hides it, say so via the notice instead of silently staying put.
  const handleRecordCreated = useCallback(
    async (type: GraphNodeType, id: number, label?: string) => {
      const nodeId = `${type}_${id}`
      const revealCreated = () => {
        selectNode(nodeId)
        pushNavigate(
          graphRouteHref(route, {
            browser: browserTypeForNodeType(type),
            browserId: id,
            browserIdRaw: directBrowserIdRaw(type, id),
          }),
        )
      }
      if (merge.mergedNodes.some((node) => node.id === nodeId)) {
        revealCreated()
        return
      }
      try {
        const incoming = await getSubgraph({ nodeId, depth: 1, maxNodes: 25 })
        const node = incoming.nodes.find((candidate) => candidate.id === nodeId)
        const displayLabel = label ?? node?.label ?? `${nodeTypeLabel(type)} #${id}`
        if (node && merge.addGraphNodes(incoming.nodes, incoming.edges, nodeId)) {
          revealCreated()
          return
        }
        setBrowseNotice(displayLabel)
      } catch {
        const fallbackNode: GraphNodeRecord = {
          id: nodeId,
          type,
          label: label ?? `${nodeTypeLabel(type)} #${id}`,
          data: {},
        }
        if (merge.addGraphNodes([fallbackNode], [], nodeId)) {
          revealCreated()
          return
        }
        setBrowseNotice(label ?? `${nodeTypeLabel(type)} #${id}`)
      }
    },
    [merge, route, selectNode, setBrowseNotice],
  )

  return { onDockClickCapture, selectRecord: handleBrowserSelect, handleRecordCreated }
}

/** The plan/task the hosted synthesis should key the board to: the
 *  route focus first, else the in-place selection. */
export function selectedPlanTaskFor(
  route: GraphRoute,
  effectiveNode: GraphNodeRecord | null,
): { planId: number | null; taskId: number | null } {
  const primary = primaryFocus(route)
  return {
    planId:
      effectiveNode?.type === 'plan'
        ? (nodeNumber(effectiveNode.id) ?? null)
        : effectiveNode?.type === 'task'
          ? (asNumber(effectiveNode.data.plan_id) ?? (primary?.type === 'plan' ? primary.id : null))
          : null,
    taskId: effectiveNode?.type === 'task' ? nodeNumber(effectiveNode.id) : null,
  }
}

export const COLLECTION_NODE_TYPES: Record<string, GraphNodeType | 'session' | null> = {
  memories: 'memory',
  projects: 'project',
  documents: 'document',
  code: 'code_artifact',
  files: 'file',
  skills: 'skill',
  entities: 'entity',
  plans: 'plan',
  sessions: 'session',
  search: null,
}

const NODE_TYPE_PREFIXES: Record<string, GraphNodeType> = {
  memory: 'memory',
  project: 'project',
  document: 'document',
  code_artifact: 'code_artifact',
  file: 'file',
  skill: 'skill',
  entity: 'entity',
  plan: 'plan',
  task: 'task',
}

/**
 * The browserId to write for a DIRECT selection (canvas click,
 * in-view row, browser row): always the BARE numeric id. The
 * `browser` parameter already carries the type context, so
 * `browser=plans&browserId=136` addresses plan 136 directly — a
 * `<type>_` prefix would be redundant and is never written.
 * Disambiguation exists only for type-less bare ids (no browser
 * context), which the probe resolves against every collection.
 */
export function directBrowserIdRaw(type: GraphNodeType, id: number): string {
  void type
  return String(id)
}

/**
 * Resolve the addressed detail (browserId) to a graph node, or to
 * an explicit mismatch message. A bare numeric id cannot be routed
 * on its own: with a browser parameter the collection types it;
 * without one it is inferred from the current view, and ambiguity
 * or absence is reported rather than silently falling back.
 */
export interface BareIdHit {
  type: GraphNodeType
  id: number
  label: string
  planId?: number
}

export function resolveUrlDetail(
  route: GraphRoute,
  mergedNodes: GraphNodeRecord[],
  planContextTask?: { planId: number; taskId: number } | null,
  capabilitiesReady = true,
  bareHits: BareIdHit[] | null = null,
): {
  nodeId: string | null
  mismatch: string | null
  candidates?: (BareIdHit & { planId?: number })[] | null
  pending?: boolean
  canonical?: { browser: string; id: number; planId?: number } | null
} {
  const raw = route.browserIdRaw
  if (raw === null) return { nodeId: null, mismatch: null }
  const expected: GraphNodeType | 'session' | null =
    route.browser !== null ? (COLLECTION_NODE_TYPES[route.browser] ?? null) : null
  const expectedLabel =
    expected === 'session'
      ? 'session'
      : expected !== null
        ? nodeTypeLabel(expected).toLowerCase()
        : null
  const typed = /^([a-z_]+)_(\d+)$/.exec(raw)
  if (typed !== null) {
    const askedType = NODE_TYPE_PREFIXES[typed[1] ?? ''] ?? null
    // The plans collection hosts both plans and tasks: a typed
    // plan/task id names its record exactly, so it resolves
    // straight to that detail and is never ambiguous, even when
    // a plan and a task share the numeric id in this view.
    if (expected === 'plan' && (askedType === 'plan' || askedType === 'task')) {
      return { nodeId: raw, mismatch: null }
    }
    if (expected !== null && askedType !== expected) {
      const askedLabel = askedType !== null ? nodeTypeLabel(askedType).toLowerCase() : 'untyped'
      return {
        nodeId: null,
        mismatch: `An ${askedLabel} id was requested inside a ${expectedLabel} detail (${raw}).`,
      }
    }
    return { nodeId: raw, mismatch: null }
  }
  const numeric = route.browserId
  if (numeric === null) {
    return {
      nodeId: null,
      mismatch: `${raw} was requested as a record id inside a ${expectedLabel ?? 'untyped'} detail, but it is not a numeric id.`,
    }
  }
  if (expected === 'session') return { nodeId: null, mismatch: null }
  if (expected === 'plan') {
    // The plans collection holds both plans and tasks, so a bare id
    // is ambiguous on its own: the focussed node disambiguates,
    // then the current view, then the legacy plan-anchor default.
    const focus = primaryFocus(route)
    // Back-to-plan writes browserId=<plan> over a task focus; the
    // in-session context names that intent explicitly.
    if (
      planContextTask !== null &&
      planContextTask !== undefined &&
      focus?.type === 'task' &&
      planContextTask.taskId === focus.id &&
      numeric === planContextTask.planId
    ) {
      return { nodeId: `plan_${numeric}`, mismatch: null }
    }
    if (
      focus !== null &&
      focus.id === numeric &&
      (focus.type === 'plan' || focus.type === 'task')
    ) {
      return { nodeId: `${focus.type}_${numeric}`, mismatch: null }
    }
    // Selection writes carry the task's plan as the anchor
    // (browserId=<task>&planAnchorId=<plan>): the anchor is not the
    // addressed id, so the addressed record is the task.
    if (route.planAnchorId !== null && numeric !== route.planAnchorId) {
      return { nodeId: `task_${numeric}`, mismatch: null }
    }
    // Exact id collision (plan and task share the numeric id): a
    // task selection in this session carries its plan anchor and
    // context, which together name the task; without them the
    // plans type context addresses the plan (below).
    if (
      planContextTask !== null &&
      planContextTask !== undefined &&
      planContextTask.taskId === numeric &&
      route.planAnchorId !== null
    ) {
      return { nodeId: `task_${numeric}`, mismatch: null }
    }
    const hasPlan = mergedNodes.some((node) => node.id === `plan_${numeric}`)
    const hasTask = mergedNodes.some((node) => node.id === `task_${numeric}`)
    // Legacy anchor links addressed browserId=<plan> beside a task
    // focus: the focus is the detail unless the addressed id is
    // itself a task in the view (a fresh selection write).
    if (focus?.type === 'task' && !(hasTask && !hasPlan)) {
      return { nodeId: `task_${focus.id}`, mismatch: null }
    }
    // Type context present (browser=plans): the bare id is the
    // plan. No prefix, no disambiguation — a task sharing this id
    // in the view does not block the plan.
    return { nodeId: `plan_${numeric}`, mismatch: null }
  }
  if (expected !== null) return { nodeId: `${expected}_${numeric}`, mismatch: null }
  // A bare id (no browser type) is resolved against every
  // collection on the server, never against the currently
  // enabled view types: the view may simply not include the
  // collection the id belongs to, and guessing from it picks
  // the wrong record. Until discovery settles and the probe
  // lands the resolution is pending — callers render a neutral
  // loading state, never a mismatch or a placeholder detail.
  if (!capabilitiesReady || bareHits === null) {
    return { nodeId: null, mismatch: null, pending: true }
  }
  if (bareHits.length === 1) {
    const hit = bareHits[0] as BareIdHit
    return {
      nodeId: `${hit.type}_${hit.id}`,
      mismatch: null,
      canonical: {
        browser: browserTypeForNodeType(hit.type),
        id: hit.id,
        ...(hit.planId !== undefined ? { planId: hit.planId } : {}),
      },
    }
  }
  if (bareHits.length > 1) {
    return { nodeId: null, mismatch: null, candidates: bareHits }
  }
  return {
    nodeId: null,
    mismatch: `No record with id ${numeric} exists in any collection.`,
  }
}

const bareProbeCache = new Map<string, BareIdHit[]>()

/** Test hygiene: probe results are session state. */
export function resetBareIdProbeCache(): void {
  bareProbeCache.clear()
}

function bareRecordLabel(record: unknown, type: GraphNodeType, id: number): string {
  if (record !== null && typeof record === 'object') {
    const fields = record as Record<string, unknown>
    for (const key of ['title', 'name', 'filename']) {
      const value = fields[key]
      if (typeof value === 'string' && value !== '') return value
    }
  }
  return `${nodeTypeLabel(type)} #${id}`
}

const BARE_PROBE_FETCHERS: {
  type: GraphNodeType
  fetch: (id: number, signal: AbortSignal) => Promise<unknown>
}[] = [
  { type: 'memory', fetch: (id, signal) => getMemory(id, signal) },
  { type: 'project', fetch: (id, signal) => getProject(id, signal) },
  { type: 'entity', fetch: (id, signal) => getEntity(id, signal) },
  { type: 'document', fetch: (id, signal) => getDocument(id, signal) },
  { type: 'code_artifact', fetch: (id, signal) => getCodeArtifact(id, signal) },
  { type: 'file', fetch: (id, signal) => getFile(id, signal) },
  { type: 'skill', fetch: (id, signal) => getSkill(id, signal) },
  { type: 'plan', fetch: (id, signal) => getPlan(id, signal) },
  { type: 'task', fetch: (id, signal) => getTask(id, signal) },
]

/**
 * Resolve a bare browserId (no collection named) by probing every
 * capability-enabled collection for that id. Sessions are never
 * probed: a bare id is never inferred to be a session.
 */
export function useBareBrowserIdProbe(
  route: GraphRoute,
  capabilities: CapabilityState,
): { status: 'idle' | 'pending' | 'done'; hits: BareIdHit[] } {
  const enabledTypes = useMemo(
    () =>
      BARE_PROBE_FETCHERS.filter(({ type }) => !typeDisabledByCapability(type, capabilities)).map(
        ({ type }) => type,
      ),
    [capabilities],
  )
  const active = route.browser === null && primaryFocus(route) === null && route.browserId !== null
  const id = route.browserId
  const cacheKey = active && id !== null ? `${id}:${enabledTypes.join(',')}` : null
  const [state, setState] = useState<{ key: string; hits: BareIdHit[] } | null>(null)
  const ready = capabilities.status === 'ready'
  useEffect(() => {
    if (!active || id === null || cacheKey === null || !ready) return
    const cached = bareProbeCache.get(cacheKey)
    if (cached !== undefined) {
      setState({ key: cacheKey, hits: cached })
      return
    }
    const controller = new AbortController()
    let cancelled = false
    void (async () => {
      const fetchers = BARE_PROBE_FETCHERS.filter(({ type }) => enabledTypes.includes(type))
      const results = await Promise.all(
        fetchers.map(async ({ type, fetch }) => {
          try {
            const record = await fetch(id, controller.signal)
            const planId =
              type === 'task' &&
              record !== null &&
              typeof record === 'object' &&
              typeof (record as { plan_id?: unknown }).plan_id === 'number'
                ? (record as { plan_id: number }).plan_id
                : undefined
            return {
              type,
              id,
              label: bareRecordLabel(record, type, id),
              ...(planId !== undefined ? { planId } : {}),
            } satisfies BareIdHit
          } catch {
            return null
          }
        }),
      )
      if (cancelled || controller.signal.aborted) return
      const hits = results.filter((hit): hit is BareIdHit => hit !== null)
      bareProbeCache.set(cacheKey, hits)
      setState({ key: cacheKey, hits })
    })()
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [active, cacheKey, enabledTypes, id, ready])
  if (!active) return { status: 'idle', hits: [] }
  if (!ready || cacheKey === null) return { status: 'pending', hits: [] }
  const cached = bareProbeCache.get(cacheKey)
  if (cached !== undefined) return { status: 'done', hits: cached }
  if (state?.key === cacheKey) return { status: 'done', hits: state.hits }
  return { status: 'pending', hits: [] }
}

/**
 * The url is the source of truth for the addressed detail: sync
 * canvas selection from browserId (including Back/Forward), and
 * clear it when history steps away from a detail entry.
 */
export function useUrlDetailSelection({
  route,
  mergedNodes,
  planContextTask,
  capabilitiesReady,
  bareHits,
  setSelectedNodeId,
  clearSelection,
  setLeftView,
}: {
  route: GraphRoute
  mergedNodes: GraphNodeRecord[]
  planContextTask?: { planId: number; taskId: number } | null
  capabilitiesReady?: boolean
  bareHits?: BareIdHit[] | null
  setSelectedNodeId: (id: string | null) => void
  clearSelection: () => void
  setLeftView: (view: 'browser' | 'detail') => void
}) {
  const resolved = useMemo(
    () =>
      resolveUrlDetail(
        route,
        mergedNodes,
        planContextTask,
        capabilitiesReady ?? true,
        bareHits ?? null,
      ),
    [
      route.browserIdRaw,
      route.browserId,
      route.browser,
      mergedNodes,
      planContextTask,
      capabilitiesReady,
      bareHits,
      route,
    ],
  )
  const prevNodeIdRef = useRef<string | null>(null)
  const primary = primaryFocus(route)
  useEffect(() => {
    if (resolved.nodeId !== null) {
      setSelectedNodeId(resolved.nodeId)
      prevNodeIdRef.current = resolved.nodeId
      return
    }
    if (prevNodeIdRef.current !== null) {
      prevNodeIdRef.current = null
      clearSelection()
      // A focussed record keeps its detail; the browser returns
      // only when nothing focussed is showing.
      if (route.browser !== null && primary === null) setLeftView('browser')
    }
  }, [resolved.nodeId, route.browser, primary, setSelectedNodeId, clearSelection, setLeftView])
  // A unique bare-id hit rewrites the address to its canonical
  // collection (replace, so the untyped form leaves no history
  // entry of its own).
  const canonical = resolved.canonical
  useEffect(() => {
    if (canonical && route.browser === null) {
      replaceNavigate(
        graphRouteHref(route, {
          browser: canonical.browser,
          browserId: canonical.id,
          ...(canonical.planId !== undefined ? { planAnchorId: canonical.planId } : {}),
        }),
      )
    }
  }, [canonical, route])
  return resolved
}

export type GraphSurfaceKey = 'stream' | 'detail' | 'board' | 'browser' | 'inView' | 'focus'

export function useGraphEscapeStack({
  layout,
  setLayout,
  browseCollection,
  setBrowseCollection,
  leftView,
  detailVisible,
  effectiveNodeRef,
  route,
  backToPlanRef,
  planContextTask,
  onCloseDetail,
  boardPlanId,
  onCloseBoard,
  surfaceTouched,
  onClearFocus,
}: {
  layout: GraphLayoutState
  setLayout: React.Dispatch<React.SetStateAction<GraphLayoutState>>
  browseCollection: string
  setBrowseCollection: React.Dispatch<React.SetStateAction<BrowserCollection | ''>>
  leftView: 'browser' | 'detail'
  detailVisible: boolean
  effectiveNodeRef: React.RefObject<GraphNodeRecord | null>
  route: GraphRoute
  backToPlanRef: React.RefObject<(planId: number, fromTaskId?: number) => void>
  planContextTask?: { planId: number; taskId: number } | null
  onCloseDetail: () => void
  boardPlanId: number | null
  onCloseBoard: () => void
  /**
   * Last-interacted stamps per surface (higher = more recent). Escape
   * dismisses the most recently touched open surface; ties fall back
   * to the fixed priority order below.
   */
  surfaceTouched?: Readonly<Partial<Record<GraphSurfaceKey, number>>>
  onClearFocus?: () => void
}): void {
  // Stepwise, innermost first: activity stream, task to plan, the
  // detail surface (back to the remembered browser), the browser
  // surface, then In this view. Focus returns to each surface's
  // trigger after its step.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (event.defaultPrevented || event.repeat) return
      const target = event.target as HTMLElement | null
      if (typeof target?.closest === 'function' && target.closest('[data-budget-help-root]')) return
      const escapeNode = effectiveNodeRef.current
      // Task-to-plan only while the task detail is actually open; after
      // it closes, the route focus may still name the task (selection is
      // in-place now) and must not re-open the plan on the next Escape.
      const escapePlanId =
        leftView === 'detail' && detailVisible
          ? escapeNode?.type === 'task'
            ? (asNumber(escapeNode.data.plan_id) ?? planContextTask?.planId ?? route.planAnchorId)
            : escapeNode === null && primaryFocus(route)?.type === 'task'
              ? (planContextTask?.planId ?? route.planAnchorId)
              : null
          : null
      const priority: GraphSurfaceKey[] = [
        'stream',
        'detail',
        'board',
        'browser',
        'inView',
        'focus',
      ]
      const open: GraphSurfaceKey[] = []
      if (layout.streamOpen) open.push('stream')
      if (leftView === 'detail' && detailVisible) open.push('detail')
      if (boardPlanId !== null) open.push('board')
      if (leftView === 'browser' && layout.leftOpen && browseCollection !== '') open.push('browser')
      if (layout.inViewOpen) open.push('inView')
      if (
        primaryFocus(route) !== null &&
        route.browserIdRaw === null &&
        onClearFocus !== undefined
      ) {
        open.push('focus')
      }
      if (open.length === 0) return
      const touched = surfaceTouched ?? {}
      let chosen = open[0]
      if (chosen === undefined) return
      for (const key of open.slice(1)) {
        const ts = touched[key] ?? 0
        const bestTs = touched[chosen] ?? 0
        if (ts > bestTs || (ts === bestTs && priority.indexOf(key) < priority.indexOf(chosen))) {
          chosen = key
        }
      }
      switch (chosen) {
        case 'stream': {
          setLayout((current) => ({ ...current, streamOpen: false }))
          document.getElementById('toggle-stream-panel')?.focus()
          break
        }
        case 'detail': {
          if (escapePlanId !== null) {
            backToPlanRef.current(
              escapePlanId,
              escapeNode?.type === 'task'
                ? (nodeNumber(escapeNode.id) ?? undefined)
                : primaryFocus(route)?.type === 'task'
                  ? (primaryFocus(route)?.id ?? undefined)
                  : undefined,
            )
          } else {
            onCloseDetail()
          }
          break
        }
        case 'board': {
          onCloseBoard()
          break
        }
        case 'browser': {
          const closed = browseCollection
          setBrowseCollection('')
          navigate(graphRouteHref(route, { browser: null }))
          setLayout((current) => ({ ...current, leftOpen: false }))
          document.getElementById(`sidebar-type-${closed}`)?.focus()
          break
        }
        case 'inView': {
          setLayout((current) => ({ ...current, inViewOpen: false }))
          document.getElementById('toggle-inview-panel')?.focus()
          break
        }
        case 'focus': {
          onClearFocus?.()
          break
        }
      }
      event.stopPropagation()
      event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [
    layout,
    browseCollection,
    leftView,
    detailVisible,
    route,
    setLayout,
    setBrowseCollection,
    effectiveNodeRef,
    backToPlanRef,
    onCloseDetail,
    boardPlanId,
    onCloseBoard,
    planContextTask?.planId,
    surfaceTouched,
    onClearFocus,
  ])
}

/**
 * The left column's one-surface state: browser XOR detail. The
 * browser collection is remembered while the detail shows so
 * reopening restores type, filters and page. A browser-param
 * change after mount (rail, search toggle) opens the browser; the
 * initial deep link does not override a focused record's detail.
 * A sessions deep link opens the session detail, and losing it
 * (delete/close) restores the sessions browser.
 */
function focusKeyOf(candidate: GraphFocus | null): string | null {
  return candidate === null ? null : `${candidate.type}_${candidate.id}`
}

export function useLeftSurface(
  route: GraphRoute,
  capabilities: CapabilityState,
  setLayout: React.Dispatch<React.SetStateAction<GraphLayoutState>>,
) {
  const [browseCollection, setBrowseCollection] = useState<BrowserCollection | ''>(() =>
    browserCollectionFromParam(route.browser),
  )
  const [leftView, setLeftView] = useState<'browser' | 'detail'>(() =>
    primaryFocus(route) !== null ? 'detail' : 'browser',
  )
  // Sessions resolve only when addressed as sessions: a bare
  // browserId with no browser is never inferred to be a session.
  const sessionInspectorActive =
    route.browserId !== null &&
    primaryFocus(route) === null &&
    route.browser === 'sessions' &&
    featureState(capabilities, 'sessions') === 'enabled'
  const prevBrowserRef = useRef(route.browser)
  useEffect(() => {
    setBrowseCollection(browserCollectionFromParam(route.browser))
    if (route.browser) {
      setLayout((current) => (current.leftOpen ? current : { ...current, leftOpen: true }))
      // A detail addressed alongside the browser stays in front.
      if (
        prevBrowserRef.current !== route.browser &&
        route.browserId === null &&
        route.browserIdRaw === null
      ) {
        setLeftView('browser')
      }
    }
    prevBrowserRef.current = route.browser
  }, [route.browser, setLayout, route.browserId, route.browserIdRaw])
  useEffect(() => {
    // Any addressed detail (sessions included) opens in front of
    // its browser; the typed-but-invalid form opens there too so
    // the mismatch message has a surface to render in.
    if (route.browserIdRaw !== null) {
      setLeftView('detail')
      setLayout((current) => (current.leftOpen ? current : { ...current, leftOpen: true }))
    }
  }, [route.browserIdRaw, setLayout])
  // Navigating to a focused record (deep link, focus link, history)
  // swaps the surface to its detail; returning to overview does not
  // (selection persists there by design).
  const primary = primaryFocus(route)
  const prevFocusKeyRef = useRef(focusKeyOf(primary))
  useEffect(() => {
    const key = focusKeyOf(primary)
    if (key !== null && key !== prevFocusKeyRef.current) {
      setLeftView('detail')
      setLayout((current) => (current.leftOpen ? current : { ...current, leftOpen: true }))
    }
    prevFocusKeyRef.current = key
  }, [primary, setLayout])
  const prevSessionActiveRef = useRef(sessionInspectorActive)
  useEffect(() => {
    const wasActive = prevSessionActiveRef.current
    prevSessionActiveRef.current = sessionInspectorActive
    if (wasActive && !sessionInspectorActive && browseCollection === 'sessions') {
      setLeftView('browser')
      setLayout((current) => ({ ...current, leftOpen: true }))
    }
  }, [sessionInspectorActive, browseCollection, setLayout])
  return { browseCollection, setBrowseCollection, leftView, setLeftView, sessionInspectorActive }
}

/**
 * Related-entity names for the entity detail: the hosted list
 * page's summaries (already loaded) overlaid with the merged
 * graph's own entity nodes — never a fetch for an unselected record.
 */
export function useEntitySummaries(mergedNodes: GraphNodeRecord[]) {
  const [listEntitySummaries, setListEntitySummaries] = useState<
    Map<number, import('../../api/types').EntitySummary>
  >(() => new Map())
  const entitySummaries = useMemo(() => {
    const map = new Map(listEntitySummaries)
    for (const node of mergedNodes) {
      if (node.type !== 'entity') continue
      const id = nodeNumber(node.id)
      if (id === null || map.has(id)) continue
      map.set(id, {
        id,
        name: node.label,
        entity_type: typeof node.data.entity_type === 'string' ? node.data.entity_type : 'Other',
      } as import('../../api/types').EntitySummary)
    }
    return map
  }, [mergedNodes, listEntitySummaries])
  const onListSummaries = useCallback(
    (page: Map<number, import('../../api/types').EntitySummary>) =>
      setListEntitySummaries((prev) => new Map([...prev, ...page])),
    [],
  )
  return { entitySummaries, onListSummaries }
}

/** Closing the detail surface: back to the remembered browser, or
 *  close the column; focus returns to the surface's trigger. */
export function useCloseDetail({
  sessionInspectorActive,
  route,
  browseCollection,
  clearSelection,
  setLeftView,
  setLayout,
}: {
  sessionInspectorActive: boolean
  route: GraphRoute
  browseCollection: BrowserCollection | ''
  clearSelection: () => void
  setLeftView: (view: 'browser' | 'detail') => void
  setLayout: React.Dispatch<React.SetStateAction<GraphLayoutState>>
}) {
  return useCallback(() => {
    if (route.browserIdRaw !== null) {
      // Closing an addressed detail removes browserId (push, so
      // Forward retraces): the browser behind it, if any, shows.
      pushNavigate(graphRouteHref(route, { browserId: null, browserIdRaw: null }))
      clearSelection()
      if (route.browser !== null) {
        setLeftView('browser')
        document.getElementById(`sidebar-type-${route.browser}`)?.focus()
      } else {
        setLayout((current) => ({ ...current, leftOpen: false }))
        document.getElementById('toggle-stream-panel')?.focus()
      }
      return
    }
    if (sessionInspectorActive) {
      navigate(graphRouteHref(route, { browserId: null }))
    }
    clearSelection()
    if (browseCollection !== '') {
      setLeftView('browser')
      document.getElementById(`sidebar-type-${browseCollection}`)?.focus()
    } else {
      setLayout((current) => ({ ...current, leftOpen: false }))
      document.getElementById('toggle-stream-panel')?.focus()
    }
  }, [sessionInspectorActive, route, browseCollection, clearSelection, setLeftView, setLayout])
}

/**
 * Persisted graph filter preferences as an overlay route: when the
 * address does not carry hide/hideEdges, stored preferences apply
 * (overview and focused alike); when the address does carry them,
 * they are saved back (and clearing them in the UI clears storage).
 */
export function useGraphFilterPrefs(routeProp: GraphRoute): GraphRoute {
  const [filterPrefs] = useState(readGraphPrefs)
  const route = useMemo<GraphRoute>(() => {
    const params = new URLSearchParams(window.location.hash.split('?')[1] ?? '')
    return {
      ...routeProp,
      hiddenNodeTypes: params.has('hide') ? routeProp.hiddenNodeTypes : filterPrefs.hiddenNodeTypes,
      hiddenEdgeGroups: params.has('hideEdges')
        ? routeProp.hiddenEdgeGroups
        : filterPrefs.hiddenEdgeGroups,
    }
  }, [routeProp, filterPrefs])
  const prevPrefsPresentRef = useRef({ hide: false, hideEdges: false })
  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.split('?')[1] ?? '')
    const present = { hide: params.has('hide'), hideEdges: params.has('hideEdges') }
    const prev = prevPrefsPresentRef.current
    if (present.hide) saveGraphPrefs({ hiddenNodeTypes: route.hiddenNodeTypes })
    else if (prev.hide) saveGraphPrefs({ hiddenNodeTypes: [] })
    if (present.hideEdges) saveGraphPrefs({ hiddenEdgeGroups: route.hiddenEdgeGroups })
    else if (prev.hideEdges) saveGraphPrefs({ hiddenEdgeGroups: [] })
    prevPrefsPresentRef.current = present
  }, [route])
  return route
}

/**
 * Canvas selection state: the selected node id, clearing it (with
 * the dismiss latch the fallback detail reads), and selecting —
 * which always lands in the left detail surface and opens the
 * column to show it. Re-clicking the selected node toggles off.
 */
export function useCanvasSelection({
  inspectorDismissedRef,
  captureRef,
  setBrowseNotice,
  sheetLayout,
  setLeftView,
  setLayout,
}: {
  inspectorDismissedRef: React.RefObject<boolean>
  captureRef: React.RefObject<() => void>
  setBrowseNotice: (notice: string | null) => void
  sheetLayout: boolean
  setLeftView: (view: 'browser' | 'detail') => void
  setLayout: React.Dispatch<React.SetStateAction<GraphLayoutState>>
}) {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const [, setInspectorDismissTick] = useState(0)
  const clearSelection = useCallback(() => {
    inspectorDismissedRef.current = true
    // The selection may already be null (route-focused detail), so
    // force the render that hides the fallback detail panel.
    setInspectorDismissTick((tick) => tick + 1)
    setSelectedNodeId(null)
  }, [inspectorDismissedRef])
  const selectNode = useCallback(
    (id: string) => {
      if (id === selectedNodeId) {
        // Clicking the selected node again closes its detail.
        clearSelection()
        return
      }
      captureRef.current?.()
      inspectorDismissedRef.current = false
      setBrowseNotice(null)
      setSelectedNodeId(id)
      // Selection always lands in the left detail surface (the
      // browser closes behind it; its state is remembered), and
      // the column opens to show it even when it was closed.
      setLeftView('detail')
      setLayout((current) => ({
        ...current,
        leftOpen: true,
        ...(sheetLayout ? { streamOpen: false } : {}),
      }))
    },
    [
      captureRef,
      clearSelection,
      selectedNodeId,
      sheetLayout,
      setLeftView,
      setLayout,
      inspectorDismissedRef,
      setBrowseNotice,
    ],
  )
  return { selectedNodeId, setSelectedNodeId, clearSelection, selectNode }
}
