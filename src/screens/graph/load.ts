import { ApiError, getGraphOverview, isAbortError } from '../../api/client'
import type {
  GraphNodeRecord,
  GraphNodeType,
  GraphOverviewMeta,
  SubgraphEdge,
} from '../../api/types'
import { isGraphNodeType } from '../../lib/graphStyle'
import type { GraphLoadMode, GraphObsoleteFilter } from '../../router'
import {
  graphNumber,
  OVERVIEW_PAGE_SIZE,
  type OverviewData,
  type OverviewProgress,
  truncatedCollectionsFromMeta,
} from './state'

export function isOverviewMeta(value: unknown): value is GraphOverviewMeta {
  if (!value || typeof value !== 'object') return false
  const meta = value as Record<string, unknown>
  return (
    typeof meta.memory_count === 'number' &&
    typeof meta.total_memory_count === 'number' &&
    typeof meta.offset === 'number' &&
    typeof meta.limit === 'number' &&
    typeof meta.has_more === 'boolean'
  )
}

export function isOverviewNode(value: unknown): value is GraphNodeRecord {
  if (!value || typeof value !== 'object') return false
  const node = value as Record<string, unknown>
  return (
    typeof node.id === 'string' &&
    typeof node.label === 'string' &&
    typeof node.type === 'string' &&
    isGraphNodeType(node.type) &&
    !!node.data &&
    typeof node.data === 'object'
  )
}

export function isOverviewEdge(value: unknown): value is SubgraphEdge {
  if (!value || typeof value !== 'object') return false
  const edge = value as Record<string, unknown>
  return (
    typeof edge.id === 'string' &&
    typeof edge.source === 'string' &&
    typeof edge.target === 'string' &&
    typeof edge.type === 'string'
  )
}

export const OVERVIEW_SAMPLE_CAP = 1000

/** Safety ceiling for the default whole-corpus walk, far above operator scale. */
export const OVERVIEW_CEILING = 100_000

interface OverviewPage {
  nodes: GraphNodeRecord[]
  edges: SubgraphEdge[]
  totalMemories: number
  maxEntityCount: number
  truncatedCollections: string[] | null
  collectionTotals: Record<string, number> | null
  hasMore: boolean
}

async function fetchOverviewPage(
  nodeTypes: GraphNodeType[],
  projectId: number | null,
  offset: number,
  limit: number,
  crossPageEdges: boolean,
  signal: AbortSignal,
  obsolete: GraphObsoleteFilter | null = null,
): Promise<OverviewPage> {
  const response = await getGraphOverview(
    { nodeTypes, projectId, limit, offset, crossPageEdges, obsolete },
    signal,
  )
  if (
    !Array.isArray(response.nodes) ||
    !Array.isArray(response.edges) ||
    !isOverviewMeta(response.meta)
  ) {
    throw new Error('The graph overview response was not valid.')
  }
  const meta = response.meta
  if (
    !Number.isInteger(meta.offset) ||
    !Number.isInteger(meta.total_memory_count) ||
    !Number.isInteger(meta.limit) ||
    !Number.isInteger(meta.memory_count) ||
    meta.offset !== offset ||
    meta.limit < 1 ||
    meta.total_memory_count < 0 ||
    meta.memory_count < 0
  ) {
    throw new Error('The graph overview returned inconsistent pagination metadata.')
  }
  const pageMemoryCount = response.nodes.filter((node) => node.type === 'memory').length
  if (pageMemoryCount !== meta.memory_count) {
    throw new Error('The graph overview memory count did not match the page.')
  }
  const nodes: GraphNodeRecord[] = []
  const seen = new Set<string>()
  for (const candidate of response.nodes) {
    if (!isOverviewNode(candidate)) {
      throw new Error('The graph overview contained an invalid node.')
    }
    if (!seen.has(candidate.id)) {
      seen.add(candidate.id)
      nodes.push(candidate)
    }
  }
  const edges: SubgraphEdge[] = []
  const seenEdges = new Set<string>()
  for (const candidate of response.edges) {
    if (!isOverviewEdge(candidate)) {
      throw new Error('The graph overview contained an invalid connection.')
    }
    if (!seenEdges.has(candidate.id)) {
      seenEdges.add(candidate.id)
      edges.push(candidate)
    }
  }
  const truncatedSignal = truncatedCollectionsFromMeta(meta)
  const reportedTotals = meta.collection_limits?.totals
  let collectionTotals: Record<string, number> | null = null
  if (reportedTotals && typeof reportedTotals === 'object') {
    const validTotals: Record<string, number> = {}
    for (const [type, total] of Object.entries(reportedTotals)) {
      if (typeof total === 'number' && Number.isFinite(total) && total >= 0) {
        validTotals[type] = total
      }
    }
    if (Object.keys(validTotals).length > 0) collectionTotals = validTotals
  }
  return {
    nodes,
    edges,
    totalMemories: meta.total_memory_count,
    maxEntityCount: graphNumber(meta.entity_count) ?? 0,
    truncatedCollections: truncatedSignal,
    collectionTotals,
    hasMore: meta.has_more,
  }
}

