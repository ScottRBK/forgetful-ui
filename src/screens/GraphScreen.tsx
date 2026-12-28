import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ActivityStreamFrame, GraphNodeRecord, GraphNodeType } from '../api/types'
import { type CapabilityState, featureState } from '../hooks/useCapabilities'
import type { ConnectionState } from '../hooks/useConnection'
import { useGraphInspectorClear } from '../hooks/useKeyboardShortcuts'
import type { EdgeGroupId } from '../lib/graphEdges'
import { nodeFocusLabel, nodeTypeLabel, parseGraphNodeId } from '../lib/graphStyle'
import type { GraphFocus, GraphLoadMode, GraphNodeBudget, GraphRoute } from '../router'
import { navigate, primaryFocus, pushNavigate, replaceNavigate } from '../router'
import { GraphBoardSection } from './graph/canvas'
import { focusedGate, summarizeGraphEdges } from './graph/clusters'
import {
  type BrowserCollection,
  browserTypeForNodeType,
  LeftColumn,
  RightColumn,
} from './graph/columns'
import { useFocusedGraph, useOverviewGraph } from './graph/data'
import {
  applyFocusGesture,
  cancelPendingFocus,
  commitPendingFocus,
  type FocusGesture,
} from './graph/focusQueue'
import {
  ActivityStreamProvider,
  accessHighlightNodeId,
  useMergedGraph,
  useNodeDetail,
} from './graph/patching'
import {
  directBrowserIdRaw,
  selectedPlanTaskFor,
  useBareBrowserIdProbe,
  useBrowserSelect,
  useCanvasSelection,
  useCloseDetail,
  useEntitySummaries,
  useGraphEscapeStack,
  useGraphFilterPrefs,
  useLeftSurface,
  useUrlDetailSelection,
} from './graph/shell'
import {
  GRAPH_LAYOUT_STORAGE_KEY,
  type GraphLayoutState,
  graphLayoutDefaults,
  graphRouteHref,
  nextGraphBudget,
  readGraphLayout,
  serializeGraphLayout,
  useActivityStreamValue,
  useInspectorFocusReturn,
  useMobileLayout,
  useSheetLayout,
} from './graph/state'

