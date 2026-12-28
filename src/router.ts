import { useSyncExternalStore } from 'react'
import { type EntityTypeName, type GraphNodeType, parseEntityTypeName } from './api/types'
import { type EdgeGroupId, normalizeHiddenEdgeGroups } from './lib/graphEdges'
import {
  CORE_GRAPH_NODE_TYPES,
  normalizeGraphNodeTypes,
  normalizeHiddenGraphNodeTypes,
  parseGraphNodeId,
} from './lib/graphStyle'

export type MemorySortBy = 'updated_at' | 'importance' | 'title' | 'project_name'
export type MemorySortOrder = 'asc' | 'desc'
export type MemorySearchMode = 'substring' | 'semantic'

const DEFAULT_MEMORY_SORT_BY: MemorySortBy = 'updated_at'
const DEFAULT_MEMORY_SORT_ORDER: MemorySortOrder = 'desc'

export type GraphObsoleteFilter = 'all' | 'only'

export interface MemoryQuery {
  sortBy: MemorySortBy
  sortOrder: MemorySortOrder
  importanceMin: number | null
  importanceMax: number | null
  q: string | null
  mode: MemorySearchMode
  updatedFrom: string | null
  updatedTo: string | null
  /** Memory list obsolete filter; null is the default (not obsolete). Applies to the memory browser list only, never the graph. */
  obsolete: GraphObsoleteFilter | null
}

export interface MemoryRoute extends MemoryQuery {
  kind: 'memories'
  memoryId: number | null
  page: number
  projectId: number | null
}

export interface GraphFocus {
  type: GraphNodeType
  id: number
}

/**
 * The graph node budget offered in the URL. A finite value caps the focused
 * neighbourhood request (`max_nodes`) and bounds how many paged overview
 * memories are loaded. `'all'` is the explicit unlimited choice. `null` on
 * the route means the parameter was absent, so each view keeps the
 * behaviour it had before the budget control existed: an unlimited
 * focused neighbourhood and every overview memory page.
 *
 * Any whole number in [MIN, MAX] is accepted — the budget is a value the
 * operator types for their corpus, not one of four presets. A parameter
 * outside that range is carried on the route as `invalidBudgetParam` so
 * the control can say what is allowed instead of silently snapping the
 * typed value to a preset or to the default.
 */
export type GraphNodeBudget = number | 'all'

export const GRAPH_BUDGET_MIN = 1
export const GRAPH_BUDGET_MAX = 10_000

function graphNodeBudgetFromParam(value: string | null): GraphNodeBudget | null {
  if (value === 'all') return 'all'
  if (value === null || !/^\d+$/.test(value)) return null
  const parsed = Number(value)
  return parsed >= GRAPH_BUDGET_MIN && parsed <= GRAPH_BUDGET_MAX ? parsed : null
}

function invalidGraphBudgetParam(value: string | null): string | null {
  if (value === null || value === 'all') return null
  return graphNodeBudgetFromParam(value) === null ? value : null
}

export type GraphLoadMode = 'compact' | 'sequential' | 'parallel'

export interface GraphRoute extends MemoryQuery {
  kind: 'graph'
  /** Focused anchors as a set (empty = overview). One `node=` parameter per anchor. */
  focuses: GraphFocus[]
  depth: number
  page: number
  projectId: number | null
  nodeTypes: GraphNodeType[]
  hiddenNodeTypes: GraphNodeType[]
  hiddenEdgeGroups: EdgeGroupId[]
  budget: GraphNodeBudget | null
  /** Raw budget parameter when it was present but out of range; null otherwise. */
  invalidBudgetParam: string | null
  crossPageEdges: boolean
  /**
   * Surface model: `browser` opens that collection's browser in the
   * left surface; `browserId` opens that record's detail in front of
   * it (the browser stays open behind the detail when both are
   * present). Opening a detail adds `browserId`, closing it removes
   * the parameter, and every surface change pushes a history entry,
   * so Back steps detail to browser to overview and Forward retraces.
   * `browserIdRaw` keeps the parameter exactly as addressed so a
   * typed id aimed at the wrong collection can be named in the
   * mismatch message instead of being silently dropped.
   */
  browser: string | null
  browserId: number | null
  browserIdRaw: string | null
  /** Plan anchor for a task addressed inside its plan (`planAnchor` in the address). */
  planAnchorId: number | null
  /**
   * Surface grammar (the whole contract, also in
   * docs/graph-url-parameters.md): `browser` = left browser open at
   * that collection; `browserId` = detail open in front of it;
   * `board` = task board open on the canvas for that plan;
   * `inview` = in-view panel ('1' open, '0' closed, absent = the
   * persisted default, open); `stream` = activity stream panel
   * ('1' open, '0' closed, absent = the persisted default, closed);
   * `node`+`depth` = focussed neighbourhood; `live` = live updates
   * ('1' on, '0' off, absent = on); `load`+`batch` = overview
   * transport. Every surface change
   * pushes a history entry, so Back/Forward restore surfaces too.
   */
  boardPlanId: number | null
  /** Task-board display: `eclipse` covers the canvas (default), `stacked` sits under it. */
  boardMode: 'eclipse' | 'stacked'
  inViewParam: boolean | null
  streamParam: boolean | null
  liveParam: boolean | null
  /**
   * Overview transport: how the whole-corpus load is fetched.
   * `compact` (default) is one bounded projection request;
   * `sequential` pages one at a time; `parallel` pages with
   * `batchSize` requests in flight. Cross-page edges keep their
   * server meaning in the paged modes and are implied (always
   * included) by the compact projection.
   */
  loadMode: GraphLoadMode
  batchSize: number
  /** Graph-side obsolete filter (separate from the memory browser's list-local `obsolete` flag); null is the default not-obsolete view. */
  graphObsolete: GraphObsoleteFilter | null
  /** Graph search query (`sq`), separate from every browser's own `q`. */
  searchQ: string | null
  /** Hosted-panel filter state for the non-memory collections. */
  projectStatus: string | null
  projectRepo: string | null
  documentType: string | null
  language: string | null
  mimeType: string | null
  entityType: EntityTypeName | null
  planStatus: string | null
  planView: PlansView
  /** Activity stream panel: opened by the timeline address translation. */
  streamOpen: boolean
  streamEntity: string | null
  streamAction: string | null
  streamPage: number
}