function overviewDataFromPage(
  page: OverviewPage,
  loadedMemories: number,
  pages: number,
  options: {
    memoryBudget: number | null
    crossPageEdges: boolean
    pageLimit: number
    obsolete?: GraphObsoleteFilter | null
  },
): OverviewData {
  const stoppedByBudget = options.memoryBudget !== null && loadedMemories >= options.memoryBudget
  return {
    nodes: page.nodes,
    edges: page.edges,
    totalMemories: page.totalMemories,
    loadedMemories,
    pages,
    maxEntityCount: page.maxEntityCount,
    truncatedCollections: page.truncatedCollections,
    memoryBudget: options.memoryBudget,
    stoppedByBudget,
    crossPageEdges: options.crossPageEdges,
    collectionTotals: page.collectionTotals,
    hasMore: page.hasMore && loadedMemories < page.totalMemories && !stoppedByBudget,
    sampled: loadedMemories < page.totalMemories,
    pageLimit: options.pageLimit,
    projection: null,
    nodesTotal: null,
    edgesTotal: null,
    obsolete: options.obsolete ?? null,
  }
}

interface InFlightOverviewLoad {
  promise: Promise<OverviewData>
  progress: Set<(progress: OverviewProgress) => void>
  partial: Set<(data: OverviewData) => void>
  /** Aborts the detached walk; used when a different load mode supersedes it. */
  controller: AbortController
}

const inFlightOverviewLoads = new Map<string, InFlightOverviewLoad>()

export function loadGraphOverview(
  nodeTypes: GraphNodeType[],
  projectId: number | null,
  _signal: AbortSignal,
  onProgress: (progress: OverviewProgress) => void,
  options: {
    memoryBudget: number | null
    crossPageEdges: boolean
    onPartial?: (data: OverviewData) => void
    loadMode?: GraphLoadMode
    batchSize?: number
    obsolete?: GraphObsoleteFilter | null
  },
): Promise<OverviewData> {
  // Concurrent identical loads (StrictMode remounts) share one
  // in-flight whole-corpus walk on a detached signal, with
  // progress/partial callbacks fanned out to every caller;
  // entries evict on settle so a later reload walks afresh.
  const key = `${nodeTypes.join(',')}|${projectId ?? ''}|${options.memoryBudget ?? ''}|${options.crossPageEdges}|${options.loadMode ?? 'compact'}|${options.batchSize ?? 6}|${options.obsolete ?? ''}`
  const existing = inFlightOverviewLoads.get(key)
  if (existing) {
    existing.progress.add(onProgress)
    if (options.onPartial) existing.partial.add(options.onPartial)
    return existing.promise
  }
  // A load for a different mode (or parallel batch size) supersedes
  // any in-flight walk for the same scope: cancel the old detached
  // load instead of letting two modes race and interleave partial
  // publishes. Identical concurrent loads still share one entry
  // above; different scopes (project, budget, obsolete) keep theirs.
  const keyParts = key.split('|')
  for (const [otherKey, other] of [...inFlightOverviewLoads]) {
    if (otherKey === key) continue
    const otherParts = otherKey.split('|')
    const sameScope =
      otherParts[0] === keyParts[0] &&
      otherParts[1] === keyParts[1] &&
      otherParts[2] === keyParts[2] &&
      otherParts[3] === keyParts[3] &&
      otherParts[6] === keyParts[6]
    if (sameScope) {
      other.controller.abort()
      inFlightOverviewLoads.delete(otherKey)
    }
  }
  const detached = new AbortController()
  const entry: InFlightOverviewLoad = {
    promise: Promise.resolve(undefined as unknown as OverviewData),
    progress: new Set([onProgress]),
    partial: new Set(options.onPartial ? [options.onPartial] : []),
    controller: detached,
  }
  entry.promise = loadGraphOverviewOnce(
    nodeTypes,
    projectId,
    detached.signal,
    (progress) => {
      entry.progress.forEach((listener) => {
        listener(progress)
      })
    },
    {
      ...options,
      onPartial: (data) => {
        entry.partial.forEach((listener) => {
          listener(data)
        })
      },
    },
  )
  inFlightOverviewLoads.set(key, entry)
  const evict = () => {
    if (inFlightOverviewLoads.get(key) === entry) inFlightOverviewLoads.delete(key)
  }
  entry.promise.then(evict, evict)
  return entry.promise
}

