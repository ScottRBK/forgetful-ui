import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type {
  ActivityStreamFrame,
  GraphNodeRecord,
  GraphNodeType,
  GraphOverviewMeta,
  MemoryRecord,
  NodeDetail,
  SubgraphEdge,
  SubgraphResponse,
} from '../../api/types'
import type { ActivityStreamStatus } from '../../hooks/useActivityStream'
import { asNumber, asString, asStringList, nodeNumber } from '../../lib/format'
import { type EdgeGroupId, normalizeHiddenEdgeGroups } from '../../lib/graphEdges'
import {
  CORE_GRAPH_NODE_TYPES,
  GRAPH_NODE_TYPES,
  normalizeHiddenGraphNodeTypes,
} from '../../lib/graphStyle'
import type { GraphFocus, GraphNodeBudget, GraphRoute, MemoryQuery } from '../../router'
import { GRAPH_BUDGET_MAX } from '../../router'

export function memoryQueryContext(route: MemoryQuery): MemoryQuery {
  return {
    sortBy: route.sortBy,
    sortOrder: route.sortOrder,
    importanceMin: route.importanceMin,
    importanceMax: route.importanceMax,
    q: route.q,
    mode: route.mode,
    updatedFrom: route.updatedFrom,
    updatedTo: route.updatedTo,
  }
}

export { graphRouteHref } from '../../router'

/** Reveal a freshly created record in place (pan + select) per type. */
export type RecordCreatedHandler = (type: GraphNodeType, id: number, label?: string) => void

export const MAX_NODES = 100
/**
 * What the focused request sends when the operator explicitly chooses the
 * unlimited budget. It is a request, not a promise: the server clamps
 * `max_nodes` to its own graph limit, so the completeness line reports a
 * still-truncated unlimited view as capped rather than whole-account.
 */
export const UNLIMITED_MAX_NODES = 100_000

export function maxNodesForBudget(budget: GraphNodeBudget | null, fallback: number): number {
  if (budget === 'all') return UNLIMITED_MAX_NODES
  return budget ?? fallback
}

export function budgetStepLabel(budget: GraphNodeBudget): string {
  return budget === 'all' ? 'Unlimited' : budget.toLocaleString('en-US')
}

export function formatGraphCount(value: number): string {
  return value.toLocaleString('en-US')
}

/**
 * The next budget above `budget`, or null once already unlimited. This is
 * the raise action on the completeness line: load more of the same view
 * instead of narrowing the question until it fits.
 */
export const BUDGET_RAISE_LADDER = [250, 500, 1000, 2000, 5000, GRAPH_BUDGET_MAX] as const

export function nextGraphBudget(budget: GraphNodeBudget): GraphNodeBudget | null {
  if (budget === 'all') return null
  for (const step of BUDGET_RAISE_LADDER) {
    if (budget < step) return step
  }
  return 'all'
}

export const OVERVIEW_PAGE_SIZE = 100
// Fallback only, for servers that send no truncation signal in meta: the
// notice fires when a page reports at least this many entities. The copy
// never names this number, so a server-side limit change cannot make the
// interface lie about the ceiling it was actually given.
export const ENTITY_CAP = 10_000

/**
 * Which collections this overview page's meta says were cut, or null when
 * the response carries no truncation signal at all. `collection_limits`
 * is authoritative when present (including an explicit not-truncated); a
 * bare top-level `truncated` is next and names no collection, so it keeps
 * the historical entity reading; an absent signal returns null so the
 * caller can fall back to the count threshold.
 */
export function truncatedCollectionsFromMeta(meta: GraphOverviewMeta): string[] | null {
  const limits = meta.collection_limits
  if (limits && typeof limits === 'object') {
    if (limits.truncated === true) {
      const types = limits.truncated_types
      const valid = Array.isArray(types)
        ? types.filter((t): t is string => typeof t === 'string' && t !== '')
        : []
      return valid.length > 0 ? valid : ['entity']
    }
    if (limits.truncated === false) return []
  }
  if (typeof meta.truncated === 'boolean') return meta.truncated ? ['entity'] : []
  return null
}