const GRAPH_BROWSER_COLLECTIONS = [
  'search',
  'memories',
  'projects',
  'documents',
  'code',
  'files',
  'skills',
  'entities',
  'plans',
  'sessions',
] as const

function graphBrowserFromParam(value: string | null): string | null {
  return value !== null && (GRAPH_BROWSER_COLLECTIONS as readonly string[]).includes(value)
    ? value
    : null
}

export interface ProjectsRoute {
  page: number
  kind: 'projects'
  projectId: number | null
  status: string | null
  repoName: string | null
  q: string | null
}

export type PlansView = 'board' | 'deps'

export interface PlansRoute {
  page: number
  kind: 'plans'
  planId: number | null
  taskId: number | null
  projectId: number | null
  status: string | null
  view: PlansView
}

export interface DocumentsRoute {
  page: number
  kind: 'documents'
  documentId: number | null
  projectId: number | null
  documentType: string | null
  q: string | null
}

export interface CodeRoute {
  page: number
  kind: 'code'
  artifactId: number | null
  projectId: number | null
  language: string | null
  q: string | null
}

export interface FilesRoute {
  page: number
  kind: 'files'
  fileId: number | null
  projectId: number | null
  mimeType: string | null
  q: string | null
}

export interface SkillsRoute {
  page: number
  kind: 'skills'
  skillId: number | null
  projectId: number | null
  importanceMin: number | null
  q: string | null
}

export interface EntitiesRoute {
  kind: 'entities'
  entityId: number | null
  page: number
  entityType: EntityTypeName | null
  q: string | null
}

export interface SessionsRoute {
  kind: 'sessions'
  sessionId: number | null
  page: number
}

export interface UnknownRoute {
  kind: 'unknown'
}

/**
 * The graph is the only destination. The per-type interfaces above are
 * hosted-panel view models (the screens the left column mounts), never
 * addresses: parseRoute resolves every legacy path to graph state.
 */
export type AppRoute = GraphRoute | UnknownRoute

function positiveInt(value: string | null, fallback: number): number {
  if (value === null) return fallback
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}

export const GRAPH_BATCH_SIZE_DEFAULT = 6
export const GRAPH_BATCH_SIZE_MIN = 1
export const GRAPH_BATCH_SIZE_MAX = 50

function graphBatchSizeFromParam(value: string | null): number {
  const parsed = value === null ? NaN : Number(value)
  if (!Number.isInteger(parsed)) return GRAPH_BATCH_SIZE_DEFAULT
  return Math.min(GRAPH_BATCH_SIZE_MAX, Math.max(GRAPH_BATCH_SIZE_MIN, parsed))
}

function optionalPositiveInt(value: string | null): number | null {
  if (value === null) return null
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null
}

/**
 * Numeric id for a browserId parameter, typed (`plan_55`) or bare
 * (`55`): direct selections write the typed form for the
 * plan/task pair ( whose numeric ids collide across collections),
 * and consumers of the numeric id keep working either way.
 */
function browserIdNumber(value: string | null): number | null {
  if (value === null) return null
  const parsed = optionalPositiveInt(value)
  if (parsed !== null) return parsed
  const typed = /^([a-z_]+)_(\d+)$/.exec(value)
  return typed ? optionalPositiveInt(typed[2] ?? null) : null
}

function paramsOf(query: string): URLSearchParams {
  return new URLSearchParams(query)
}

function textParam(params: URLSearchParams, key: string): string | null {
  const value = params.get(key)?.trim()
  return value ? value : null
}

function memorySortFromUrl(value: string | null): MemorySortBy {
  if (value === 'importance') return 'importance'
  if (value === 'title') return 'title'
  if (value === 'project') return 'project_name'
  return DEFAULT_MEMORY_SORT_BY
}

function memorySortToUrl(sortBy: MemorySortBy): string | null {
  if (sortBy === DEFAULT_MEMORY_SORT_BY) return null
  if (sortBy === 'project_name') return 'project'
  return sortBy
}

function optionalImportance(value: string | null): number | null {
  const parsed = optionalPositiveInt(value)
  return parsed !== null && parsed >= 1 && parsed <= 10 ? parsed : null
}