/**
 * Compact projection transport: one bounded whole-graph request
 * instead of the paginated walk. Detection is reactive — a server
 * that predates the projection answers paginated (or 400s), and we
 * fall back to the walk for the rest of the session rather than
 * assuming a capability flag that may not exist.
 */
let compactUnsupported = false

/** Test hygiene: the unsupported latch is session state. */
export function resetCompactSupportProbe(): void {
  compactUnsupported = false
}

const COMPACT_MAX_NODES_CAP = 100_000

function parseCompactTotals(meta: GraphOverviewMeta): Record<string, number> | null {
  const reported =
    (meta.totals as Record<string, unknown> | undefined) ?? meta.collection_limits?.totals
  if (!reported || typeof reported !== 'object') return null
  const valid: Record<string, number> = {}
  for (const [type, total] of Object.entries(reported)) {
    if (typeof total === 'number' && Number.isFinite(total) && total >= 0) valid[type] = total
  }
  return Object.keys(valid).length > 0 ? valid : null
}

async function fetchCompactOverview(
  nodeTypes: GraphNodeType[],
  projectId: number | null,
  maxNodes: number | undefined,
  signal: AbortSignal,
  obsolete: GraphObsoleteFilter | null = null,
): Promise<OverviewData | null> {
  if (compactUnsupported) {
    // With obsolete filtering active the selected compact mode is
    // never traded for the paginated walk: surface the failure
    // instead of silently loading a different mode than chosen.
    if (obsolete !== null) {
      throw new Error(
        'The compact projection is unavailable on this server, so this load cannot run in compact mode with obsolete filtering. Turn obsolete filtering off or choose Sequential or Parallel pages.',
      )
    }
    return null
  }
  let response: Awaited<ReturnType<typeof getGraphOverview>>
  try {
    response = await getGraphOverview(
      {
        nodeTypes,
        projectId,
        // limit=1 keeps the discarded probe response tiny on
        // servers that ignore the projection params entirely.
        limit: 1,
        offset: 0,
        crossPageEdges: true,
        projection: 'compact',
        maxNodes,
        obsolete,
      },
      signal,
    )
  } catch (error) {
    if (isAbortError(error) || signal.aborted) throw error
    if (error instanceof ApiError && error.status === 400) compactUnsupported = true
    // Obsolete filtering preserves the chosen load mode (see the
    // latch above): a refused compact request is an error to show,
    // not a cue to walk the paginated API instead.
    if (obsolete !== null) throw error
    return null
  }
  const meta = response.meta as GraphOverviewMeta & Record<string, unknown>
  if (
    meta.projection !== 'compact' ||
    !Array.isArray(response.nodes) ||
    !Array.isArray(response.edges)
  ) {
    compactUnsupported = true
    if (obsolete !== null) {
      throw new Error(
        'This server answered the compact projection request with a paginated response, so this load cannot run in compact mode with obsolete filtering. Turn obsolete filtering off or choose Sequential or Parallel pages.',
      )
    }
    return null
  }
  const nodes: GraphNodeRecord[] = []
  const seen = new Set<string>()
  for (const candidate of response.nodes) {
    if (!isOverviewNode(candidate)) throw new Error('The graph overview contained an invalid node.')
    if (!seen.has(candidate.id)) {
      seen.add(candidate.id)
      nodes.push(candidate)
    }
  }
  const edges: SubgraphEdge[] = []
  const seenEdges = new Set<string>()
  for (const candidate of response.edges) {
    if (!isOverviewEdge(candidate)) {
      throw new Error('The graph overview contained an invalid connection.')
    }
    if (!seenEdges.has(candidate.id)) {
      seenEdges.add(candidate.id)
      edges.push(candidate)
    }
  }
  const sampled = meta.sampled === true
  const loadedMemories = nodes.filter((node) => node.type === 'memory').length
  return {
    nodes,
    edges,
    totalMemories: graphNumber(meta.total_memory_count) ?? loadedMemories,
    loadedMemories,
    pages: 1,
    maxEntityCount: graphNumber(meta.entity_count) ?? 0,
    truncatedCollections: truncatedCollectionsFromMeta(meta),
    memoryBudget: maxNodes ?? null,
    stoppedByBudget: sampled,
    crossPageEdges: true,
    collectionTotals: parseCompactTotals(meta),
    hasMore: sampled,
    sampled,
    pageLimit: maxNodes ?? 10_000,
    projection: 'compact',
    nodesTotal: graphNumber(meta.nodes_total),
    edgesTotal: graphNumber(meta.edges_total),
    obsolete,
  }
}