export const COLLECTION_LABELS: Record<string, [string, string, string]> = {
  document: ['Document', 'Documents', 'documents'],
  entity: ['Entity', 'Entities', 'entities'],
  plan: ['Plan', 'Plans', 'plans'],
  task: ['Task', 'Tasks', 'tasks'],
  memory: ['Memory', 'Memories', 'memories'],
  project: ['Project', 'Projects', 'projects'],
  code_artifact: ['Code artifact', 'Code artifacts', 'code artifacts'],
  file: ['File', 'Files', 'files'],
  skill: ['Skill', 'Skills', 'skills'],
}

export function joinLabels(parts: string[]): string {
  if (parts.length <= 1) return parts[0] ?? ''
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
}

export function capNoticeText(collections: readonly string[]): string {
  if (collections.length === 1 && collections[0] === 'entity') {
    return 'Entity results are capped by the API; some entities may be missing.'
  }
  const labels: [string, string, string][] = collections.map(
    (type) =>
      COLLECTION_LABELS[type] ??
      ([type[0]?.toUpperCase() + type.slice(1), type, type] as [string, string, string]),
  )
  const subject = joinLabels(
    labels.map(([singular, plural, pluralLower], index) =>
      collections.length === 1 ? singular : index === 0 ? plural : pluralLower,
    ),
  )
  const objects = joinLabels(labels.map(([, , pluralLower]) => pluralLower))
  return `${subject} results are capped by the API; some ${objects} may be missing.`
}
export const DETAIL_SKELETON = ['one', 'two', 'three', 'four', 'five'] as const
export const OPTIONAL_GRAPH_TYPES = GRAPH_NODE_TYPES.filter(
  (type) => !CORE_GRAPH_NODE_TYPES.includes(type),
)

export type GraphState =
  | { status: 'loading' }
  | { status: 'ready'; data: SubgraphResponse }
  | { status: 'missing' }
  | { status: 'error'; message: string }

export type NodeDetailState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; detail: NodeDetail }
  | { status: 'missing' }
  | { status: 'error'; message: string }

export const detailFields: Record<GraphNodeType, string[]> = {
  memory: ['importance', 'content', 'context', 'tags', 'keywords', 'source_repo'],
  entity: ['entity_type', 'custom_type', 'notes', 'tags', 'aka'],
  project: ['description', 'notes', 'status', 'project_type', 'repo_name', 'memory_count'],
  document: ['document_type', 'description', 'content', 'tags', 'source_files'],
  code_artifact: ['language', 'description', 'code', 'tags'],
  file: ['filename', 'mime_type', 'size_bytes', 'tags', 'description'],
  skill: ['description', 'content', 'tags'],
  plan: ['goal', 'context', 'status', 'project_id', 'external_ref', 'task_count'],
  task: ['state', 'priority', 'description', 'assigned_agent', 'plan_id', 'version'],
}

export const longFields = new Set(['content', 'code', 'description', 'notes', 'context', 'goal'])

export function fieldLabel(key: string): string {
  return key.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

export function sentenceCase(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1)
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'The request failed.'
}

export function graphNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export interface OverviewData {
  nodes: GraphNodeRecord[]
  edges: SubgraphEdge[]
  totalMemories: number
  loadedMemories: number
  pages: number
  maxEntityCount: number
  truncatedCollections: string[] | null
  /** The finite memory budget that stopped paging early, or null for load-all. */
  memoryBudget: number | null
  stoppedByBudget: boolean
  crossPageEdges: boolean
  /** Per-type totals from `collection_limits.totals`, when reported. */
  collectionTotals: Record<string, number> | null
  /** The server reported more memories beyond this page. */
  hasMore: boolean
  /** Loaded fewer memories than the server total (bounded first load). */
  sampled: boolean
  /** Page size used for the bounded first load and each load-more step. */
  pageLimit: number
}

export interface OverviewProgress {
  loadedMemories: number
  totalMemories: number | null
  pages: number
}