function optionalIsoDateTime(value: string | null): string | null {
  if (value === null || value === '') return null
  const trimmed = value.trim()
  if (trimmed === '') return null
  if (!/(?:[zZ]|[+-]\d{2}:\d{2})$/.test(trimmed)) return null
  const parsed = new Date(trimmed)
  if (Number.isNaN(parsed.getTime())) return null
  return trimmed
}

function applyMemoryQuery(params: URLSearchParams, route: MemoryQuery): void {
  route.sortBy = memorySortFromUrl(params.get('sort'))
  route.sortOrder = params.get('order') === 'asc' ? 'asc' : DEFAULT_MEMORY_SORT_ORDER
  route.importanceMin = optionalImportance(params.get('importance'))
  route.importanceMax = optionalImportance(params.get('max'))
  if (
    route.importanceMin !== null &&
    route.importanceMax !== null &&
    route.importanceMin > route.importanceMax
  ) {
    route.importanceMax = null
  }
  const q = params.get('q')
  route.q = q === null || q === '' ? null : q
  route.obsolete =
    params.get('obsolete') === 'all' ? 'all' : params.get('obsolete') === 'only' ? 'only' : null
  route.updatedFrom = optionalIsoDateTime(params.get('from'))
  route.updatedTo = optionalIsoDateTime(params.get('to'))
  if (
    route.updatedFrom !== null &&
    route.updatedTo !== null &&
    new Date(route.updatedFrom).getTime() > new Date(route.updatedTo).getTime()
  ) {
    route.updatedTo = null
  }
  // Semantic search needs a query, and the search request applies no
  // substring-only filter: project, importance, and date bounds each leave
  // semantic mode rather than being displayed and silently ignored (for
  // example when arriving from the graph with a project filter).
  const hasSubstringOnlyFilter =
    optionalPositiveInt(params.get('project')) !== null ||
    route.importanceMin !== null ||
    route.importanceMax !== null ||
    route.updatedFrom !== null ||
    route.updatedTo !== null ||
    route.obsolete !== null
  route.mode =
    params.get('mode') === 'semantic' && route.q !== null && !hasSubstringOnlyFilter
      ? 'semantic'
      : 'substring'
}

function memoryListQueryValues(
  params: Partial<MemoryQuery> & { page?: number; projectId?: number | null },
): Record<string, string | number | null> {
  const sortBy = params.sortBy ?? DEFAULT_MEMORY_SORT_BY
  const sortOrder = params.sortOrder ?? DEFAULT_MEMORY_SORT_ORDER
  const page = params.page ?? 1
  return {
    page: page > 1 ? page : null,
    sort: memorySortToUrl(sortBy),
    order: sortOrder === 'asc' ? 'asc' : null,
    project: params.projectId ?? null,
    importance: params.importanceMin ?? null,
    max: params.importanceMax ?? null,
    q: params.q ?? null,
    mode: params.mode === 'semantic' ? 'semantic' : null,
    from: params.updatedFrom ?? null,
    to: params.updatedTo ?? null,
    obsolete: params.obsolete ?? null,
  }
}

// `node=<type>_<id>` is the canonical form, matching the server's node_id. Links
// written before the graph could focus any type used `memory=<id>`, so that
// still parses.
function graphFocusesFromParams(params: URLSearchParams): GraphFocus[] {
  const seen = new Set<string>()
  const focuses: GraphFocus[] = []
  for (const node of params.getAll('node')) {
    if (node === '') continue
    const parsed = parseGraphNodeId(node)
    if (parsed === null) continue
    const key = `${parsed.type}_${parsed.id}`
    if (seen.has(key)) continue
    seen.add(key)
    focuses.push(parsed)
  }
  if (focuses.length > 0) return focuses
  const memoryId = optionalPositiveInt(params.get('memory'))
  return memoryId === null ? [] : [{ type: 'memory', id: memoryId }]
}

/** The primary (first) focused anchor, for surfaces that name one record. */
export function primaryFocus(route: GraphRoute): GraphFocus | null {
  return route.focuses[0] ?? null
}

function parseQuery(query: string, route: MemoryRoute | GraphRoute): void {
  const params = new URLSearchParams(query)
  route.page = positiveInt(params.get('page'), 1)
  route.projectId = optionalPositiveInt(params.get('project'))
  applyMemoryQuery(params, route)
  if (route.kind === 'graph') {
    const depth = positiveInt(params.get('depth'), 1)
    route.depth = Math.min(depth, 3)
  }
}

