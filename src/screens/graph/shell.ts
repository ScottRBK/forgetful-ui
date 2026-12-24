import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getSubgraph } from '../../api/client'
import type { GraphNodeRecord, GraphNodeType } from '../../api/types'
import type { CapabilityState } from '../../hooks/useCapabilities'
import { featureState } from '../../hooks/useCapabilities'
import { asNumber, nodeNumber } from '../../lib/format'
import { nodeTypeLabel, parseGraphNodeId } from '../../lib/graphStyle'
import {
  type GraphRoute,
  graphRouteHref,
  navigate,
  pushNavigate,
  replaceNavigate,
} from '../../router'
import type { BrowserCollection } from './columns'
import { browserCollectionFromParam } from './columns'
import type { useMergedGraph } from './patching'
import { type GraphLayoutState, panelFilteredNodes, readGraphPrefs, saveGraphPrefs } from './state'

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
  selectRecord: (type: GraphNodeType, id: number, label?: string) => void
  handleRecordCreated: (type: GraphNodeType, id: number, label?: string) => Promise<void>
} {
  const handleBrowserSelect = useCallback(
    async (type: GraphNodeType, id: number, rowLabel?: string) => {
      const selectPlanInPlace = (nodeId: string) => {
        selectNode(nodeId)
        // Selection state, not focus: record which plan the browser
        // is anchored to so its tasks resolve their back affordance.
        replaceNavigate(graphRouteHref(route, { browser: 'plans', browserId: id }))
      }
      const nodeId = `${type}_${id}`
      // Hopping between focused projects: a different project than
      // the current focus changes the neighbourhood (focus), it is
      // not an out-of-scope pick.
      if (
        type === 'project' &&
        route.focus?.type === 'project' &&
        route.focus.id !== id &&
        !merge.mergedNodes.some((node) => node.id === nodeId)
      ) {
        pushNavigate(graphRouteHref(route, { focus: { type: 'project', id }, depth: 1 }))
        return
      }
      if (merge.mergedNodes.some((node) => node.id === nodeId)) {
        type === 'plan' ? selectPlanInPlace(nodeId) : selectNode(nodeId)
        return
      }
      let label = rowLabel ?? `${nodeTypeLabel(type)} #${id}`
      try {
        const incoming = await getSubgraph({ nodeId, depth: 1, maxNodes: 25 })
        label = incoming.nodes.find((node) => node.id === nodeId)?.label ?? label
        if (merge.addGraphNodes(incoming.nodes, incoming.edges, nodeId)) {
          type === 'plan' ? selectPlanInPlace(nodeId) : selectNode(nodeId)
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
        type === 'plan' ? selectPlanInPlace(nodeId) : selectNode(nodeId)
        return
      }
      setBrowseNotice(label)
    },
    [merge.addGraphNodes, merge.mergedNodes, selectNode, setBrowseNotice, route],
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
    // surface ('Open in Entities' and kin) navigates normally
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
  // the open panel's filter predicate and merged-graph scope, then
  // select it in place (pan + detail). When a filter/scope hides it,
  // say so via the notice instead of silently staying put.
  const handleRecordCreated = useCallback(
    async (type: GraphNodeType, id: number, label?: string) => {
      const nodeId = `${type}_${id}`
      if (merge.mergedNodes.some((node) => node.id === nodeId)) {
        selectNode(nodeId)
        return
      }
      try {
        const incoming = await getSubgraph({ nodeId, depth: 1, maxNodes: 25 })
        const node = incoming.nodes.find((candidate) => candidate.id === nodeId)
        const displayLabel = label ?? node?.label ?? `${nodeTypeLabel(type)} #${id}`
        if (node && panelFilteredNodes(route, [node]).length === 0) {
          setBrowseNotice(displayLabel)
          return
        }
        if (node && merge.addGraphNodes(incoming.nodes, incoming.edges, nodeId)) {
          selectNode(nodeId)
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
          selectNode(nodeId)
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
  return {
    planId:
      effectiveNode?.type === 'plan'
        ? (nodeNumber(effectiveNode.id) ?? null)
        : effectiveNode?.type === 'task'
          ? (asNumber(effectiveNode.data.plan_id) ?? route.browserId)
          : null,
    taskId: effectiveNode?.type === 'task' ? nodeNumber(effectiveNode.id) : null,
  }
}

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
  onCloseDetail,
  stagedPlanId,
  onExitStage,
}: {
  layout: GraphLayoutState
  setLayout: React.Dispatch<React.SetStateAction<GraphLayoutState>>
  browseCollection: string
  setBrowseCollection: React.Dispatch<React.SetStateAction<BrowserCollection | ''>>
  leftView: 'browser' | 'detail'
  detailVisible: boolean
  effectiveNodeRef: React.RefObject<GraphNodeRecord | null>
  route: GraphRoute
  backToPlanRef: React.RefObject<(planId: number) => void>
  onCloseDetail: () => void
  stagedPlanId: number | null
  onExitStage: () => void
}): void {
  // Stepwise, innermost first: activity stream, task to plan, the
  // detail surface (back to the remembered browser), the browser
  // surface, then In this view. Focus returns to each surface's
  // trigger after its step.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      const target = event.target as HTMLElement | null
      if (target?.closest('[data-budget-help-root]')) return
      if (layout.streamOpen) {
        setLayout((current) => ({ ...current, streamOpen: false }))
        document.getElementById('toggle-stream-panel')?.focus()
        event.stopPropagation()
        event.preventDefault()
        return
      }
      const escapeNode = effectiveNodeRef.current
      // Task-to-plan only while the task detail is actually open; after
      // it closes, the route focus may still name the task (selection is
      // in-place now) and must not re-open the plan on the next Escape.
      const escapePlanId =
        leftView === 'detail' && detailVisible
          ? escapeNode?.type === 'task'
            ? (asNumber(escapeNode.data.plan_id) ?? route.browserId)
            : escapeNode === null && route.focus?.type === 'task'
              ? route.browserId
              : null
          : null
      if (escapePlanId !== null) {
        backToPlanRef.current(escapePlanId)
        event.stopPropagation()
        event.preventDefault()
        return
      }
      if (stagedPlanId !== null) {
        onExitStage()
        event.stopPropagation()
        event.preventDefault()
        return
      }
      if (leftView === 'detail' && detailVisible) {
        onCloseDetail()
        event.stopPropagation()
        event.preventDefault()
        return
      }
      if (leftView === 'browser' && layout.leftOpen && browseCollection !== '') {
        const closed = browseCollection
        setBrowseCollection('')
        navigate(graphRouteHref(route, { browser: null }))
        setLayout((current) => ({ ...current, leftOpen: false }))
        document.getElementById(`sidebar-type-${closed}`)?.focus()
        event.stopPropagation()
        event.preventDefault()
        return
      }
      if (layout.inViewOpen) {
        setLayout((current) => ({ ...current, inViewOpen: false }))
        document.getElementById('toggle-inview-panel')?.focus()
        event.stopPropagation()
        event.preventDefault()
      }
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
    stagedPlanId,
    onExitStage,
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
export function useLeftSurface(
  route: GraphRoute,
  capabilities: CapabilityState,
  setLayout: React.Dispatch<React.SetStateAction<GraphLayoutState>>,
) {
  const [browseCollection, setBrowseCollection] = useState<BrowserCollection | ''>(() =>
    browserCollectionFromParam(route.browser),
  )
  const [leftView, setLeftView] = useState<'browser' | 'detail'>(() =>
    route.focus !== null ? 'detail' : 'browser',
  )
  const sessionInspectorActive =
    route.browserId !== null &&
    route.focus === null &&
    (route.browser === 'sessions' || route.browser === null) &&
    featureState(capabilities, 'sessions') === 'enabled'
  const prevBrowserRef = useRef(route.browser)
  useEffect(() => {
    setBrowseCollection(browserCollectionFromParam(route.browser))
    if (route.browser) {
      setLayout((current) => (current.leftOpen ? current : { ...current, leftOpen: true }))
      if (prevBrowserRef.current !== route.browser) setLeftView('browser')
    }
    prevBrowserRef.current = route.browser
  }, [route.browser, setLayout])
  useEffect(() => {
    if (route.browserId !== null && route.browser === 'sessions') {
      setLeftView('detail')
      setLayout((current) => (current.leftOpen ? current : { ...current, leftOpen: true }))
    }
  }, [route.browserId, route.browser, setLayout])
  // Navigating to a focused record (deep link, focus link, history)
  // swaps the surface to its detail; returning to overview does not
  // (selection persists there by design).
  const prevFocusKeyRef = useRef(
    route.focus === null ? null : `${route.focus.type}_${route.focus.id}`,
  )
  useEffect(() => {
    const key = route.focus === null ? null : `${route.focus.type}_${route.focus.id}`
    if (key !== null && key !== prevFocusKeyRef.current) {
      setLeftView('detail')
      setLayout((current) => (current.leftOpen ? current : { ...current, leftOpen: true }))
    }
    prevFocusKeyRef.current = key
  }, [route.focus, setLayout])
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

/** The board-level back affordance: shown only when there is somewhere
 *  to return to — from a task detail back to its plan, or from a plan
 *  detail opened out of the plans browser back to that browser. */
export function useBackAffordance({
  effectiveNode,
  route,
  browseCollection,
  leftView,
  detailVisible,
  planContextTask,
  onBackToPlan,
  onCloseDetail,
}: {
  effectiveNode: GraphNodeRecord | null
  route: GraphRoute
  browseCollection: string
  leftView: 'browser' | 'detail'
  detailVisible: boolean
  planContextTask?: { planId: number; taskId: number } | null
  onBackToPlan: (planId: number) => void
  onCloseDetail: () => void
}): { label: string; onBack: () => void } | null {
  if (leftView !== 'detail' || !detailVisible) return null
  if (effectiveNode?.type === 'task' || route.focus?.type === 'task') {
    // Derived from the task record itself first (graph nodes carry
    // plan_id), then the browser anchor, then the in-session plan the
    // task was opened from — never from navigation history, so a task
    // reached from the canvas, search, the dependency graph or a deep
    // link can always reach its plan.
    const taskId = effectiveNode?.type === 'task' ? nodeNumber(effectiveNode.id) : route.focus?.id
    const planId =
      effectiveNode?.type === 'task'
        ? (asNumber(effectiveNode.data.plan_id) ??
          route.browserId ??
          (planContextTask !== null &&
          planContextTask !== undefined &&
          planContextTask.taskId === taskId
            ? planContextTask.planId
            : null))
        : (route.browserId ??
          (planContextTask !== null &&
          planContextTask !== undefined &&
          planContextTask.taskId === taskId
            ? planContextTask.planId
            : null))
    if (planId !== null) {
      return { label: 'Back to plan', onBack: () => onBackToPlan(planId) }
    }
    return null
  }
  if (effectiveNode?.type === 'plan' && browseCollection === 'plans') {
    return { label: 'Back to plans browser', onBack: onCloseDetail }
  }
  return null
}