export type OverviewState =
  | ({ status: 'loading'; data: OverviewData | null } & OverviewProgress)
  | { status: 'ready'; data: OverviewData }
  | ({
      status: 'error'
      message: string
    } & OverviewProgress)

export function projectIdFromData(node: GraphNodeRecord): number | null {
  return graphNumber(node.data.project_id)
}

export function scopeOverviewData(
  data: OverviewData,
  projectId: number | null,
): { nodes: GraphNodeRecord[]; edges: SubgraphEdge[] } {
  if (projectId === null) {
    const ids = new Set(data.nodes.map((node) => node.id))
    return {
      nodes: data.nodes,
      edges: data.edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target)),
    }
  }

  const projectNodeId = `project_${projectId}`
  const planIds = new Set(
    data.nodes
      .filter((node) => node.type === 'plan' && projectIdFromData(node) === projectId)
      .map((node) => node.id),
  )
  const projectLinkedIds = new Set<string>()
  for (const edge of data.edges) {
    if (edge.target === projectNodeId) projectLinkedIds.add(edge.source)
    else if (edge.source === projectNodeId) projectLinkedIds.add(edge.target)
  }
  const keep = new Set<string>()

  for (const node of data.nodes) {
    let include = false
    if (node.type === 'memory') include = true
    else if (node.type === 'project') include = node.id === projectNodeId
    else if (node.type === 'entity') include = projectLinkedIds.has(node.id)
    else if (node.type === 'document' || node.type === 'code_artifact') {
      include = projectLinkedIds.has(node.id)
    } else if (node.type === 'task') {
      const planId = graphNumber(node.data.plan_id)
      include = planId !== null && planIds.has(`plan_${planId}`)
    } else {
      include = projectIdFromData(node) === projectId
    }
    if (include) keep.add(node.id)
  }

  return {
    nodes: data.nodes.filter((node) => keep.has(node.id)),
    edges: data.edges.filter((edge) => keep.has(edge.source) && keep.has(edge.target)),
  }
}

/**
 * The open panel's filters narrow the overview graph for that
 * panel's own type only (other types stay as context). Only
 * attributes the server puts on graph nodes can apply: memory
 * importance, project status, document type, code language,
 * file mime type, skill importance and entity type. Memory
 * dates (no updated_at on graph nodes) and project repo (no
 * repo_name on graph nodes) cannot apply and are not faked.
 * The substring search matches the node label (its title).
 */
export function panelFilteredNodes(route: GraphRoute, nodes: GraphNodeRecord[]): GraphNodeRecord[] {
  const needle = route.q?.toLowerCase() ?? null
  const byLabel = (node: GraphNodeRecord): boolean =>
    needle === null || node.label.toLowerCase().includes(needle)
  const eq = (node: GraphNodeRecord, field: string, value: string | null): boolean =>
    value === null || (asString(node.data[field])?.toLowerCase() ?? null) === value.toLowerCase()
  switch (route.browser) {
    case 'memories':
      return nodes.filter(
        (node) =>
          node.type !== 'memory' ||
          (byLabel(node) &&
            (route.importanceMin === null ||
              (asNumber(node.data.importance) ?? -1) >= route.importanceMin) &&
            (route.importanceMax === null ||
              (asNumber(node.data.importance) ?? 99) <= route.importanceMax)),
      )
    case 'projects':
      return nodes.filter(
        (node) =>
          node.type !== 'project' || (byLabel(node) && eq(node, 'status', route.projectStatus)),
      )
    case 'documents':
      return nodes.filter(
        (node) =>
          node.type !== 'document' ||
          (byLabel(node) && eq(node, 'document_type', route.documentType)),
      )
    case 'code':
      return nodes.filter(
        (node) =>
          node.type !== 'code_artifact' || (byLabel(node) && eq(node, 'language', route.language)),
      )
    case 'files':
      return nodes.filter(
        (node) => node.type !== 'file' || (byLabel(node) && eq(node, 'mime_type', route.mimeType)),
      )
    case 'skills':
      return nodes.filter(
        (node) =>
          node.type !== 'skill' ||
          (byLabel(node) &&
            (route.importanceMin === null ||
              (asNumber(node.data.importance) ?? -1) >= route.importanceMin)),
      )
    case 'entities':
      return nodes.filter(
        (node) =>
          node.type !== 'entity' || (byLabel(node) && eq(node, 'entity_type', route.entityType)),
      )
    case 'plans':
      return nodes.filter((node) => node.type !== 'plan' || eq(node, 'status', route.planStatus))
    default:
      return nodes
  }
}