function graphRouteFromParams(params: URLSearchParams, query: string): GraphRoute {
  const route: GraphRoute = {
    kind: 'graph',
    focuses: graphFocusesFromParams(params),
    depth: 1,
    page: 1,
    projectId: null,
    nodeTypes: normalizeGraphNodeTypes((params.get('types') ?? '').split(',').filter(Boolean)),
    hiddenNodeTypes: normalizeHiddenGraphNodeTypes(
      (params.get('hide') ?? '').split(',').filter(Boolean),
    ),
    hiddenEdgeGroups: normalizeHiddenEdgeGroups(
      (params.get('hideEdges') ?? '').split(',').filter(Boolean),
    ),
    budget: graphNodeBudgetFromParam(params.get('budget')),
    invalidBudgetParam: invalidGraphBudgetParam(params.get('budget')),
    browser: graphBrowserFromParam(params.get('browser')),
    browserId: browserIdNumber(params.get('browserId')),
    browserIdRaw: params.get('browserId'),
    planAnchorId: optionalPositiveInt(params.get('planAnchor')),
    projectStatus: textParam(params, 'projectStatus'),
    projectRepo: textParam(params, 'projectRepo'),
    documentType: textParam(params, 'documentType'),
    language: textParam(params, 'language'),
    mimeType: textParam(params, 'mime'),
    entityType: parseEntityTypeName(textParam(params, 'entityType')),
    planStatus: textParam(params, 'planStatus'),
    planView: params.get('planView') === 'deps' ? 'deps' : 'board',
    streamOpen: params.get('stream') === '1',
    boardPlanId: optionalPositiveInt(params.get('board')),
    boardMode: params.get('boardMode') === 'stacked' ? 'stacked' : 'eclipse',
    inViewParam: params.get('inview') === '1' ? true : params.get('inview') === '0' ? false : null,
    streamParam: params.get('stream') === '1' ? true : params.get('stream') === '0' ? false : null,
    liveParam: params.get('live') === '0' ? false : params.get('live') === '1' ? true : null,
    loadMode:
      params.get('load') === 'sequential'
        ? 'sequential'
        : params.get('load') === 'parallel'
          ? 'parallel'
          : 'compact',
    graphObsolete:
      params.get('graphObsolete') === 'all'
        ? 'all'
        : params.get('graphObsolete') === 'only'
          ? 'only'
          : null,
    batchSize: graphBatchSizeFromParam(params.get('batch')),
    streamEntity: textParam(params, 'streamEntity'),
    streamAction: textParam(params, 'streamAction'),
    streamPage: positiveInt(params.get('streamPage'), 1),
    // Cross-page memory links are on unless the shared link turned them
    // off: the overview requested them before the toggle existed.
    crossPageEdges: params.get('cross') !== '0',
    sortBy: DEFAULT_MEMORY_SORT_BY,
    sortOrder: DEFAULT_MEMORY_SORT_ORDER,
    importanceMin: null,
    importanceMax: null,
    q: null,
    mode: 'substring',
    updatedFrom: null,
    updatedTo: null,
    obsolete: null,
    searchQ: null,
  }
  parseQuery(query, route)
  const sq = params.get('sq')
  route.searchQ = sq === null || sq === '' ? null : sq
  return route
}

export function parseRoute(hash: string): AppRoute {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash
  const [rawPath = '', query = ''] = raw.split('?', 2)
  const segments = rawPath.split('/').filter(Boolean)
  const first = segments[0]
  const params = paramsOf(query)

  // The graph is the only surface. Every legacy per-type, timeline,
  // search and dashboard address resolves here, in this one place, to
  // graph state: a record segment becomes the focused node (its detail
  // opens in the right column), a bare collection segment becomes the
  // left-column browser panel (with its filters carried over), plans
  // keep their panel beside the detail, and the timeline address opens
  // the activity stream panel with its filters. Canonical graph
  // parameters are parsed by graphRouteFromParams; the branches below
  // only translate the legacy spellings (segment ids, `type`/`repo`/
  // `mime`/`entity`/`action` names) onto them.
  if (segments.length === 0) {
    return graphRouteFromParams(params, query)
  }

  if (first === 'graph' && segments.length === 1) {
    return graphRouteFromParams(params, query)
  }

  if (first === 'dashboard' && segments.length === 1) {
    return graphRouteFromParams(params, query)
  }

  if (first === 'memories' && segments.length <= 2) {
    const route = graphRouteFromParams(params, query)
    const memoryId = segments[1] ? optionalPositiveInt(segments[1]) : null
    if (memoryId !== null) {
      route.focuses = [{ type: 'memory', id: memoryId }]
    } else {
      route.browser = 'memories'
    }
    return route
  }

  if (first === 'projects' && segments.length <= 2) {
    const route = graphRouteFromParams(params, query)
    const projectId = segments[1] ? optionalPositiveInt(segments[1]) : null
    if (projectId !== null) {
      route.focuses = [{ type: 'project', id: projectId }]
    } else {
      route.browser = 'projects'
    }
    route.projectStatus = textParam(params, 'status')
    route.projectRepo = textParam(params, 'repo')
    return route
  }

  if (first === 'plans' && segments.length <= 2) {
    const route = graphRouteFromParams(params, query)
    const planId = segments[1] ? optionalPositiveInt(segments[1]) : null
    const taskId = optionalPositiveInt(params.get('task'))
    route.browser = 'plans'
    route.browserId = taskId ?? planId
    route.planAnchorId = taskId !== null ? planId : null
    route.focuses =
      taskId !== null
        ? [{ type: 'task', id: taskId }]
        : planId !== null
          ? [{ type: 'plan', id: planId }]
          : []
    route.planStatus = textParam(params, 'status')
    route.planView = params.get('view') === 'deps' ? 'deps' : 'board'
    return route
  }

  if (first === 'documents' && segments.length <= 2) {
    const route = graphRouteFromParams(params, query)
    const documentId = segments[1] ? optionalPositiveInt(segments[1]) : null
    if (documentId !== null) {
      route.focuses = [{ type: 'document', id: documentId }]
    } else {
      route.browser = 'documents'
    }
    route.documentType = textParam(params, 'type')
    return route
  }

  if (first === 'code' && segments.length <= 2) {
    const route = graphRouteFromParams(params, query)
    const artifactId = segments[1] ? optionalPositiveInt(segments[1]) : null
    if (artifactId !== null) {
      route.focuses = [{ type: 'code_artifact', id: artifactId }]
    } else {
      route.browser = 'code'
    }
    route.language = textParam(params, 'language')
    return route
  }

  if (first === 'files' && segments.length <= 2) {
    const route = graphRouteFromParams(params, query)
    const fileId = segments[1] ? optionalPositiveInt(segments[1]) : null
    if (fileId !== null) {
      route.focuses = [{ type: 'file', id: fileId }]
    } else {
      route.browser = 'files'
    }
    route.mimeType = textParam(params, 'mime')
    return route
  }

  if (first === 'skills' && segments.length <= 2) {
    const route = graphRouteFromParams(params, query)
    const skillId = segments[1] ? optionalPositiveInt(segments[1]) : null
    if (skillId !== null) {
      route.focuses = [{ type: 'skill', id: skillId }]
    } else {
      route.browser = 'skills'
    }
    return route
  }

  if (first === 'entities' && segments.length <= 2) {
    const route = graphRouteFromParams(params, query)
    const entityId = segments[1] ? optionalPositiveInt(segments[1]) : null
    if (entityId !== null) {
      route.focuses = [{ type: 'entity', id: entityId }]
    } else {
      route.browser = 'entities'
    }
    route.entityType = parseEntityTypeName(textParam(params, 'type'))
    return route
  }

  if (first === 'sessions' && segments.length <= 2) {
    const route = graphRouteFromParams(params, query)
    const sessionId = segments[1] ? optionalPositiveInt(segments[1]) : null
    if (sessionId !== null) {
      route.browserId = sessionId
    } else {
      route.browser = 'sessions'
    }
    return route
  }

  if (first === 'timeline' && segments.length === 1) {
    const route = graphRouteFromParams(params, query)
    route.streamOpen = true
    route.streamEntity = textParam(params, 'entity')
    route.streamAction = textParam(params, 'action')
    route.streamPage = positiveInt(params.get('page'), 1)
    return route
  }

  if (first === 'search' && segments.length === 1) {
    const route = graphRouteFromParams(params, query)
    route.browser = 'search'
    if (route.q !== null) {
      route.searchQ = route.q
      route.q = null
    }
    return route
  }

  return { kind: 'unknown' }
}