function GraphShellOverview({
  route: routeProp,
  railSide = 'left',
  capabilities,
  retryCapabilities,
  writesAdvertised,
  connection,
  theme = 'light',
  onToggleTheme,
}: {
  route: GraphRoute
  railSide?: 'left' | 'right'
  capabilities: CapabilityState
  retryCapabilities: () => void
  writesAdvertised: boolean
  connection: ConnectionState
  theme?: 'light' | 'dark'
  onToggleTheme?: () => void
}) {
  const mirrored = railSide === 'right'
  const route = useGraphFilterPrefs(routeProp)
  // Live updates follow the activity stream unless the rail switch
  // (live=0 in the address) turns them off.
  const liveUpdates = route.liveParam ?? true
  const focuses = route.focuses
  const focus = primaryFocus(route)
  const isFocused = focuses.length > 0
  const ov = useOverviewGraph(route, capabilities, !isFocused)
  const gateInfo = focusedGate(focuses, capabilities)
  const gate = gateInfo.state
  const fg = useFocusedGraph(route, focuses, isFocused && gate === 'open')
  const refreshGraphData = isFocused ? fg.refreshGraphData : ov.refreshGraphData
  const refreshToken = isFocused ? fg.refreshToken : ov.refreshToken
  // Registered before useGraphEscapeStack below: its window-capture
  // Escape listener must see a queueing Escape first to cancel the
  // queue instead of the stack stepping a panel.
  // Multi-focus queueing: Ctrl+clicks queue pending chips without
  // committing; releasing Ctrl commits the whole set and Escape
  // cancels it. A Shift+click commits its single focus at once.
  const [pendingFocuses, setPendingFocuses] = useState<GraphFocus[]>([])
  const pendingFocusesRef = useRef(pendingFocuses)
  pendingFocusesRef.current = pendingFocuses
  const commitFocusSet = useCallback(
    (next: GraphFocus[]) => {
      pushNavigate(graphRouteHref(route, { focuses: next }))
    },
    [route],
  )
  const handleNodeFocusGesture = useCallback(
    (id: string, gesture: FocusGesture) => {
      const parsed = parseGraphNodeId(id)
      if (parsed === null) return
      const result = applyFocusGesture(pendingFocusesRef.current, parsed, gesture)
      setPendingFocuses(result.pending)
      if (result.commit !== null) commitFocusSet(result.commit)
    },
    [commitFocusSet],
  )
  useEffect(() => {
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key !== 'Control') return
      const result = commitPendingFocus(pendingFocusesRef.current)
      if (result.commit !== null) {
        setPendingFocuses(result.pending)
        commitFocusSet(result.commit)
      }
    }
    const onKeyDownCapture = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || pendingFocusesRef.current.length === 0) return
      event.stopPropagation()
      event.preventDefault()
      setPendingFocuses(cancelPendingFocus(pendingFocusesRef.current).pending)
    }
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('keydown', onKeyDownCapture, true)
    return () => {
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('keydown', onKeyDownCapture, true)
    }
  }, [commitFocusSet])
  const handleRemoveFocus = useCallback(
    (remove: GraphFocus) => {
      commitFocusSet(
        focuses.filter((anchor) => !(anchor.type === remove.type && anchor.id === remove.id)),
      )
    },
    [commitFocusSet, focuses],
  )
  const [browseNotice, setBrowseNotice] = useState<string | null>(null)
  useEffect(() => {
    if (browseNotice === null) return
    const timer = window.setTimeout(() => setBrowseNotice(null), 8000)
    return () => window.clearTimeout(timer)
  }, [browseNotice])
  const [skippedEdges, setSkippedEdges] = useState(0)
  // Left-surface state lives in useLeftSurface (below, after layout state).

  const [layout, setLayout] = useState<GraphLayoutState>(readGraphLayout)
  const { browseCollection, setBrowseCollection, leftView, setLeftView, sessionInspectorActive } =
    useLeftSurface(route, capabilities, setLayout)
  // Below 1280px the columns are sheets over the canvas (only one
  // open at a time) so the canvas keeps the full width minus the
  // rail; at desktop widths they push as before.
  const boardPlanId = route.boardPlanId
  const [planContextTask, setPlanContextTask] = useState<{
    planId: number
    taskId: number
  } | null>(null)
  const sheetLayout = useSheetLayout()
  const isMobile = useMobileLayout()
  // Phone widths paint the graph first: sheets persisted open from a
  // desktop session stay closed until the user opens them in this
  // session (render-level only; persisted state is untouched, and a
  // deep link carrying browser/focus/stream intent still opens).
  const [mobileOpened, setMobileOpened] = useState({ inView: false, left: false, stream: false })
  const prevPanelStateRef = useRef({
    inView: layout.inViewOpen,
    left: layout.leftOpen,
    stream: layout.streamOpen,
  })
  useEffect(() => {
    const prev = prevPanelStateRef.current
    const opened: { inView?: boolean; left?: boolean; stream?: boolean } = {}
    if (!prev.inView && layout.inViewOpen) opened.inView = true
    if (!prev.left && layout.leftOpen) opened.left = true
    if (!prev.stream && layout.streamOpen) opened.stream = true
    if (opened.inView !== undefined || opened.left !== undefined || opened.stream !== undefined) {
      setMobileOpened((current) => ({ ...current, ...opened }))
    }
    prevPanelStateRef.current = {
      inView: layout.inViewOpen,
      left: layout.leftOpen,
      stream: layout.streamOpen,
    }
  }, [layout.inViewOpen, layout.leftOpen, layout.streamOpen])
  const inspectorDismissedRef = useRef(false)
  const captureRef = useRef<() => void>(() => undefined)
  const { selectedNodeId, setSelectedNodeId, clearSelection, selectNode } = useCanvasSelection({
    inspectorDismissedRef,
    captureRef,
    setBrowseNotice,
    sheetLayout,
    setLeftView,
    setLayout,
  })
  useEffect(() => {
    if (isMobile && selectedNodeId !== null) {
      setMobileOpened((current) => (current.left ? current : { ...current, left: true }))
    }
  }, [isMobile, selectedNodeId])
  const closeRightSheet = useCallback(() => {
    setLayout((current) => ({ ...current, streamOpen: false }))
  }, [])
  useEffect(() => {
    try {
      window.localStorage.setItem(GRAPH_LAYOUT_STORAGE_KEY, serializeGraphLayout(layout))
    } catch {
      // A blocked store keeps the layout for this load only.
    }
  }, [layout])
  const resetLayout = useCallback(() => {
    setLayout(graphLayoutDefaults())
  }, [])
  // A deep link that opens the stream (the old timeline address) turns
  // the panel on; closing it locally does not rewrite the address.
  useEffect(() => {
    if (route.streamOpen) {
      setLayout((current) => (current.streamOpen ? current : { ...current, streamOpen: true }))
    }
  }, [route.streamOpen])
  const wasSheetLayout = useRef(sheetLayout)
  useEffect(() => {
    const enteredSheets = sheetLayout && !wasSheetLayout.current
    wasSheetLayout.current = sheetLayout
    if (enteredSheets) closeRightSheet()
  }, [sheetLayout, closeRightSheet])
  // At sheet widths a VISIBLE left surface takes visual precedence
  // over In this view (render-level only; persisted state is
  // untouched so widening the viewport restores both regions).
  const stream = useActivityStreamValue()
  const mergeRef = useRef<ReturnType<typeof useMergedGraph> | null>(null)
  const backToPlanRef = useRef<(planId: number, fromTaskId?: number) => void>(() => undefined)
  const taskBackRef = useRef<(() => void) | null>(null)
  const closeBoardRef = useRef<() => void>(() => undefined)
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingRefreshRef = useRef(false)
  const handledSeqRef = useRef(0)
  const [boardFrames, setBoardFrames] = useState<ActivityStreamFrame[]>([])
  const applyPendingActivity = useCallback(() => {
    const fresh = stream.events
      .filter((frame) => frame.seq > handledSeqRef.current)
      .sort((a, b) => a.seq - b.seq)
    if (fresh.length === 0) return
    const lastFresh = fresh[fresh.length - 1]
    if (lastFresh) handledSeqRef.current = lastFresh.seq
    // Live updates off: frames are dropped, not queued, so turning
    // them back on never replays a backlog into the graph.
    if (!liveUpdates) return
    void mergeRef.current?.applyActivityBatch(fresh)
    // An open task board follows its plan's mutation frames the
    // same way the graph does — scoped to the board's own plan when
    // the frame names one. Access (non-mutation) frames never reach
    // the board: it does not refetch on a timer or on reads, it is
    // patched from the event payloads themselves.
    const relevantFrames = fresh.filter((frame) => {
      if (frame.action !== 'created' && frame.action !== 'updated' && frame.action !== 'deleted') {
        return false
      }
      if (frame.entity_type === 'plan') {
        return boardPlanId === null || frame.entity_id === boardPlanId
      }
      if (frame.entity_type === 'task') {
        const framePlanId = frame.snapshot?.plan_id
        if (framePlanId === boardPlanId) return true
        if (framePlanId !== undefined && framePlanId !== null) return false
        // No plan named in the payload: keep it only while no board
        // is open (the board section ignores other plans' frames) —
        // when a board is open an unscoped task frame still patches
        // by id, and ids that are not on the board are no-ops there.
        return true
      }
      return frame.entity_type === 'task_dependency' || frame.entity_type === 'criterion'
    })
    if (relevantFrames.length > 0) setBoardFrames(relevantFrames)
  }, [stream.events, liveUpdates, boardPlanId])
  useEffect(() => {
    if (stream.paused || stream.version === 0) return
    if (refreshTimerRef.current !== null) clearTimeout(refreshTimerRef.current)
    refreshTimerRef.current = setTimeout(() => {
      refreshTimerRef.current = null
      if (document.hidden) {
        pendingRefreshRef.current = true
        return
      }
      applyPendingActivity()
    }, 1500)
    return () => {
      if (refreshTimerRef.current !== null) clearTimeout(refreshTimerRef.current)
    }
  }, [stream.version, stream.paused, applyPendingActivity])
  useEffect(() => {
    const onVisibilityChange = () => {
      if (!document.hidden && pendingRefreshRef.current) {
        pendingRefreshRef.current = false
        applyPendingActivity()
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }, [applyPendingActivity])
  const lastSubscribeNonceRef = useRef(stream.subscribeNonce)
  useEffect(() => {
    if (stream.subscribeNonce === lastSubscribeNonceRef.current) return
    lastSubscribeNonceRef.current = stream.subscribeNonce
    if (handledSeqRef.current > 0) refreshGraphData()
  }, [stream.subscribeNonce, refreshGraphData])
  // A sequence gap means events were dropped while connected
  // (server queue backpressure): resync like a reconnect instead
  // of silently missing those writes.
  const lastGapNonceRef = useRef(stream.gapNonce)
  useEffect(() => {
    if (stream.gapNonce === lastGapNonceRef.current) return
    lastGapNonceRef.current = stream.gapNonce
    if (handledSeqRef.current > 0) refreshGraphData()
  }, [stream.gapNonce, refreshGraphData])
  const effectiveNodeRef = useRef<GraphNodeRecord | null>(null)
  useGraphInspectorClear(clearSelection)
  // The selected record stays in the merged view even when the
  // open panel's filter hides it from the display list: selection
  // (and its inspector) must not vanish under a filter change.
  const overviewBaseNodes = useMemo(() => {
    const display = ov.display.nodes
    if (isFocused || selectedNodeId === null) return display
    if (display.some((node) => node.id === selectedNodeId)) return display
    const retained = ov.rawData?.nodes.find((node) => node.id === selectedNodeId)
    return retained ? [...display, retained] : display
  }, [isFocused, ov.display.nodes, ov.rawData, selectedNodeId])
  const merge = useMergedGraph({
    nodes: isFocused ? fg.nodes : overviewBaseNodes,
    edges: isFocused ? fg.visibleEdges : ov.display.edges,
    hiddenEdgeGroups: route.hiddenEdgeGroups,
    hiddenNodeTypes: route.hiddenNodeTypes,
    scope: isFocused
      ? {
          includedTypes: null,
          scopedProjectId:
            route.projectId ?? focuses.find((anchor) => anchor.type === 'project')?.id ?? null,
          budgetCap: route.budget === null || route.budget === 'all' ? null : route.budget,
          requireConnection: true,
          obsolete: route.graphObsolete,
        }
      : {
          includedTypes: new Set(ov.effectiveTypes),
          scopedProjectId: route.projectId,
          budgetCap: typeof route.budget === 'number' ? route.budget : null,
          requireConnection: false,
          obsolete: route.graphObsolete,
        },
  })
  mergeRef.current = merge
  const bareProbe = useBareBrowserIdProbe(route, capabilities)
  const urlDetail = useUrlDetailSelection({
    route,
    mergedNodes: merge.mergedNodes,
    planContextTask,
    capabilitiesReady: capabilities.status === 'ready',
    bareHits: bareProbe.status === 'done' ? bareProbe.hits : null,
    setSelectedNodeId,
    clearSelection,
    setLeftView,
  })
  const mergedSelectedNode = merge.mergedNodes.find((node) => node.id === selectedNodeId) ?? null
  const effectiveNode = mergedSelectedNode
  effectiveNodeRef.current = effectiveNode
  const effectiveId = effectiveNode?.id ?? null
  // A focused record whose neighbourhood fetch has not landed the
  // centre node (lagging graph, or still loading) still opens its
  // detail from the focus itself — the inspector fetches by id.
  const focusFallbackNode = useMemo<GraphNodeRecord | null>(() => {
    if (effectiveNode !== null || focus === null || inspectorDismissedRef.current) return null
    return {
      id: `${focus.type}_${focus.id}`,
      type: focus.type,
      label: nodeFocusLabel(focus.type, focus.id),
      data: {},
    }
  }, [effectiveNode, focus])
  // Canonicalise an explicitly compact address on load: load=compact
  // is the default and spells no cross state, so both leave the
  // address (replace, no extra history entry).
  useEffect(() => {
    if (typeof window === 'undefined') return
    const query = window.location.hash.split('?', 2)[1] ?? ''
    const params = new URLSearchParams(query)
    if (
      params.get('load') === 'compact' ||
      (route.loadMode === 'compact' && !route.crossPageEdges)
    ) {
      replaceNavigate(graphRouteHref(route, { crossPageEdges: true }))
    }
  }, [route])
  // The staged board belongs to its plan: selecting another record
  // (or a different plan) closes it; selecting its tasks keeps it.
  useEffect(() => {
    if (boardPlanId === null) return
    const sel = effectiveNode ?? focusFallbackNode
    if (sel === null) return
    if (sel.type === 'task') return
    if (sel.type === 'plan' && parseGraphNodeId(sel.id)?.id === boardPlanId) return
    replaceNavigate(graphRouteHref(route, { boardPlanId: null, boardMode: 'eclipse' }))
  }, [boardPlanId, effectiveNode, focusFallbackNode, route])
  const urlFallbackNode = useMemo(() => {
    if (effectiveNode !== null || focusFallbackNode !== null || urlDetail.nodeId === null)
      return null
    const parsed = parseGraphNodeId(urlDetail.nodeId)
    return parsed !== null ? { id: urlDetail.nodeId, type: parsed.type, label: '', data: {} } : null
  }, [effectiveNode, focusFallbackNode, urlDetail.nodeId])
  const inspectorVisible =
    effectiveNode !== null || focusFallbackNode !== null || urlFallbackNode !== null
  const detailVisible =
    sessionInspectorActive ||
    inspectorVisible ||
    urlDetail.mismatch !== null ||
    urlDetail.pending === true ||
    (urlDetail.candidates?.length ?? 0) > 0
  const mobileLeftAllowed =
    !isMobile || mobileOpened.left || route.browser !== null || focus !== null
  const gateNodeType =
    effectiveNode?.type ??
    (urlDetail.nodeId !== null ? parseGraphNodeId(urlDetail.nodeId)?.type : null)
  const leftSurfaceVisible =
    (boardPlanId === null ||
      gateNodeType === 'task' ||
      gateNodeType === 'plan' ||
      leftView === 'browser') &&
    layout.leftOpen &&
    mobileLeftAllowed &&
    ((leftView === 'browser' && browseCollection !== '') ||
      (leftView === 'detail' && detailVisible) ||
      (leftView === 'detail' && !detailVisible && browseCollection !== ''))
  const showInView =
    layout.inViewOpen && (!isMobile || mobileOpened.inView) && !(sheetLayout && leftSurfaceVisible)
  const effectiveStreamOpen =
    layout.streamOpen && (!isMobile || mobileOpened.stream || route.streamOpen)
  const detailType =
    effectiveNode?.type ??
    focus?.type ??
    (urlDetail.nodeId !== null ? (parseGraphNodeId(urlDetail.nodeId)?.type ?? null) : null)
  const detailTitle = sessionInspectorActive
    ? 'Session detail'
    : detailType !== null
      ? `${nodeTypeLabel(detailType)} detail`
      : 'Node detail'
  const { entitySummaries, onListSummaries } = useEntitySummaries(merge.mergedNodes)

  const closeDetail = useCloseDetail({
    sessionInspectorActive,
    route,
    browseCollection,
    clearSelection,
    setLeftView,
    setLayout,
  })

  // Last-interacted surface stamps for Escape: each surface records
  // a touch when it opens (effects declared lowest-priority first so
  // URL-opened surfaces keep the historical fixed order on ties).
  const surfaceTouchedRef = useRef<Record<string, number>>({})
  const surfaceTouchSeqRef = useRef(0)
  const touchSurface = useCallback((key: string) => {
    surfaceTouchSeqRef.current += 1
    surfaceTouchedRef.current[key] = surfaceTouchSeqRef.current
  }, [])
  const primaryFocusNow = primaryFocus(route)
  const focusKey = primaryFocusNow !== null ? `${primaryFocusNow.type}_${primaryFocusNow.id}` : null
  useEffect(() => {
    if (focusKey !== null) touchSurface('focus')
  }, [focusKey, touchSurface])
  useEffect(() => {
    if (layout.inViewOpen) touchSurface('inView')
  }, [layout.inViewOpen, touchSurface])
  useEffect(() => {
    if (leftView === 'browser' && layout.leftOpen && browseCollection !== '')
      touchSurface('browser')
  }, [leftView, layout.leftOpen, browseCollection, touchSurface])
  useEffect(() => {
    if (boardPlanId !== null) touchSurface('board')
  }, [boardPlanId, touchSurface])
  useEffect(() => {
    if (leftView === 'detail' && detailVisible) touchSurface('detail')
  }, [leftView, detailVisible, touchSurface])
  useEffect(() => {
    if (effectiveStreamOpen) touchSurface('stream')
  }, [effectiveStreamOpen, touchSurface])

  useGraphEscapeStack({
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
    onCloseDetail: closeDetail,
    boardPlanId,
    onCloseBoard: () => closeBoardRef.current(),
    surfaceTouched: surfaceTouchedRef.current,
    onClearFocus: () => navigate(graphRouteHref(route, { focus: null, depth: 1 })),
  })
  const captureInspectorTrigger = useInspectorFocusReturn(effectiveId)
  captureRef.current = captureInspectorTrigger
  // Plan/task records render their rich panels in the detail
  // surface instead of the generic node detail fetch.
  const rawDetailNode = effectiveNode ?? focusFallbackNode ?? urlFallbackNode
  const detailNode =
    rawDetailNode !== null &&
    rawDetailNode.type !== 'plan' &&
    rawDetailNode.type !== 'task' &&
    rawDetailNode.type !== 'entity'
      ? rawDetailNode
      : null
  const detail = useNodeDetail(detailNode, refreshToken)
  const effectiveMismatch =
    urlDetail.mismatch ??
    (route.browserIdRaw !== null &&
    detailNode !== null &&
    (detail.state.status === 'missing' ||
      (detail.state.status === 'error' && /not found|404/i.test(detail.state.message)))
      ? `No ${nodeTypeLabel(detailNode.type).toLowerCase()} with id ${route.browserId} exists. It was requested in the ${route.browser ?? detailNode.type} browser.`
      : null)
  useEffect(() => {
    // A context task is only consulted while a plan is focused
    // (columns falls back to it then); drop it when focus moves to
    // a different plan. Clearing on task focus would race the
    // hashchange render that follows a Back-to-plan click.
    if (focus?.type === 'plan' && planContextTask !== null && planContextTask.planId !== focus.id) {
      setPlanContextTask(null)
    }
  }, [focus, planContextTask])

  const edgeSummary = useMemo(() => summarizeGraphEdges(merge.mergedEdges), [merge.mergedEdges])
  const gatedFeatureLabels = [
    ['Planning', 'planning'],
    ['Skills', 'skills'],
    ['Files', 'files'],
    ['Activity stream', 'activity'],
  ] as const
  const disabledFeatures = gatedFeatureLabels
    .filter(([, key]) => featureState(capabilities, key) === 'disabled')
    .map(([label]) => label)
  const clearProjectFilter = useCallback(() => {
    if (isFocused) {
      navigate(graphRouteHref(route, { projectId: null }))
    } else {
      ov.updateRoute({ projectId: null })
    }
  }, [isFocused, ov, route])
  const showHiddenTypes = useCallback(() => {
    for (const type of route.hiddenNodeTypes) ov.setCoreVisible(type, true)
  }, [ov, route.hiddenNodeTypes])
  const focusHrefFor = (node: GraphNodeRecord): string | null => {
    const focusTarget = parseGraphNodeId(node.id)
    if (focusTarget === null) return null
    return isFocused
      ? graphRouteHref(route, { focuses: [focusTarget], depth: 1 })
      : graphRouteHref(route, { focuses: [focusTarget], depth: 1, nodeTypes: ov.effectiveTypes })
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: only the centre resets the selection
  useEffect(() => {
    if (!isFocused) return
    inspectorDismissedRef.current = false
    setSelectedNodeId(null)
  }, [fg.centerId])

  useEffect(() => {
    const gs = fg.graphState
    if (!isFocused || gs.status !== 'ready') return
    setSelectedNodeId((current) => {
      if (inspectorDismissedRef.current) return null
      if (current && gs.data.nodes.some((node) => node.id === current)) return current
      return fg.centerId
    })
  }, [isFocused, fg.graphState, fg.centerId, setSelectedNodeId])

  function focusedToggleEdgeGroup(group: EdgeGroupId, visible: boolean): void {
    const hidden = new Set(route.hiddenEdgeGroups)
    if (visible) hidden.delete(group)
    else hidden.add(group)
    navigate(graphRouteHref(route, { hiddenEdgeGroups: Array.from(hidden) }))
  }

  const overviewHref = graphRouteHref(route, {
    focuses: [],
    depth: 1,
    browser: null,
    browserId: null,
    browserIdRaw: null,
    boardPlanId: null,
    boardMode: 'eclipse',
  })

  const { onDockClickCapture, selectRecord, handleRecordCreated } = useBrowserSelect({
    merge,
    selectNode,
    setBrowseNotice,
    route,
    selectedRef: effectiveNodeRef,
  })
  const handleBackToPlan = useCallback(
    (planId: number, fromTaskId?: number) => {
      if (fromTaskId !== undefined) setPlanContextTask({ planId, taskId: fromTaskId })
      const nodeId = `plan_${planId}`
      if (merge.mergedNodes.some((node) => node.id === nodeId)) {
        selectNode(nodeId)
        pushNavigate(
          graphRouteHref(route, {
            browser: 'plans',
            browserId: planId,
            browserIdRaw: directBrowserIdRaw('plan', planId),
            planAnchorId: null,
          }),
        )
      } else {
        // Back to the plan is selection, not focus: fetch-level select
        // in place so the camera and the address stay put.
        void selectRecord('plan', planId)
      }
      // Returning to the plan shows the plan detail surface (the
      // board the task came from) in the same left column.
      setLeftView('detail')
      if (sheetLayout) {
        setLayout((current) => ({ ...current, leftOpen: true, streamOpen: false }))
      }
    },
    [merge.mergedNodes, selectNode, selectRecord, sheetLayout, setLeftView, route],
  )
  backToPlanRef.current = handleBackToPlan

  // Closing the board is one atomic navigation: the board closes
  // and the plan detail is the surface left open, in a single push.
  // The old two-step version (back-to-plan, then close) could
  // resurrect the board when the plan node was not in the merged
  // graph: its async selectRecord later pushed an address built
  // from a stale route that still carried board=, so one click
  // opened the plan detail under a still-open board.
  const closeBoard = useCallback(() => {
    if (boardPlanId !== null) {
      const planNodeId = `plan_${boardPlanId}`
      if (merge.mergedNodes.some((node) => node.id === planNodeId)) selectNode(planNodeId)
    }
    pushNavigate(
      graphRouteHref(route, {
        boardPlanId: null,
        boardMode: 'eclipse',
        browser: 'plans',
        browserId: boardPlanId,
        browserIdRaw: boardPlanId !== null ? directBrowserIdRaw('plan', boardPlanId) : undefined,
        planAnchorId: null,
      }),
    )
    queueMicrotask(() => document.querySelector<HTMLElement>('[data-open-board]')?.focus())
  }, [boardPlanId, merge.mergedNodes, route, selectNode])
  closeBoardRef.current = closeBoard

  // Canvas and in-view list selection write the url too: opening a
  // detail pushes browser+browserId, toggling it off clears
  // browserId, so Back steps detail to browser to overview.
  // Selecting a task from a plan surface records that plan as the
  // task's context, so its detail can name the owning plan in the
  // cross-plan warning and return there.
  const selectRecordWithContext = useCallback(
    (type: GraphNodeType, id: number, label?: string, taskPlanId?: number | null) => {
      let ctx = taskPlanId ?? null
      if (type === 'task' && ctx === null) {
        ctx =
          planContextTask?.planId ??
          (effectiveNode?.type === 'plan'
            ? (parseGraphNodeId(effectiveNode.id)?.id ?? null)
            : null) ??
          (rawDetailNode?.type === 'plan'
            ? (parseGraphNodeId(rawDetailNode.id)?.id ?? null)
            : null) ??
          (selectedNodeId !== null && parseGraphNodeId(selectedNodeId)?.type === 'plan'
            ? (parseGraphNodeId(selectedNodeId)?.id ?? null)
            : null) ??
          (focus?.type === 'plan' ? focus.id : null) ??
          route.planAnchorId
      }
      if (type === 'task' && ctx !== null) setPlanContextTask({ planId: ctx, taskId: id })
      selectRecord(type, id, label, type === 'task' ? ctx : undefined)
    },
    [
      selectRecord,
      planContextTask,
      effectiveNode,
      rawDetailNode,
      selectedNodeId,
      focus,
      route.planAnchorId,
    ],
  )
  // Reopen the focussed node's detail after it was closed: the
  // canvas affordance writes browserId like any selection, so the
  // address stays truthful and Back steps back out of it.
  const focusNodeId = focus !== null ? `${focus.type}_${focus.id}` : null
  // Reopen badge for a board whose plan detail is not showing:
  // styled like the focused-node detail pill in the top bar.
  const boardDetailOpen =
    boardPlanId !== null &&
    (effectiveNode?.type === 'plan' || (effectiveNode === null && focus?.type === 'plan'))
  const boardDetailLabel = boardPlanId !== null && !boardDetailOpen ? 'Show plan detail' : null
  // New-task form state: which plan's detail currently hosts the
  // create form (opened from the board's New task button).
  const [newTaskOpenForPlan, setNewTaskOpenForPlan] = useState<number | null>(null)
  const openNewTaskForBoard = useCallback(() => {
    if (boardPlanId === null) return
    setNewTaskOpenForPlan(boardPlanId)
    // The form lives below the plan detail: open it if closed.
    handleBackToPlan(boardPlanId)
  }, [boardPlanId, handleBackToPlan])
  const showBoardDetail = useCallback(() => {
    if (boardPlanId !== null) handleBackToPlan(boardPlanId)
  }, [handleBackToPlan, boardPlanId])
  const focusDetailLabel =
    isFocused && focus !== null && selectedNodeId !== focusNodeId
      ? `Show ${nodeFocusLabel(focus.type, focus.id)} detail`
      : null
  const handleShowFocusDetail = useCallback(() => {
    if (focus === null || focusNodeId === null) return
    pushNavigate(
      graphRouteHref(route, {
        browser: browserTypeForNodeType(focus.type),
        browserId: focus.id,
        browserIdRaw: directBrowserIdRaw(focus.type, focus.id),
        ...(focus.type === 'task'
          ? {
              planAnchorId:
                (merge.mergedNodes.find((node) => node.id === focusNodeId)?.data.plan_id as
                  | number
                  | undefined) ??
                route.planAnchorId ??
                null,
            }
          : { planAnchorId: null }),
      }),
    )
    selectNode(focusNodeId)
  }, [focus, focusNodeId, merge.mergedNodes, route, selectNode])
  const handleNodeSelect = useCallback(
    (id: string) => {
      const parsed = parseGraphNodeId(id)
      const alreadyShowing = selectedNodeId === id
      selectNode(id)
      if (parsed === null) return
      if (alreadyShowing) {
        pushNavigate(graphRouteHref(route, { browserId: null, browserIdRaw: null }))
      } else {
        // Plain click opens detail only, in every view: focusing is
        // the Shift/Ctrl-click gestures (see handleNodeFocusGesture).
        pushNavigate(
          graphRouteHref(route, {
            browser: browserTypeForNodeType(parsed.type),
            browserId: parsed.id,
            browserIdRaw: directBrowserIdRaw(parsed.type, parsed.id),
            // A task selection carries its plan as the anchor, so a
            // reload can tell task <id> from plan <id> with no
            // in-session context.
            ...(parsed.type === 'task'
              ? {
                  planAnchorId:
                    (merge.mergedNodes.find((node) => node.id === id)?.data.plan_id as
                      | number
                      | undefined) ??
                    planContextTask?.planId ??
                    route.planAnchorId ??
                    null,
                }
              : { planAnchorId: null }),
          }),
        )
      }
    },
    [route, selectNode, selectedNodeId, merge.mergedNodes, planContextTask],
  )
  const scopedProjectId =
    route.projectId ?? focuses.find((anchor) => anchor.type === 'project')?.id ?? null
  const selectedPlanTask = selectedPlanTaskFor(route, effectiveNode)
  const toggleStreamPanel = useCallback(() => {
    const opening = !effectiveStreamOpen
    pushNavigate(graphRouteHref(route, { streamOpen: opening, streamParam: opening ? true : null }))
    if (opening) setMobileOpened((current) => ({ ...current, stream: true }))
    setLayout((current) => {
      if (opening && sheetLayout) {
        return { ...current, streamOpen: true, leftOpen: false }
      }
      return { ...current, streamOpen: opening }
    })
  }, [sheetLayout, effectiveStreamOpen, route])
  // The badge is the stream-state control only: pause/resume/reconnect.
  // Opening the panel moved to its own button beside In this view.
  const handleStreamControlClick = useCallback(() => {
    if (stream.status === 'closed') {
      stream.retry()
      return
    }
    stream.togglePaused()
  }, [stream])

  const focusedBudget = (route.budget ?? 'all') as GraphNodeBudget
  const focusedNextBudget = nextGraphBudget(focusedBudget)
  const toggleTypePanel = useCallback(
    (id: BrowserCollection) => {
      if (
        browseCollection === id &&
        layout.leftOpen &&
        mobileLeftAllowed &&
        leftView === 'browser'
      ) {
        // Close the browser surface; the column closes with it
        // (the detail surface is not open behind it).
        setBrowseCollection('')
        pushNavigate(
          graphRouteHref(route, {
            browser: null,
            browserId: null,
            browserIdRaw: null,
            ...(id === 'search' ? { searchQ: null } : {}),
          }),
        )
        setLayout((current) => ({ ...current, leftOpen: false }))
        return
      }
      // Opening a browser closes any open detail.
      setMobileOpened((current) => ({ ...current, left: true }))
      clearSelection()
      setBrowseCollection(id)
      setLeftView('browser')
      setLayout((current) => ({ ...current, leftOpen: true }))
      pushNavigate(graphRouteHref(route, { browser: id, browserId: null, browserIdRaw: null }))
      if (sheetLayout) closeRightSheet()
    },
    [
      browseCollection,
      layout.leftOpen,
      mobileLeftAllowed,
      leftView,
      sheetLayout,
      closeRightSheet,
      route,
      clearSelection,
      setBrowseCollection,
      setLeftView,
    ],
  )
  const toggleInViewPanel = useCallback(() => {
    const opening = !showInView
    pushNavigate(graphRouteHref(route, { inViewParam: opening ? null : false }))
    if (opening) setMobileOpened((current) => ({ ...current, inView: true }))
    setLayout((current) => ({
      ...current,
      inViewOpen: opening,
      ...(sheetLayout && opening ? { leftOpen: false } : {}),
    }))
  }, [showInView, sheetLayout, route])
  // Url surface params for the two right-column panels: when the
  // address names them, they win over the persisted layout, so
  // Back/Forward restore them with the rest of the surface state.
  useEffect(() => {
    const inViewParam = route.inViewParam
    if (inViewParam !== null) {
      setLayout((current) =>
        current.inViewOpen === inViewParam ? current : { ...current, inViewOpen: inViewParam },
      )
    }
  }, [route.inViewParam])
  useEffect(() => {
    const streamParam = route.streamParam
    if (streamParam !== null) {
      setLayout((current) =>
        current.streamOpen === streamParam ? current : { ...current, streamOpen: streamParam },
      )
    }
  }, [route.streamParam])
  const overviewNextBudget = ov.overviewNextBudget
  useEffect(() => {
    const onFocusSearch = () => {
      clearSelection()
      setBrowseCollection('search')
      setLeftView('browser')
      setLayout((current) => ({ ...current, leftOpen: true }))
      pushNavigate(
        graphRouteHref(route, { browser: 'search', browserId: null, browserIdRaw: null }),
      )
    }
    window.addEventListener('forgetful-ui:focus-search', onFocusSearch)
    return () => window.removeEventListener('forgetful-ui:focus-search', onFocusSearch)
  }, [clearSelection, setBrowseCollection, setLeftView, route])
  useEffect(() => {
    const onToggleType = (event: Event) => {
      const type = (event as CustomEvent<{ type?: unknown }>).detail?.type
      if (typeof type === 'string') {
        toggleTypePanel(type as BrowserCollection)
      }
    }
    window.addEventListener('forgetful-ui:toggle-type', onToggleType)
    return () => window.removeEventListener('forgetful-ui:toggle-type', onToggleType)
  }, [toggleTypePanel])
  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('forgetful-ui:layout-changed', {
        detail: { browseCollection, leftOpen: layout.leftOpen, leftView },
      }),
    )
  }, [layout.leftOpen, browseCollection, leftView])
  const dataReady = isFocused
    ? gate === 'open' && fg.graphState.status === 'ready'
    : ov.overviewState.status === 'ready' && ov.display.nodes.length > 0
  // While data loads the canvas itself is the loading state: it
  // paints dark and empty, then populates as pages land. The
  // status strip carries the honest loading line; no centred
  // boxed loading state.
  const showCanvas =
    dataReady ||
    (!isFocused && ov.overviewState.status === 'loading') ||
    (isFocused && gate === 'open' && fg.graphState.status === 'loading')
  const graphLoading = isFocused
    ? gate === 'open' && fg.graphState.status === 'loading'
    : ov.overviewState.status === 'loading'
  // Activity-access highlight: automatic while the live stream is
  // connected. A read/query/access frame briefly rings the accessed
  // node (and warms its edges) on the canvas — purely visual, no
  // camera move, no selection, no reload — in every load mode, and
  // it expires on a short timer. Frames only arrive while the
  // stream is connected and not paused, so delivery is the gate;
  // pausing (the Connected button or the rail switch, which also
  // arrives here as paused) or disabling the stream clears any live
  // highlight, while a transient reconnect keeps the short-lived
  // ring until it expires. There is no separate toggle. Hover and
  // selection highlights still win in the canvas drawing where
  // they overlap.
  const [accessHighlightId, setAccessHighlightId] = useState<string | null>(null)
  const accessHighlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const accessHighlightSeqRef = useRef<number | null>(null)
  useEffect(() => {
    if (stream.status === 'paused' || stream.status === 'disabled') {
      setAccessHighlightId(null)
      return
    }
    const frame = stream.lastEvent
    if (frame === null || frame.seq === accessHighlightSeqRef.current) return
    const nodeId = accessHighlightNodeId(frame)
    if (nodeId === null) return
    accessHighlightSeqRef.current = frame.seq
    setAccessHighlightId(nodeId)
    if (accessHighlightTimerRef.current !== null) {
      clearTimeout(accessHighlightTimerRef.current)
    }
    accessHighlightTimerRef.current = setTimeout(() => setAccessHighlightId(null), 3000)
  }, [stream.lastEvent, stream.status])
  useEffect(
    () => () => {
      if (accessHighlightTimerRef.current !== null) {
        clearTimeout(accessHighlightTimerRef.current)
      }
    },
    [],
  )

  const onBudgetChange = isFocused
    ? (next: GraphNodeBudget | string | null) => navigate(graphRouteHref(route, { budget: next }))
    : (next: GraphNodeBudget | string | null) => ov.updateRoute({ budget: next })
  const onLoadModeChange = useCallback(
    (mode: GraphLoadMode) =>
      navigate(
        graphRouteHref(route, {
          loadMode: mode,
          batchSize: route.batchSize,
          // Compact implies cross-page edges: choosing it clears
          // any cross=0 from the address.
          ...(mode === 'compact' ? { crossPageEdges: true } : {}),
        }),
      ),
    [route],
  )
  const onBatchSizeChange = useCallback(
    (batchSize: number) => navigate(graphRouteHref(route, { loadMode: 'parallel', batchSize })),
    [route],
  )
  const onCrossPageEdgesChange = isFocused
    ? (enabled: boolean) => navigate(graphRouteHref(route, { crossPageEdges: enabled }))
    : (enabled: boolean) => ov.updateRoute({ crossPageEdges: enabled })

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div
        className="relative flex min-h-0 flex-1"
        style={mirrored ? { flexDirection: 'row-reverse' } : undefined}
      >
        {leftSurfaceVisible && (
          <LeftColumn
            mirrored={mirrored}
            layout={layout}
            setLayout={setLayout}
            leftView={leftView === 'detail' && !detailVisible ? 'browser' : leftView}
            browseCollection={browseCollection}
            onCloseBrowseCollection={() => {
              // Close the browser surface even when it is showing
              // as the fallback for an empty detail state. Closing
              // search also clears its query parameter.
              setBrowseCollection('')
              navigate(
                graphRouteHref(route, {
                  browser: null,
                  ...(browseCollection === 'search' ? { searchQ: null } : {}),
                }),
              )
              if (leftView === 'browser') {
                setLayout((current) => ({ ...current, leftOpen: false }))
              }
            }}
            onCloseDetail={closeDetail}
            onBackToPlan={handleBackToPlan}
            onOpenBoardPlan={(planId) => {
              // Opening the board never closes the plan detail: it
              // stays open beside the board until the user closes
              // it manually (the reopen badge covers that case).
              setLeftView('detail')
              setLayout((current) => (current.leftOpen ? current : { ...current, leftOpen: true }))
              pushNavigate(
                graphRouteHref(route, { browser: 'plans', browserId: planId, boardPlanId: planId }),
              )
            }}
            boardOpenPlanId={boardPlanId}
            newTaskOpenForPlan={newTaskOpenForPlan}
            onCloseNewTask={() => setNewTaskOpenForPlan(null)}
            detailTitle={detailTitle}
            entitySummaries={entitySummaries}
            onEntitySummaries={onListSummaries}
            sessionDetailActive={sessionInspectorActive}
            urlMismatch={effectiveMismatch}
            urlCandidates={urlDetail.candidates ?? null}
            urlPending={urlDetail.pending === true}
            urlDetailNodeId={urlDetail.nodeId}
            route={route}
            capabilities={capabilities}
            retryCapabilities={retryCapabilities}
            writesAdvertised={writesAdvertised}
            effectiveNode={effectiveNode}
            focusFallbackNode={focusFallbackNode}
            detail={detail}
            refreshGraphData={refreshGraphData}
            planContextTask={planContextTask}
            onSelectNodeRequest={selectRecordWithContext}
            taskBackRef={taskBackRef}
            onRecordCreated={handleRecordCreated}
            focusHrefFor={focusHrefFor}
            connection={connection}
            scopedProjectId={scopedProjectId}
            onDockClickCapture={onDockClickCapture}
            selectedPlanTask={selectedPlanTask}
          />
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <GraphBoardSection
            isFocused={isFocused}
            focus={gateInfo.focus}
            focuses={focuses}
            pendingFocuses={pendingFocuses}
            onRemoveFocus={handleRemoveFocus}
            onNodeFocusGesture={handleNodeFocusGesture}
            fg={fg}
            ov={ov}
            route={route}
            gate={gate}
            overviewHref={overviewHref}
            onBudgetChange={onBudgetChange}
            onCrossPageEdgesChange={onCrossPageEdgesChange}
            resetLayout={resetLayout}
            refreshGraphData={refreshGraphData}
            theme={theme}
            onToggleTheme={onToggleTheme}
            showCanvas={showCanvas}
            graphLoading={graphLoading}
            merge={merge}
            effectiveId={effectiveId}
            selectNode={handleNodeSelect}
            onSkippedEdges={setSkippedEdges}
            layout={layout}
            setLayout={setLayout}
            connection={connection}
            onToggleStream={handleStreamControlClick}
            onToggleStreamPanel={toggleStreamPanel}
            effectiveStreamOpen={effectiveStreamOpen}
            effectiveInViewOpen={showInView}
            sheetCovering={isMobile && (leftSurfaceVisible || effectiveStreamOpen || showInView)}
            titleCovered={sheetLayout && leftSurfaceVisible}
            onToggleInView={toggleInViewPanel}
            boardPlanId={boardPlanId}
            boardMode={route.boardMode}
            boardFrames={boardFrames}
            boardDetailLabel={boardDetailLabel}
            onShowBoardDetail={showBoardDetail}
            onNewTask={openNewTaskForBoard}
            accessHighlightId={accessHighlightId}
            onLoadModeChange={onLoadModeChange}
            onBatchSizeChange={onBatchSizeChange}
            focusDetailLabel={focusDetailLabel}
            onShowFocusDetail={handleShowFocusDetail}
            writesAdvertised={writesAdvertised}
            onStageSelectTask={(taskId) => selectRecordWithContext('task', taskId)}
            onCloseBoard={closeBoard}
            streamStatus={stream.status}
            streamPaused={stream.paused}
            capabilities={capabilities}
            disabledFeatures={disabledFeatures}
            retryCapabilities={retryCapabilities}
            effectiveNode={effectiveNode}
            sessionInspectorActive={sessionInspectorActive}
            mirrored={mirrored}
            browseNotice={browseNotice}
            onDismissNotice={() => setBrowseNotice(null)}
            onClearProjectFilter={clearProjectFilter}
          />
        </div>

        {(effectiveStreamOpen || showInView) && (
          <RightColumn
            showInView={showInView}
            streamOpenEffective={effectiveStreamOpen}
            mirrored={mirrored}
            layout={layout}
            setLayout={setLayout}
            route={route}
            capabilities={capabilities}
            writesAdvertised={writesAdvertised}
            stream={stream}
            merge={merge}
            effectiveId={effectiveId}
            selectNode={handleNodeSelect}
            edgeSummary={edgeSummary}
            isFocused={isFocused}
            ov={ov}
            fg={fg}
            focusedBudget={focusedBudget}
            focusedNextBudget={focusedNextBudget}
            overviewNextBudget={overviewNextBudget}
            connection={connection}
            hiddenEdgeCount={isFocused ? fg.hiddenEdgeCount : undefined}
            onClearProjectFilter={clearProjectFilter}
            onShowHiddenTypes={showHiddenTypes}
            skippedEdges={skippedEdges}
            browseNotice={browseNotice}
            focusedToggleEdgeGroup={focusedToggleEdgeGroup}
            onCloseStreamPanel={toggleStreamPanel}
            onCloseInViewPanel={toggleInViewPanel}
          />
        )}
      </div>
    </div>
  )
}

export default function GraphScreen({
  route,
  railSide = 'left',
  capabilities,
  retryCapabilities,
  writesAdvertised,
  connection,
  theme = 'light',
  onToggleTheme,
}: {
  route: GraphRoute
  railSide?: 'left' | 'right'
  capabilities: CapabilityState
  retryCapabilities: () => void
  writesAdvertised: boolean
  connection: ConnectionState
  theme?: 'light' | 'dark'
  onToggleTheme?: () => void
}) {
  // One shell for overview and focused neighbourhoods alike: the data
  // source branches inside, but selection, dock, browser panel and
  // inspector keep their identity (and typed panel state and focus)
  // when a filter or selection crosses between the two.
  const shell = (
    <GraphShellOverview
      route={route}
      railSide={railSide}
      capabilities={capabilities}
      retryCapabilities={retryCapabilities}
      writesAdvertised={writesAdvertised}
      connection={connection}
      theme={theme}
      onToggleTheme={onToggleTheme}
    />
  )
  return (
    <ActivityStreamProvider
      capabilities={capabilities}
      externallyPaused={route.liveParam === false}
    >
      {shell}
    </ActivityStreamProvider>
  )
}