async function loadGraphOverviewOnce(
  nodeTypes: GraphNodeType[],
  projectId: number | null,
  signal: AbortSignal,
  onProgress: (progress: OverviewProgress) => void,
  options: {
    memoryBudget: number | null
    crossPageEdges: boolean
    onPartial?: (data: OverviewData) => void
    loadMode?: GraphLoadMode
    batchSize?: number
    obsolete?: GraphObsoleteFilter | null
  },
): Promise<OverviewData> {
  // Load mode is its own control, separate from the cross-page
  // flag: compact (the default) is one bounded whole-graph
  // response in which cross-page edges are always included; the
  // paged modes walk the paginated API with the cross-page flag
  // keeping its server meaning. A compact request the server
  // answers paginated falls back to the walk and says so on the
  // result (compactFallback) instead of switching silently.
  const loadMode = options.loadMode ?? 'compact'
  let compactFellBack = false
  if (loadMode === 'compact') {
    const compact = await fetchCompactOverview(
      nodeTypes,
      projectId,
      options.memoryBudget ?? undefined,
      signal,
      options.obsolete ?? null,
    )
    if (compact !== null) {
      onProgress({
        loadedMemories: compact.loadedMemories,
        totalMemories: compact.totalMemories,
        pages: 1,
      })
      options.onPartial?.(compact)
      return compact
    }
    compactFellBack = true
  }
  // Whole-corpus load by default: bounded concurrent paging over
  // the existing paginated API (one page at a time in sequential
  // mode, batchSize pages in flight in parallel mode), appending
  // into the live graph as pages land. A finite budget stops at
  // the budget; an absurd corpus stops at the safety ceiling
  // (sampled, with Load more as the deliberate continuation).
  // The default path at operator scale (3,283) loads everything.
  const ceiling = options.memoryBudget ?? OVERVIEW_CEILING
  const first = await fetchOverviewPage(
    nodeTypes,
    projectId,
    0,
    OVERVIEW_PAGE_SIZE,
    options.crossPageEdges,
    signal,
    options.obsolete ?? null,
  )
  const total = first.totalMemories
  const target = Math.min(total, ceiling)
  const slots: Array<OverviewPage | undefined> = [first]
  const assembled = (): OverviewData => {
    const nodes: GraphNodeRecord[] = []
    const seenNodes = new Set<string>()
    const edges: SubgraphEdge[] = []
    const seenEdges = new Set<string>()
    let loadedMemories = 0
    let maxEntityCount = 0
    const truncated: string[] = []
    let collectionTotals: Record<string, number> | null = null
    for (const page of slots) {
      if (!page) continue
      maxEntityCount = Math.max(maxEntityCount, page.maxEntityCount)
      if (page.collectionTotals) collectionTotals = page.collectionTotals
      if (page.truncatedCollections) truncated.push(...page.truncatedCollections)
      for (const node of page.nodes) {
        if (seenNodes.has(node.id)) continue
        seenNodes.add(node.id)
        nodes.push(node)
        if (node.type === 'memory') loadedMemories += 1
      }
      for (const edge of page.edges) {
        if (seenEdges.has(edge.id)) continue
        seenEdges.add(edge.id)
        edges.push(edge)
      }
    }
    const stoppedByBudget = options.memoryBudget !== null && loadedMemories >= options.memoryBudget
    return {
      nodes,
      edges,
      totalMemories: total,
      loadedMemories,
      pages: slots.filter(Boolean).length,
      maxEntityCount,
      truncatedCollections: truncated.length > 0 ? [...new Set(truncated)] : null,
      memoryBudget: options.memoryBudget,
      stoppedByBudget,
      crossPageEdges: options.crossPageEdges,
      collectionTotals,
      hasMore: loadedMemories < total,
      sampled: loadedMemories < total,
      pageLimit: OVERVIEW_SAMPLE_CAP,
      compactFallback: compactFellBack || undefined,
      projection: null,
      nodesTotal: null,
      edgesTotal: null,
      obsolete: options.obsolete ?? null,
    }
  }
  // Publish paints at a frame cadence: assembly stays synchronous
  // (the repair loop reads it), but the React update is throttled to
  // 100ms with a trailing call so bursts of page arrivals do not
  //each force a full render + sync + worker spawn.
  let lastNotifyAt = 0
  let notifyTimer: ReturnType<typeof setTimeout> | null = null
  let pendingData: OverviewData | null = null
  const notify = (data: OverviewData) => {
    pendingData = data
    const now = performance.now()
    if (now - lastNotifyAt >= 100) {
      lastNotifyAt = now
      options.onPartial?.(data)
      pendingData = null
      return
    }
    if (notifyTimer === null) {
      notifyTimer = setTimeout(
        () => {
          notifyTimer = null
          lastNotifyAt = performance.now()
          if (pendingData) options.onPartial?.(pendingData)
          pendingData = null
        },
        100 - (now - lastNotifyAt),
      )
    }
  }
  if (signal) {
    signal.addEventListener(
      'abort',
      () => {
        if (notifyTimer !== null) clearTimeout(notifyTimer)
        notifyTimer = null
        pendingData = null
      },
      { once: true },
    )
  }
  const publish = () => {
    const data = assembled()
    onProgress({
      loadedMemories: data.loadedMemories,
      totalMemories: total,
      pages: data.pages,
    })
    notify(data)
    return data
  }
  let data = publish()
  if (data.loadedMemories < target) {
    // Bounded paging: a shared offset queue feeds the mode's
    // workers (one sequential, batchSize parallel); assembled
    // growth publishes as pages land. Servers
    // may return short pages - the repair pass below then fetches
    // whatever contiguous range is still missing, so nothing is
    // skipped and a genuinely stuck page still errors.
    const offsets: number[] = []
    for (let offset = OVERVIEW_PAGE_SIZE; offset < target; offset += OVERVIEW_PAGE_SIZE) {
      offsets.push(offset)
    }
    let cursor = 0
    const lanes = loadMode === 'sequential' ? 1 : Math.max(1, options.batchSize ?? 6)
    const workers = Array.from({ length: lanes }, async () => {
      for (;;) {
        const index = cursor
        cursor += 1
        if (index >= offsets.length) return
        const offset = offsets[index] ?? 0
        const page = await fetchOverviewPage(
          nodeTypes,
          projectId,
          offset,
          OVERVIEW_PAGE_SIZE,
          options.crossPageEdges,
          signal,
          options.obsolete ?? null,
        )
        slots.push(page)
        data = publish()
      }
    })
    await Promise.all(workers)
    while (data.loadedMemories < target) {
      const offset = data.loadedMemories
      const beforeIds = new Set(
        slots.flatMap((page) =>
          page ? page.nodes.filter((n) => n.type === 'memory').map((n) => n.id) : [],
        ),
      )
      const page = await fetchOverviewPage(
        nodeTypes,
        projectId,
        offset,
        OVERVIEW_PAGE_SIZE,
        options.crossPageEdges,
        signal,
        options.obsolete ?? null,
      )
      const freshMemories = page.nodes.filter(
        (node) => node.type === 'memory' && !beforeIds.has(node.id),
      ).length
      if (freshMemories === 0) {
        throw new Error('The graph overview pagination did not advance. Retry the overview.')
      }
      slots.push(page)
      data = publish()
    }
  }
  if (total <= ceiling && data.loadedMemories !== total) {
    throw new Error(`The graph overview loaded ${data.loadedMemories} of ${total} memories. Retry.`)
  }
  return data
}