function queryString(values: Record<string, string | number | null>): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(values)) {
    if (value !== null && value !== '') params.set(key, String(value))
  }
  const result = params.toString()
  return result ? `?${result}` : ''
}

export function graphHref(params: {
  /** Focused anchor set; one repeated `node=` parameter per anchor. */
  focuses?: GraphFocus[] | null
  /** Legacy single-anchor spelling, normalised to a one-element set. */
  focus?: GraphFocus | null
  depth?: number
  page?: number
  projectId?: number | null
  nodeTypes?: readonly GraphNodeType[]
  hiddenNodeTypes?: readonly GraphNodeType[]
  hiddenEdgeGroups?: readonly EdgeGroupId[]
  budget?: GraphNodeBudget | string | null
  crossPageEdges?: boolean
  browser?: string | null
  browserId?: number | null
  browserIdRaw?: string | null
  planAnchorId?: number | null
  projectStatus?: string | null
  projectRepo?: string | null
  documentType?: string | null
  language?: string | null
  mimeType?: string | null
  entityType?: EntityTypeName | null
  planStatus?: string | null
  planView?: PlansView
  streamOpen?: boolean
  boardPlanId?: number | null
  boardMode?: 'eclipse' | 'stacked'
  inViewParam?: boolean | null
  streamParam?: boolean | null
  liveParam?: boolean | null
  loadMode?: GraphLoadMode
  batchSize?: number
  graphObsolete?: GraphObsoleteFilter | null
  searchQ?: string | null
  streamEntity?: string | null
  streamAction?: string | null
  streamPage?: number
  sortBy?: MemorySortBy
  sortOrder?: MemorySortOrder
  importanceMin?: number | null
  importanceMax?: number | null
  q?: string | null
  mode?: MemorySearchMode
  updatedFrom?: string | null
  updatedTo?: string | null
  obsolete?: GraphObsoleteFilter | null
}): string {
  const depth = params.depth ?? 1
  const nodeTypes = normalizeGraphNodeTypes(params.nodeTypes ?? [])
  const defaultTypes =
    nodeTypes.length === CORE_GRAPH_NODE_TYPES.length &&
    nodeTypes.every((type, index) => type === CORE_GRAPH_NODE_TYPES[index])
  const focuses = params.focuses ?? (params.focus ? [params.focus] : [])
  const query = queryString({
    depth: depth > 1 ? depth : null,
    ...memoryListQueryValues(params),
    types: defaultTypes ? null : nodeTypes.join(','),
    hide: normalizeHiddenGraphNodeTypes(params.hiddenNodeTypes ?? []).join(','),
    hideEdges: normalizeHiddenEdgeGroups(params.hiddenEdgeGroups ?? []).join(','),
    budget:
      params.budget === 'all'
        ? 'all'
        : typeof params.budget === 'number'
          ? String(params.budget)
          : typeof params.budget === 'string' && params.budget !== ''
            ? params.budget
            : null,
    // Compact carries no cross parameter: cross-page edges are
    // implied on, so selecting compact drops an existing cross=0.
    cross: params.loadMode === 'compact' || params.crossPageEdges !== false ? null : '0',
    browser: params.browser ?? null,
    browserId: params.browserIdRaw ?? (params.browserId != null ? String(params.browserId) : null),
    planAnchor: params.planAnchorId ?? null,
    projectStatus: params.projectStatus ?? null,
    projectRepo: params.projectRepo ?? null,
    documentType: params.documentType ?? null,
    language: params.language ?? null,
    mime: params.mimeType ?? null,
    entityType: params.entityType ?? null,
    planStatus: params.planStatus ?? null,
    planView: params.planView === 'deps' ? 'deps' : null,
    // The stream defaults closed: only the open state is written.
    stream:
      params.streamParam === true || (params.streamParam == null && params.streamOpen) ? '1' : null,
    board: params.boardPlanId ?? null,
    boardMode: params.boardMode === 'stacked' ? 'stacked' : null,
    // Defaults are omitted: in-view defaults open, so only the
    // closed state is written.
    inview: params.inViewParam === false ? '0' : null,
    // Live updates default on: only the off state is written.
    live: params.liveParam === false ? '0' : null,
    load: params.loadMode === undefined || params.loadMode === 'compact' ? null : params.loadMode,
    batch:
      params.loadMode === 'parallel' && params.batchSize !== undefined && params.batchSize !== 6
        ? String(params.batchSize)
        : null,
    graphObsolete: params.graphObsolete ?? null,
    sq: params.searchQ || null,
    streamEntity: params.streamEntity ?? null,
    streamAction: params.streamAction ?? null,
    streamPage: params.streamPage !== undefined && params.streamPage > 1 ? params.streamPage : null,
  })
  // Panel-local href builders (memoriesHref & friends) specify only
  // their own slice; graph-global view state they did not mention
  // (types/hide/hideEdges/budget/cross) carries over from the
  // current address so applying a browser search or filter never
  // silently resets the chosen node types. Explicitly-specified
  // fields (including empty arrays meaning "cleared") win.
  if (typeof window !== 'undefined') {
    const current = window.location.hash
    const currentQ = current.indexOf('?')
    if (currentQ >= 0) {
      const currentParams = new URLSearchParams(current.slice(currentQ + 1))
      const out = new URLSearchParams(query.startsWith('?') ? query.slice(1) : '')
      const checks: readonly (readonly [string, boolean])[] = [
        ['types', params.nodeTypes !== undefined],
        ['hide', params.hiddenNodeTypes !== undefined],
        ['hideEdges', params.hiddenEdgeGroups !== undefined],
        ['budget', params.budget !== undefined],
        ['cross', params.crossPageEdges !== undefined],
        // Surface state carries too: an anchor built for one record
        // must not silently close the board or panels behind it.
        ['board', params.boardPlanId !== undefined],
        ['boardMode', params.boardMode !== undefined],
        ['inview', params.inViewParam !== undefined],
        ['stream', params.streamParam !== undefined || params.streamOpen !== undefined],
        ['live', params.liveParam !== undefined],
        ['load', params.loadMode !== undefined],
        ['batch', params.batchSize !== undefined],
        ['graphObsolete', params.graphObsolete !== undefined],
        ['sq', params.searchQ !== undefined],
        ['planAnchor', params.planAnchorId !== undefined],
      ]
      let changed = false
      for (const [key, specified] of checks) {
        if (!specified && !out.has(key) && currentParams.has(key)) {
          out.set(key, currentParams.get(key) ?? '')
          changed = true
        }
      }
      if (changed) {
        const finalParams = new URLSearchParams()
        for (const anchor of focuses) finalParams.append('node', `${anchor.type}_${anchor.id}`)
        for (const [key, value] of out) finalParams.append(key, value)
        const qs = finalParams.toString()
        return qs === '' ? '#/graph' : `#/graph?${qs}`
      }
    }
  }
  if (focuses.length === 0) return `#/graph${query}`
  const nodeQuery = focuses.map((anchor) => `node=${anchor.type}_${anchor.id}`).join('&')
  return query === '' ? `#/graph?${nodeQuery}` : `#/graph?${nodeQuery}&${query.slice(1)}`
}