export function numericList(value: unknown): number[] {
  return Array.isArray(value)
    ? value.filter((item): item is number => typeof item === 'number' && Number.isFinite(item))
    : []
}

/**
 * The record the link panel needs for a graph memory node. The graph already
 * knows the node's type and id, and the node detail carries the stored links,
 * so linking from here needs no trip through the memory page.
 */
export function detailHeading(detail: NodeDetail, fallback: string): string {
  return asString(detail.title) ?? asString(detail.name) ?? asString(detail.filename) ?? fallback
}

export function memoryRecordFromDetail(
  detail: NodeDetail,
  node: GraphNodeRecord,
): MemoryRecord | null {
  const numericId = nodeNumber(node.id)
  if (numericId === null) return null
  return {
    id: numericId,
    title: detailHeading(detail, node.label),
    content: asString(detail.content) ?? '',
    context: asString(detail.context),
    keywords: asStringList(detail.keywords),
    tags: asStringList(detail.tags),
    importance: asNumber(detail.importance) ?? 0,
    created_at: asString(detail.created_at) ?? '',
    updated_at: asString(detail.updated_at) ?? '',
    project_ids: numericList(detail.project_ids),
    linked_memory_ids: numericList(detail.linked_memory_ids),
    code_artifact_ids: numericList(detail.code_artifact_ids),
    document_ids: numericList(detail.document_ids),
    file_ids: numericList(detail.file_ids),
    skill_ids: numericList(detail.skill_ids),
    source_repo: asString(detail.source_repo),
    source_files: asStringList(detail.source_files),
    source_url: asString(detail.source_url),
    confidence: asNumber(detail.confidence),
    encoding_agent: asString(detail.encoding_agent),
    encoding_version: asString(detail.encoding_version),
    agent_id: asString(detail.agent_id),
    agent_version: asString(detail.agent_version),
    agent_model: asString(detail.agent_model),
    // Archive state must survive the mapping: the inspector's
    // archive panel switches between Mark obsolete and Restore on
    // exactly these fields.
    is_obsolete: detail.is_obsolete === true ? true : undefined,
    obsolete_reason: asString(detail.obsolete_reason),
    superseded_by: asNumber(detail.superseded_by),
    obsoleted_at: asString(detail.obsoleted_at),
    access_count: asNumber(detail.access_count) ?? undefined,
    last_accessed_at: asString(detail.last_accessed_at),
  }
}

export const GRAPH_LAYOUT_STORAGE_KEY = 'forgetful-ui.graph-layout'
const GRAPH_LAYOUT_STORAGE_VERSION = 2
const LEGACY_GRAPH_LAYOUT_KEYS = [
  'forgetful-ui.graph-layout-v4',
  'forgetful-ui.graph-layout-v3',
  'forgetful-ui.graph-layout-v2',
  'forgetful-ui.graph-layout-v1',
  'forgetful-ui.dock-collapsed',
] as const
/**
 * Column floors scale with the viewport instead of pinning every
 * size to 280px: 35% of the window, clamped to [200, 280]. The 20%
 * viewport figure is the DEFAULT width; dragging may exceed it up
 * to the cap: 40% of the viewport width (see maxColumnWidth).
 * Below the sheet breakpoint the floor keeps a sheet usable
 * without eating the canvas.
 */
export function columnWidthFloor(viewportWidth?: number): number {
  const width = viewportWidth ?? (typeof window !== 'undefined' ? window.innerWidth : 0)
  return Math.min(280, Math.max(200, Math.floor(width * 0.35)))
}

