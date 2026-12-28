import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, getSubgraph, isAbortError } from '../../api/client'
import type {
  GraphNodeRecord,
  GraphNodeType,
  SubgraphEdge,
  SubgraphResponse,
} from '../../api/types'
import type { CapabilityState } from '../../hooks/useCapabilities'
import {
  EDGE_GROUP_ORDER,
  type EdgeGroupId,
  edgeGroupFor,
  normalizeHiddenEdgeGroups,
} from '../../lib/graphEdges'
import {
  CORE_GRAPH_NODE_TYPES,
  GRAPH_NODE_TYPES,
  nodeFocusLabel,
  normalizeGraphNodeTypes,
  normalizeHiddenGraphNodeTypes,
} from '../../lib/graphStyle'
import { clearIdTitleCache } from '../../lib/idTitles'
import type { GraphFocus, GraphNodeBudget, GraphRoute } from '../../router'
import { navigate } from '../../router'
import { typeDisabledByCapability } from './clusters'
import { loadGraphOverview, loadMoreOverviewPage } from './load'
import {
  COLLECTION_LABELS,
  ENTITY_CAP,
  errorMessage,
  formatGraphCount,
  type GraphState,
  graphRouteHref,
  maxNodesForBudget,
  nextGraphBudget,
  type OverviewData,
  type OverviewProgress,
  type OverviewState,
  scopeOverviewData,
  UNLIMITED_MAX_NODES,
} from './state'

/**
 * Loaded-corpus caches: returning to a scope already walked (Back,
 * type toggles, focus hops) restores instantly instead of
 * re-walking every page. Entries are keyed by the FETCH scope
 * (project, budget, cross-page, fetched type set); display-side
 * filters (node types, hidden groups, panel filters, project
 * scoping) apply on top of the cached raw data, so changing them
 * never refetches. Explicit refresh clears the relevant entry.
 */
const overviewCache = new Map<string, OverviewData>()
const focusedCache = new Map<string, SubgraphResponse>()

/** Test hygiene: module caches intentionally persist for the app session. */
/**
 * Graph-side obsolete filtering (`graphObsolete` in the address,
 * separate from the memory browser's list-local `obsolete` flag).
 * The mode is sent to the server as the `obsolete` parameter on
 * every graph request (overview pages, the compact projection and
 * focussed subgraphs), so `all` includes obsolete memories and
 * `only` asks the server for obsolete memories. This client-side
 * pass is the second line, for servers that answer with the flag
 * on node data but ignore the parameter:
 *
 * - default (not obsolete): a memory flagged `is_obsolete` drops.
 * - `all`: everything passes.
 * - `only`: obsolete memories pass, plus their kept neighbours
 *   (nodes joined to a kept obsolete memory by an edge, whatever
 *   their type or obsolete flag), so the neighbourhood stays
 *   readable. Isolated nodes — notably projects the overview
 *   always carries — drop unless they neighbour a kept memory.
 *   Focussed centres always pass.
 *
 * When no memory in the response carries an `is_obsolete` flag at
 * all, the server was asked for obsolete-only (wire value
 * `obsolete`) and filtered itself (graph node data does not always
 * carry the flag), so the
 * returned memories pass as kept obsolete memories instead of
 * being dropped for lacking a field the server never sends.
 */
export function graphObsoleteVisibleNodes(
  route: GraphRoute,
  nodes: GraphNodeRecord[],
  edges: readonly SubgraphEdge[],
  keepIds: readonly string[] = [],
): GraphNodeRecord[] {
  const keepIdSet = new Set(keepIds)
  const mode = route.graphObsolete
  if (mode === 'all') return nodes
  if (mode === null) {
    return nodes.filter(
      (node) => keepIdSet.has(node.id) || node.type !== 'memory' || node.data.is_obsolete !== true,
    )
  }
  const memories = nodes.filter((node) => node.type === 'memory')
  const flagged = memories.filter((node) => typeof node.data.is_obsolete === 'boolean')
  const keptMemories =
    flagged.length === 0 ? memories : memories.filter((node) => node.data.is_obsolete === true)
  const keptMemoryIds = new Set(keptMemories.map((node) => node.id))
  const neighbourIds = new Set<string>()
  for (const edge of edges) {
    if (keptMemoryIds.has(edge.source)) neighbourIds.add(edge.target)
    if (keptMemoryIds.has(edge.target)) neighbourIds.add(edge.source)
  }
  return nodes.filter(
    (node) => keepIdSet.has(node.id) || keptMemoryIds.has(node.id) || neighbourIds.has(node.id),
  )
}