/**
 * Every graph link keeps the whole route, so changing one control never
 * drops the others from the address bar.
 */
export function graphRouteHref(
  route: GraphRoute,
  overrides: {
    focuses?: GraphFocus[] | null
    focus?: GraphFocus | null
    depth?: number
    nodeTypes?: GraphNodeType[]
    hiddenNodeTypes?: GraphNodeType[]
    hiddenEdgeGroups?: readonly EdgeGroupId[]
    projectId?: number | null
    budget?: GraphNodeBudget | string | null
    crossPageEdges?: boolean
    browser?: string | null
    browserId?: number | null
    browserIdRaw?: string | null
    planAnchorId?: number | null
    projectStatus?: string | null
    projectRepo?: string | null
    documentType?: string | null
    language?: string | null
    mimeType?: string | null
    entityType?: EntityTypeName | null
    planStatus?: string | null
    planView?: PlansView
    streamOpen?: boolean
    boardPlanId?: number | null
    boardMode?: 'eclipse' | 'stacked'
    inViewParam?: boolean | null
    streamParam?: boolean | null
    liveParam?: boolean | null
    loadMode?: GraphLoadMode
    batchSize?: number
    graphObsolete?: GraphObsoleteFilter | null
    searchQ?: string | null
    streamEntity?: string | null
    streamAction?: string | null
    streamPage?: number
    q?: string | null
    obsolete?: GraphObsoleteFilter | null
  } = {},
): string {
  return graphHref({
    focuses:
      overrides.focuses !== undefined
        ? overrides.focuses
        : overrides.focus !== undefined
          ? overrides.focus
            ? [overrides.focus]
            : []
          : route.focuses,
    depth: overrides.depth ?? route.depth,
    page: route.page,
    projectId: overrides.projectId === undefined ? route.projectId : overrides.projectId,
    nodeTypes: overrides.nodeTypes ?? route.nodeTypes,
    hiddenNodeTypes: overrides.hiddenNodeTypes ?? route.hiddenNodeTypes,
    hiddenEdgeGroups: overrides.hiddenEdgeGroups ?? route.hiddenEdgeGroups,
    budget: overrides.budget === undefined ? route.budget : overrides.budget,
    crossPageEdges: overrides.crossPageEdges ?? route.crossPageEdges,
    browser: overrides.browser === undefined ? route.browser : overrides.browser,
    browserId:
      overrides.browserIdRaw === null
        ? null
        : overrides.browserId === undefined
          ? route.browserId
          : overrides.browserId,
    browserIdRaw:
      overrides.browserIdRaw !== undefined
        ? overrides.browserIdRaw
        : overrides.browserId !== undefined
          ? null
          : route.browserIdRaw,
    planAnchorId:
      overrides.planAnchorId === undefined ? route.planAnchorId : overrides.planAnchorId,
    projectStatus:
      overrides.projectStatus === undefined ? route.projectStatus : overrides.projectStatus,
    projectRepo: overrides.projectRepo === undefined ? route.projectRepo : overrides.projectRepo,
    documentType:
      overrides.documentType === undefined ? route.documentType : overrides.documentType,
    language: overrides.language === undefined ? route.language : overrides.language,
    mimeType: overrides.mimeType === undefined ? route.mimeType : overrides.mimeType,
    entityType: overrides.entityType === undefined ? route.entityType : overrides.entityType,
    planStatus: overrides.planStatus === undefined ? route.planStatus : overrides.planStatus,
    planView: overrides.planView ?? route.planView,
    streamOpen: overrides.streamOpen ?? route.streamOpen,
    boardPlanId: overrides.boardPlanId === undefined ? route.boardPlanId : overrides.boardPlanId,
    boardMode: overrides.boardMode ?? route.boardMode,
    inViewParam: overrides.inViewParam === undefined ? route.inViewParam : overrides.inViewParam,
    streamParam: overrides.streamParam === undefined ? route.streamParam : overrides.streamParam,
    liveParam: overrides.liveParam === undefined ? route.liveParam : overrides.liveParam,
    loadMode: overrides.loadMode === undefined ? route.loadMode : overrides.loadMode,
    batchSize: overrides.batchSize === undefined ? route.batchSize : overrides.batchSize,
    graphObsolete:
      overrides.graphObsolete === undefined ? route.graphObsolete : overrides.graphObsolete,
    searchQ: overrides.searchQ === undefined ? route.searchQ : overrides.searchQ,
    streamEntity:
      overrides.streamEntity === undefined ? route.streamEntity : overrides.streamEntity,
    streamAction:
      overrides.streamAction === undefined ? route.streamAction : overrides.streamAction,
    streamPage: overrides.streamPage ?? route.streamPage,
    sortBy: route.sortBy,
    sortOrder: route.sortOrder,
    importanceMin: route.importanceMin,
    importanceMax: route.importanceMax,
    q: overrides.q === undefined ? route.q : overrides.q,
    mode: route.mode,
    updatedFrom: route.updatedFrom,
    updatedTo: route.updatedTo,
    obsolete: overrides.obsolete === undefined ? route.obsolete : overrides.obsolete,
  })
}