/** The cap dragging may reach: 40% of the viewport width. */
export function maxColumnWidth(viewportWidth?: number): number {
  const width = viewportWidth ?? (typeof window !== 'undefined' ? window.innerWidth : 0)
  return Math.max(columnWidthFloor(width), Math.floor(width * 0.4))
}

/** The default column width reset returns to: 20% of the viewport. */
export function defaultColumnWidth(viewportWidth?: number): number {
  const width = viewportWidth ?? (typeof window !== 'undefined' ? window.innerWidth : 0)
  return Math.min(maxColumnWidth(width), Math.max(columnWidthFloor(width), Math.floor(width * 0.2)))
}

/** Below this width the side columns stop pushing and become sheets. */
export const SHEET_BREAKPOINT = 1280

export function useMobileLayout(): boolean {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 639px)').matches
      : false,
  )
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const media = window.matchMedia('(max-width: 639px)')
    const onChange = () => setIsMobile(media.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])
  return isMobile
}

export function useSheetLayout(): boolean {
  const [isSheet, setIsSheet] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < SHEET_BREAKPOINT : false,
  )
  useEffect(() => {
    const onResize = () => setIsSheet(window.innerWidth < SHEET_BREAKPOINT)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return isSheet
}

export function graphLayoutDefaults(): GraphLayoutState {
  const width = defaultColumnWidth()
  const isMobile =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(max-width: 639px)').matches
  return {
    // On phones the board is the primary surface; columns start closed.
    leftOpen: !isMobile,
    leftWidth: width,
    rightWidth: width,
    streamOpen: false,
    // On phones the board is primary: the status region starts
    // closed so its toggle stays reachable on the canvas.
    inViewOpen: !isMobile,
  }
}

export function serializeGraphLayout(layout: GraphLayoutState): string {
  return JSON.stringify({ version: GRAPH_LAYOUT_STORAGE_VERSION, ...layout })
}

export interface GraphLayoutState {
  leftOpen: boolean
  leftWidth: number
  rightWidth: number
  streamOpen: boolean
  inViewOpen: boolean
}

export function readGraphLayout(): GraphLayoutState {
  const fallback: GraphLayoutState = graphLayoutDefaults()
  try {
    const rawNew = window.localStorage.getItem(GRAPH_LAYOUT_STORAGE_KEY)
    let parsed: (Partial<GraphLayoutState> & { version?: unknown }) | null = null
    let fromLegacyV4 = false
    if (rawNew !== null) {
      parsed = JSON.parse(rawNew) as Partial<GraphLayoutState> & { version?: unknown }
      // v1 layouts migrate forward: their per-surface percentages
      // are dropped (the right region is fixed halves now).
      if (parsed.version !== 1 && parsed.version !== GRAPH_LAYOUT_STORAGE_VERSION) {
        return fallback
      }
    } else {
      // One forward migration path: v4 (the previous key) only.
      // v1-v3 and the dock-collapsed flag are deleted unread.
      const rawV4 = window.localStorage.getItem('forgetful-ui.graph-layout-v4')
      if (rawV4 !== null) {
        parsed = JSON.parse(rawV4) as Partial<GraphLayoutState>
        fromLegacyV4 = true
      }
    }
    for (const key of LEGACY_GRAPH_LAYOUT_KEYS) {
      window.localStorage.removeItem(key)
    }
    if (parsed === null) {
      return fallback
    }
    const layout: GraphLayoutState = {
      leftOpen: typeof parsed.leftOpen === 'boolean' ? parsed.leftOpen : fallback.leftOpen,
      leftWidth:
        typeof parsed.leftWidth === 'number'
          ? Math.min(Math.max(parsed.leftWidth, columnWidthFloor()), maxColumnWidth())
          : fallback.leftWidth,
      rightWidth:
        typeof parsed.rightWidth === 'number'
          ? Math.min(Math.max(parsed.rightWidth, columnWidthFloor()), maxColumnWidth())
          : fallback.rightWidth,
      streamOpen: parsed.streamOpen === true,
      inViewOpen: parsed.inViewOpen !== false,
    }
    if (fromLegacyV4) {
      try {
        window.localStorage.setItem(GRAPH_LAYOUT_STORAGE_KEY, serializeGraphLayout(layout))
      } catch {
        // Migration write failure keeps the migrated layout for this load.
      }
    }
    return layout
  } catch {
    return fallback
  }
}

export function useInspectorFocusReturn(effectiveId: string | null): () => void {
  const triggerRef = useRef<HTMLElement | null>(null)
  const wasOpenRef = useRef(false)
  const captureTrigger = useCallback(() => {
    const active = document.activeElement
    if (active instanceof HTMLElement && active !== document.body) {
      triggerRef.current = active
    }
  }, [])
  useEffect(() => {
    const isOpen = effectiveId !== null
    if (wasOpenRef.current && !isOpen) {
      const trigger = triggerRef.current
      if (trigger?.isConnected) trigger.focus()
    }
    wasOpenRef.current = isOpen
  }, [effectiveId])
  return captureTrigger
}

export interface ActivityStreamValue {
  events: ActivityStreamFrame[]
  lastEvent: ActivityStreamFrame | null
  status: ActivityStreamStatus
  paused: boolean
  togglePaused: () => void
  retry: () => void
  subscribeNonce: number
  gapNonce: number
  version: number
}

export const ActivityStreamContext = createContext<ActivityStreamValue | null>(null)

export function useActivityStreamValue(): ActivityStreamValue {
  const value = useContext(ActivityStreamContext)
  if (value === null) throw new Error('ActivityStreamProvider is missing')
  return value
}

/**
 * The one activity socket for the shell: the timeline overlay and the
 * graph's own refresh-on-activity (below) consume this single stream,
 * so pausing in one place pauses everywhere and there is exactly one
 * socket per page. Capability gating stays as the timeline's own.
 */

export interface GraphActivityScope {
  includedTypes: ReadonlySet<GraphNodeType> | null
  scopedProjectId: number | null
  budgetCap: number | null
  requireConnection: boolean
}

/**
 * Persisted graph filter preferences: hidden node types and hidden
 * connection groups are user preferences, restored on load when
 * the address does not specify them, and applied identically in
 * overview and focused neighbourhoods.
 */
export interface GraphFilterPrefs {
  hiddenNodeTypes: GraphNodeType[]
  hiddenEdgeGroups: EdgeGroupId[]
}

const GRAPH_PREFS_STORAGE_KEY = 'forgetful-ui.graph-prefs'

export function readGraphPrefs(): GraphFilterPrefs {
  try {
    const raw = window.localStorage.getItem(GRAPH_PREFS_STORAGE_KEY)
    if (raw === null) return { hiddenNodeTypes: [], hiddenEdgeGroups: [] }
    const parsed = JSON.parse(raw) as { hiddenNodeTypes?: unknown; hiddenEdgeGroups?: unknown }
    return {
      hiddenNodeTypes: normalizeHiddenGraphNodeTypes(
        Array.isArray(parsed.hiddenNodeTypes)
          ? parsed.hiddenNodeTypes.filter((value): value is string => typeof value === 'string')
          : [],
      ),
      hiddenEdgeGroups: normalizeHiddenEdgeGroups(
        Array.isArray(parsed.hiddenEdgeGroups)
          ? parsed.hiddenEdgeGroups.filter((value): value is string => typeof value === 'string')
          : [],
      ),
    }
  } catch {
    return { hiddenNodeTypes: [], hiddenEdgeGroups: [] }
  }
}

export function saveGraphPrefs(prefs: Partial<GraphFilterPrefs>): void {
  try {
    const current = readGraphPrefs()
    window.localStorage.setItem(GRAPH_PREFS_STORAGE_KEY, JSON.stringify({ ...current, ...prefs }))
  } catch {
    // A blocked store keeps the preferences for this load only.
  }
}