export function clearGraphDataCaches(): void {
  overviewCache.clear()
  focusedCache.clear()
}
function cacheSet<K, V>(map: Map<K, V>, key: K, value: V): void {
  map.delete(key)
  map.set(key, value)
  while (map.size > 8) {
    const oldest = map.keys().next().value
    if (oldest === undefined) break
    map.delete(oldest)
  }
}

export function useOverviewGraph(route: GraphRoute, capabilities: CapabilityState, enabled = true) {
  const [overviewState, setOverviewState] = useState<OverviewState>({
    status: 'loading',
    data: null,
    loadedMemories: 0,
    totalMemories: null,
    pages: 0,
  })
  const [refreshToken, setRefreshToken] = useState(0)

  const capabilityResolved = capabilities.status !== 'loading'
  const effectiveTypes = useMemo(() => {
    let types = normalizeGraphNodeTypes(route.nodeTypes)
    types = types.filter((type) => !typeDisabledByCapability(type, capabilities))
    if (route.projectId !== null && types.includes('task') && !types.includes('plan')) {
      types = types.filter((type) => type !== 'task')
    }
    return types
  }, [route.nodeTypes, route.projectId, capabilities])
  // The fetch set is the maximal capability-available set, cached
  // per scope: node-type toggles then only re-filter locally.
  const fetchTypes = useMemo(
    () => GRAPH_NODE_TYPES.filter((type) => !typeDisabledByCapability(type, capabilities)),
    [capabilities],
  )
  const fetchTypeKey = fetchTypes.join(',')
  const fetchKey = `${route.projectId ?? ''}|${route.budget ?? 'default'}|${route.crossPageEdges}|${route.loadMode}|${route.batchSize}|${route.graphObsolete ?? ''}|${fetchTypeKey}`

  // biome-ignore lint/correctness/useExhaustiveDependencies: route/capability/type changes reload
  useEffect(() => {
    if (!enabled) return
    if (!capabilityResolved) {
      setOverviewState({
        status: 'loading',
        data: null,
        loadedMemories: 0,
        totalMemories: null,
        pages: 0,
      })
      return
    }
    const cached = overviewCache.get(fetchKey)
    if (cached !== undefined && refreshToken === 0) {
      setOverviewState({ status: 'ready', data: cached })
      return
    }
    const controller = new AbortController()
    let active = true
    let lastPartialPublish = 0
    let latestProgress: OverviewProgress = {
      loadedMemories: 0,
      totalMemories: null,
      pages: 0,
    }
    setOverviewState({ status: 'loading', data: null, ...latestProgress })
    loadGraphOverview(
      fetchTypes,
      route.projectId,
      controller.signal,
      (progress) => {
        latestProgress = progress
        if (active && !controller.signal.aborted) {
          setOverviewState((previous) => ({
            status: 'loading',
            data: previous.status === 'loading' ? previous.data : null,
            ...progress,
          }))
        }
      },
      {
        memoryBudget: typeof route.budget === 'number' ? route.budget : null,
        crossPageEdges: route.crossPageEdges,
        loadMode: route.loadMode,
        batchSize: route.batchSize,
        obsolete: route.graphObsolete,
        onPartial: (data) => {
          if (!active || controller.signal.aborted) return
          cacheSet(overviewCache, fetchKey, data)
          // Publish partial pages incrementally but bounded: a
          // 1,000-page load must not re-render the canvas per page.
          const now = performance.now()
          if (now - lastPartialPublish < 150) return
          lastPartialPublish = now
          setOverviewState((previous) =>
            previous.status === 'loading' ? { ...previous, data } : previous,
          )
        },
      },
    )
      .then((data) => {
        if (!active || controller.signal.aborted) return
        cacheSet(overviewCache, fetchKey, data)
        setOverviewState({ status: 'ready', data })
      })
      .catch((error: unknown) => {
        if (!active || controller.signal.aborted || isAbortError(error)) return
        setOverviewState({
          status: 'error',
          message: errorMessage(error),
          ...latestProgress,
        })
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [
    route.projectId,
    fetchKey,
    refreshToken,
    capabilityResolved,
    route.budget,
    route.crossPageEdges,
    enabled,
  ])

  const rawData =
    overviewState.status === 'ready'
      ? overviewState.data
      : overviewState.status === 'loading'
        ? overviewState.data
        : null
  const scoped = useMemo(
    () =>
      rawData
        ? scopeOverviewData(rawData, route.projectId)
        : { nodes: [] as GraphNodeRecord[], edges: [] as SubgraphEdge[] },
    [rawData, route.projectId],
  )
  const displayInfo = useMemo(() => {
    const hiddenTypes = new Set(route.hiddenNodeTypes)
    const visibleTypes = new Set(effectiveTypes)
    const hiddenGroups = new Set(route.hiddenEdgeGroups)
    const typed = scoped.nodes.filter(
      (node) => visibleTypes.has(node.type) && !hiddenTypes.has(node.type),
    )
    const nodes = graphObsoleteVisibleNodes(route, typed, scoped.edges)
    const ids = new Set(nodes.map((node) => node.id))
    return {
      display: {
        nodes,
        edges: scoped.edges.filter(
          (edge) =>
            ids.has(edge.source) &&
            ids.has(edge.target) &&
            !hiddenGroups.has(edgeGroupFor(edge.type)),
        ),
      },
    }
  }, [scoped, route, effectiveTypes])
  const display = displayInfo.display
  const visibilityEmpty =
    overviewState.status === 'ready' && display.nodes.length === 0 && scoped.nodes.length > 0
  // A link change alters edges, not just the selected node's detail, so it
  // refreshes the graph data too (useNodeDetail also refetches on the token).
  // Selection state lives here and the canvas is not remounted, so neither
  // the selection nor the camera moves.
  const refreshGraphData = useCallback(() => {
    clearIdTitleCache()
    overviewCache.clear()
    setRefreshToken((value) => value + 1)
  }, [])

  const projectNodes = rawData
    ? rawData.nodes
        .filter((node) => node.type === 'project')
        .sort((left, right) => left.label.localeCompare(right.label))
    : []
  const projectIsKnown = projectNodes.some((node) => node.id === `project_${route.projectId}`)
  const memoryCount = display.nodes.filter((node) => node.type === 'memory').length
  const projectCount = display.nodes.filter((node) => node.type === 'project').length
  const unavailableSelectedTypes = route.nodeTypes.filter((type) => !effectiveTypes.includes(type))
  const truncatedCollections =
    rawData?.truncatedCollections ??
    ((rawData?.maxEntityCount ?? 0) >= ENTITY_CAP ? ['entity'] : null)
  const shownTruncatedCollections = (truncatedCollections ?? []).filter((type) =>
    effectiveTypes.includes(type as GraphNodeType),
  )
  const loadedByType = new Map<GraphNodeType, number>()
  for (const node of scoped.nodes) {
    loadedByType.set(node.type, (loadedByType.get(node.type) ?? 0) + 1)
  }
  const completenessParts: string[] = []
  if (rawData) {
    completenessParts.push(
      `Memories: ${formatGraphCount(rawData.loadedMemories)} of ${formatGraphCount(rawData.totalMemories)}`,
    )
    if (rawData.sampled) {
      completenessParts.push(
        `sample: ${formatGraphCount(display.nodes.length)} of ${
          rawData.nodesTotal !== null ? formatGraphCount(rawData.nodesTotal) : 'unknown'
        } nodes`,
      )
    }
    for (const type of effectiveTypes) {
      if (type === 'memory') continue
      const loaded = loadedByType.get(type) ?? 0
      const total = rawData.collectionTotals?.[type]
      const capped = shownTruncatedCollections.includes(type)
      if (loaded === 0 && total === undefined && !capped) continue
      const plural = COLLECTION_LABELS[type]?.[1] ?? type
      completenessParts.push(
        `${plural}: ${formatGraphCount(loaded)} of ${total !== undefined ? formatGraphCount(total) : 'unknown'}`,
      )
    }
  }
  const overviewNextBudget =
    rawData?.stoppedByBudget && rawData.memoryBudget !== null
      ? nextGraphBudget(rawData.memoryBudget)
      : null

  function updateRoute(params: {
    nodeTypes?: GraphNodeType[]
    projectId?: number | null
    hiddenNodeTypes?: GraphNodeType[]
    hiddenEdgeGroups?: readonly EdgeGroupId[]
    budget?: GraphNodeBudget | string | null
    crossPageEdges?: boolean
  }): void {
    navigate(
      graphRouteHref(route, {
        nodeTypes: params.nodeTypes ?? effectiveTypes,
        projectId: params.projectId,
        hiddenNodeTypes:
          params.hiddenNodeTypes === undefined
            ? route.hiddenNodeTypes
            : normalizeHiddenGraphNodeTypes(params.hiddenNodeTypes),
        hiddenEdgeGroups:
          params.hiddenEdgeGroups === undefined
            ? route.hiddenEdgeGroups
            : normalizeHiddenEdgeGroups(params.hiddenEdgeGroups),
        budget: params.budget === undefined ? route.budget : params.budget,
        crossPageEdges: params.crossPageEdges ?? route.crossPageEdges,
      }),
    )
  }

  function toggleEdgeGroup(group: EdgeGroupId, visible: boolean): void {
    const hidden = new Set(route.hiddenEdgeGroups)
    if (visible) hidden.delete(group)
    else hidden.add(group)
    updateRoute({ hiddenEdgeGroups: Array.from(hidden) })
  }

  function setCoreVisible(type: GraphNodeType, visible: boolean): void {
    const hidden = new Set(route.hiddenNodeTypes)
    if (visible) hidden.delete(type)
    else hidden.add(type)
    updateRoute({ hiddenNodeTypes: Array.from(hidden) })
  }

  const [loadMorePending, setLoadMorePending] = useState(false)
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null)
  const loadMore = useCallback(() => {
    if (!rawData?.hasMore || loadMorePending) return
    const current = rawData
    setLoadMorePending(true)
    setLoadMoreError(null)
    const controller = new AbortController()
    loadMoreOverviewPage(current, fetchTypes, route.projectId, controller.signal)
      .then((data) => setOverviewState({ status: 'ready', data }))
      .catch((error: unknown) => {
        if (!isAbortError(error)) setLoadMoreError(errorMessage(error))
      })
      .finally(() => setLoadMorePending(false))
  }, [rawData, loadMorePending, fetchTypes, route.projectId])

  function setAllTypes(checked: boolean): void {
    if (checked) {
      updateRoute({ nodeTypes: [...GRAPH_NODE_TYPES], hiddenNodeTypes: [] })
    } else {
      updateRoute({ nodeTypes: [], hiddenNodeTypes: [...CORE_GRAPH_NODE_TYPES] })
    }
  }

  function setAllEdgeGroups(checked: boolean): void {
    updateRoute({ hiddenEdgeGroups: checked ? [] : [...EDGE_GROUP_ORDER] })
  }

  function toggleType(type: GraphNodeType, checked: boolean): void {
    let next = checked
      ? normalizeGraphNodeTypes([...effectiveTypes, type])
      : effectiveTypes.filter((candidate) => candidate !== type)
    if (!checked && type === 'plan') {
      next = next.filter((candidate) => candidate !== 'task')
    }
    updateRoute({ nodeTypes: next })
  }
  return {
    overviewState,
    refreshToken,
    rawData,
    scoped,
    display,
    visibilityEmpty,
    effectiveTypes,
    refreshGraphData,
    projectNodes,
    projectIsKnown,
    memoryCount,
    projectCount,
    unavailableSelectedTypes,
    shownTruncatedCollections,
    loadedByType,
    completenessParts,
    overviewNextBudget,
    hasMore: rawData?.hasMore ?? false,
    sampled: rawData?.sampled ?? false,
    loadMore,
    loadMorePending,
    loadMoreError,
    updateRoute,
    toggleEdgeGroup,
    setCoreVisible,
    toggleType,
    setAllTypes,
    setAllEdgeGroups,
  }
}

/**
 * Client-side union of per-anchor subgraph responses for a focused
 * set: nodes deduped by id (first response wins), edges deduped by
 * id. Edges whose endpoints are both in the union stay visible
 * (including links between different neighbourhoods); dangling
 * edges are kept in the data so the existing endpoint filter can
 * still count and report them as hidden. No server change: the
 * focused set is fetched as one depth-N subgraph per anchor.
 */
export function unionFocusSubgraphs(responses: SubgraphResponse[]): SubgraphResponse {
  const nodes: SubgraphResponse['nodes'] = []
  const seenNodes = new Set<string>()
  for (const response of responses) {
    for (const node of response.nodes) {
      if (seenNodes.has(node.id)) continue
      seenNodes.add(node.id)
      nodes.push(node)
    }
  }
  const edges: SubgraphResponse['edges'] = []
  const seenEdges = new Set<string>()
  for (const response of responses) {
    for (const edge of response.edges) {
      if (seenEdges.has(edge.id)) continue
      seenEdges.add(edge.id)
      edges.push(edge)
    }
  }
  const first = responses[0]
  return {
    nodes,
    edges,
    meta: {
      center_node_id: first?.meta.center_node_id ?? '',
      depth: first?.meta.depth ?? 1,
      node_types: [...new Set(responses.flatMap((response) => response.meta.node_types))],
      max_nodes: responses.reduce((sum, response) => sum + response.meta.max_nodes, 0),
      edge_count: edges.length,
      truncated: responses.some((response) => response.meta.truncated),
    },
  }
}

export function useFocusedGraph(route: GraphRoute, focuses: GraphFocus[], enabled = true) {
  const [graphState, setGraphState] = useState<GraphState>({ status: 'loading' })
  const [refreshToken, setRefreshToken] = useState(0)
  const anchorIds = focuses.map((anchor) => `${anchor.type}_${anchor.id}`)
  const centerId = anchorIds[0] ?? ''

  // A different anchor set is a different union neighbourhood.
  // Keeping the old selection because the new set happens to
  // contain that node shows one record under another record's
  // heading; depth changes and refreshes keep the selection
  // because they do not change the set.
  const focusedKey = `${anchorIds.join(',')}|${route.depth}|${route.budget ?? 'all'}|${route.graphObsolete ?? ''}`
  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshToken triggers a reload
  useEffect(() => {
    if (!enabled || focuses.length === 0) return
    const cachedFocused = focusedCache.get(focusedKey)
    if (cachedFocused !== undefined && refreshToken === 0) {
      setGraphState({ status: 'ready', data: cachedFocused })
      return
    }
    const controller = new AbortController()
    let active = true
    setGraphState({ status: 'loading' })
    const maxNodes = maxNodesForBudget(route.budget, UNLIMITED_MAX_NODES)
    void (async () => {
      // One depth-N subgraph per anchor, fetched together; a 404
      // (or an answer without its anchor) drops only that anchor,
      // and the set is missing only when every anchor is.
      const results = await Promise.all(
        focuses.map(async (anchor) => {
          const anchorId = `${anchor.type}_${anchor.id}`
          try {
            const data = await getSubgraph(
              { nodeId: anchorId, depth: route.depth, maxNodes, obsolete: route.graphObsolete },
              controller.signal,
            )
            if (!Array.isArray(data.nodes) || !Array.isArray(data.edges)) {
              throw new Error('The graph response was not valid.')
            }
            return data.nodes.some((node) => node.id === anchorId)
              ? { data, absentReason: null }
              : { data: null, absentReason: 'no-centre' as const }
          } catch (error) {
            if (isAbortError(error) || controller.signal.aborted) throw error
            if (error instanceof ApiError && error.status === 404) {
              return { data: null, absentReason: '404' as const }
            }
            throw error
          }
        }),
      )
      if (!active || controller.signal.aborted) return
      const present = results.flatMap((result) => (result.data === null ? [] : [result.data]))
      if (present.length === 0) {
        // A lone anchor whose 200 response omitted it is a malformed
        // answer, surfaced as an error (the pre-multi behaviour). A
        // 404, or every anchor absent in a set, is simply missing.
        const only = results[0]
        const onlyAnchor = focuses[0]
        if (
          focuses.length === 1 &&
          only !== undefined &&
          onlyAnchor !== undefined &&
          only.absentReason === 'no-centre'
        ) {
          setGraphState({
            status: 'error',
            message: `The response did not include ${nodeFocusLabel(onlyAnchor.type, onlyAnchor.id)}.`,
          })
          return
        }
        setGraphState({ status: 'missing' })
        return
      }
      const data = unionFocusSubgraphs(present)
      cacheSet(focusedCache, focusedKey, data)
      setGraphState({ status: 'ready', data })
    })().catch((error: unknown) => {
      if (!active || controller.signal.aborted || isAbortError(error)) return
      setGraphState({ status: 'error', message: errorMessage(error) })
    })
    return () => {
      active = false
      controller.abort()
    }
  }, [focusedKey, route.depth, refreshToken, route.budget, enabled])

  // The last ready union for this anchor set, kept on screen while
  // a refresh runs: dropping to an empty graph mid-refresh would
  // unmount the detail surface (and any editor in it) under the
  // user's edit. The loading status still reports honestly.
  const retainedRef = useRef<{ key: string; data: SubgraphResponse } | null>(null)
  useEffect(() => {
    if (graphState.status === 'ready')
      retainedRef.current = { key: focusedKey, data: graphState.data }
  }, [graphState, focusedKey])
  const effectiveData =
    graphState.status === 'ready'
      ? graphState.data
      : retainedRef.current?.key === focusedKey
        ? retainedRef.current.data
        : null
  const nodes =
    effectiveData === null
      ? []
      : graphObsoleteVisibleNodes(route, effectiveData.nodes, effectiveData.edges, anchorIds)
  const refreshGraphData = useCallback(() => {
    clearIdTitleCache()
    focusedCache.clear()
    setRefreshToken((value) => value + 1)
  }, [])
  const endpointEdges = useMemo(() => {
    if (effectiveData === null) return []
    const ids = new Set(effectiveData.nodes.map((node) => node.id))
    return effectiveData.edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target))
  }, [effectiveData])
  const visibleEdges = useMemo(() => {
    const hiddenGroups = new Set(route.hiddenEdgeGroups)
    return endpointEdges.filter((edge) => !hiddenGroups.has(edgeGroupFor(edge.type)))
  }, [endpointEdges, route.hiddenEdgeGroups])
  const hiddenEdgeCount = effectiveData ? effectiveData.edges.length - endpointEdges.length : 0
  return {
    graphState,
    refreshToken,
    refreshGraphData,
    centerId,
    nodes,
    visibleEdges,
    hiddenEdgeCount,
  }
}

/**
 * Canvas-first workspace shell — the only graph view. The canvas fills the working
 * area; collections live in a collapsible dock on the left and the
 * selected record in the inspector on the right, recomposing the shared
 * graph panels. Plans keeps its board destination; dashboard material
 * appears as status in the bottom bar. A legacy shell parameter on an old
 * shared link is simply ignored: this is the view either way.
 */