/**
 * Panel links: the hosted screens navigate by graph parameters (the
 * focused record plus its collection panel and filters), never to a
 * per-type address. Dock clicks on these are intercepted by the shell
 * and select the record in place; the href matters for modifier clicks
 * and for landing states.
 */
export function memoriesHref(params: {
  memoryId?: number | null
  page?: number
  projectId?: number | null
  sortBy?: MemorySortBy
  sortOrder?: MemorySortOrder
  importanceMin?: number | null
  importanceMax?: number | null
  q?: string | null
  mode?: MemorySearchMode
  updatedFrom?: string | null
  updatedTo?: string | null
  obsolete?: GraphObsoleteFilter | null
}): string {
  return graphHref({
    focus: params.memoryId ? { type: 'memory', id: params.memoryId } : null,
    browser: 'memories',
    page: params.page,
    projectId: params.projectId,
    sortBy: params.sortBy,
    sortOrder: params.sortOrder,
    importanceMin: params.importanceMin,
    importanceMax: params.importanceMax,
    q: params.q,
    mode: params.mode,
    updatedFrom: params.updatedFrom,
    updatedTo: params.updatedTo,
    obsolete: params.obsolete,
  })
}

export function projectsHref(params: {
  projectId?: number | null
  page?: number
  status?: string | null
  repoName?: string | null
  q?: string | null
}): string {
  return graphHref({
    focus: params.projectId ? { type: 'project', id: params.projectId } : null,
    browser: 'projects',
    page: params.page,
    projectStatus: params.status,
    projectRepo: params.repoName,
    q: params.q,
  })
}