export async function loadMoreOverviewPage(
  current: OverviewData,
  nodeTypes: GraphNodeType[],
  projectId: number | null,
  signal: AbortSignal,
): Promise<OverviewData> {
  if (current.projection === 'compact') {
    // Widen the cap deliberately: refetch the projection bounded
    // larger and merge additively (same ids keep positions).
    const nextMax = Math.min(COMPACT_MAX_NODES_CAP, Math.max(current.nodes.length * 2, 2000))
    if (nextMax <= current.nodes.length) return current
    const bigger = await fetchCompactOverview(
      nodeTypes,
      projectId,
      nextMax,
      signal,
      current.obsolete ?? null,
    )
    if (bigger === null) return current
    const knownNodeIds = new Set(current.nodes.map((node) => node.id))
    const knownEdgeIds = new Set(current.edges.map((edge) => edge.id))
    const nodes = [...current.nodes, ...bigger.nodes.filter((node) => !knownNodeIds.has(node.id))]
    const edges = [...current.edges, ...bigger.edges.filter((edge) => !knownEdgeIds.has(edge.id))]
    return {
      ...bigger,
      nodes,
      edges,
      loadedMemories: nodes.filter((node) => node.type === 'memory').length,
      pages: current.pages + 1,
    }
  }
  const remainingBudget =
    current.memoryBudget === null
      ? current.pageLimit
      : current.memoryBudget - current.loadedMemories
  const limit = Math.min(current.pageLimit, remainingBudget)
  if (limit <= 0) return current
  const page = await fetchOverviewPage(
    nodeTypes,
    projectId,
    current.loadedMemories,
    limit,
    current.crossPageEdges,
    signal,
    current.obsolete ?? null,
  )
  const knownNodeIds = new Set(current.nodes.map((node) => node.id))
  const knownEdgeIds = new Set(current.edges.map((edge) => edge.id))
  const freshNodes = page.nodes.filter((node) => !knownNodeIds.has(node.id))
  if (page.nodes.some((node) => node.type === 'memory') && freshNodes.length === 0) {
    throw new Error('The graph overview pagination did not advance. Retry the overview.')
  }
  const freshEdges = page.edges.filter((edge) => !knownEdgeIds.has(edge.id))
  const loadedMemories =
    current.loadedMemories + page.nodes.filter((node) => node.type === 'memory').length
  const merged: OverviewPage = {
    nodes: [...current.nodes, ...freshNodes],
    edges: [...current.edges, ...freshEdges],
    totalMemories: page.totalMemories,
    maxEntityCount: Math.max(current.maxEntityCount, page.maxEntityCount),
    truncatedCollections:
      page.truncatedCollections === null
        ? current.truncatedCollections
        : [...new Set([...(current.truncatedCollections ?? []), ...page.truncatedCollections])],
    collectionTotals: page.collectionTotals ?? current.collectionTotals,
    hasMore: page.hasMore,
  }
  return overviewDataFromPage(merged, loadedMemories, current.pages + 1, {
    memoryBudget: current.memoryBudget,
    crossPageEdges: current.crossPageEdges,
    pageLimit: current.pageLimit,
    obsolete: current.obsolete ?? null,
  })
}