export function plansHref(params: {
  planId?: number | null
  taskId?: number | null
  page?: number
  projectId?: number | null
  status?: string | null
  view?: PlansView
}): string {
  const planId = params.planId ?? null
  const taskId = params.taskId ?? null
  return graphHref({
    focus:
      taskId !== null
        ? { type: 'task', id: taskId }
        : planId !== null
          ? { type: 'plan', id: planId }
          : null,
    browser: 'plans',
    browserId: taskId ?? planId,
    page: params.page,
    projectId: params.projectId,
    planStatus: params.status,
    planView: params.view,
  })
}

export function documentsHref(params: {
  documentId?: number | null
  page?: number
  projectId?: number | null
  documentType?: string | null
  q?: string | null
}): string {
  return graphHref({
    focus: params.documentId ? { type: 'document', id: params.documentId } : null,
    browser: 'documents',
    page: params.page,
    projectId: params.projectId,
    documentType: params.documentType,
    q: params.q,
  })
}

export function codeHref(params: {
  artifactId?: number | null
  page?: number
  projectId?: number | null
  language?: string | null
  q?: string | null
}): string {
  return graphHref({
    focus: params.artifactId ? { type: 'code_artifact', id: params.artifactId } : null,
    browser: 'code',
    page: params.page,
    projectId: params.projectId,
    language: params.language,
    q: params.q,
  })
}

export function filesHref(params: {
  fileId?: number | null
  page?: number
  projectId?: number | null
  mimeType?: string | null
  q?: string | null
}): string {
  return graphHref({
    focus: params.fileId ? { type: 'file', id: params.fileId } : null,
    browser: 'files',
    page: params.page,
    projectId: params.projectId,
    mimeType: params.mimeType,
    q: params.q,
  })
}

export function skillsHref(params: {
  skillId?: number | null
  page?: number
  projectId?: number | null
  importanceMin?: number | null
  q?: string | null
}): string {
  return graphHref({
    focus: params.skillId ? { type: 'skill', id: params.skillId } : null,
    browser: 'skills',
    page: params.page,
    projectId: params.projectId,
    importanceMin: params.importanceMin,
    q: params.q,
  })
}

export function entitiesHref(params: {
  entityId?: number | null
  page?: number
  entityType?: EntityTypeName | null
  q?: string | null
}): string {
  return graphHref({
    focus: params.entityId ? { type: 'entity', id: params.entityId } : null,
    browser: 'entities',
    page: params.page,
    entityType: params.entityType,
    q: params.q,
  })
}

export function sessionsHref(params: { sessionId?: number | null; page?: number } = {}): string {
  return graphHref({ browser: 'sessions', browserId: params.sessionId, page: params.page })
}

/**
 * Navigation for view-state changes (selection, filters, panels,
 * budgets): rewrites the current history entry instead of pushing,
 * so stepping through filters and node clicks cannot accumulate a
 * hundred Back entries. Focus changes that should be traversable
 * with Back/Forward use pushNavigate (or plain anchors).
 */
export function navigate(href: string): void {
  replaceNavigate(href)
}

/** Push a new history entry (focus/unfocus traversals). */
export function pushNavigate(href: string): void {
  if (window.location.hash === href) return
  window.location.hash = href.startsWith('#') ? href.slice(1) : href
}

/**
 * Rewrite the current history entry instead of pushing a new one, so Back
 * after a rewrite does not return to the entry that was just replaced.
 */
export function replaceNavigate(href: string): void {
  if (window.location.hash === href) return
  window.history.replaceState(null, '', href)
  window.dispatchEvent(new HashChangeEvent('hashchange'))
}

/**
 * List URL when Escape closes a resource detail pane; null when not
 * on a detail route. In the canvas-first shell every detail is a
 * graph browser detail, so closing it is clearing the addressed id
 * with every filter parameter preserved.
 */
export function detailEscapeHref(route: AppRoute): string | null {
  if (route.kind !== 'graph') return null
  if (route.browserIdRaw === null) return null
  return graphRouteHref(route, { browserId: null, browserIdRaw: null })
}

function subscribe(callback: () => void): () => void {
  window.addEventListener('hashchange', callback)
  return () => window.removeEventListener('hashchange', callback)
}

function getHash(): string {
  return window.location.hash
}

export function useHashRoute(): AppRoute {
  const hash = useSyncExternalStore(subscribe, getHash, () => '#/graph')
  return parseRoute(hash)
}
