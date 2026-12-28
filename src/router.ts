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

export interface MemoryQuery {
  sortBy: MemorySortBy
  sortOrder: MemorySortOrder
  importanceMin: number | null
  importanceMax: number | null
  q: string | null
  mode: MemorySearchMode
  updatedFrom: string | null
  updatedTo: string | null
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

export interface GraphRoute extends MemoryQuery {
  kind: 'graph'
  focus: GraphFocus | null
  depth: number
  page: number
  projectId: number | null
  nodeTypes: GraphNodeType[]
  hiddenNodeTypes: GraphNodeType[]
  hiddenEdgeGroups: EdgeGroupId[]
  crossPageEdges: boolean
}

export interface DashboardRoute {
  kind: 'dashboard'
}

export interface SearchRoute {
  kind: 'search'
  q: string | null
}

export interface ProjectsRoute {
  page: number
  kind: 'projects'
  projectId: number | null
  status: string | null
  repoName: string | null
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
}

export interface CodeRoute {
  page: number
  kind: 'code'
  artifactId: number | null
  projectId: number | null
  language: string | null
}

export interface FilesRoute {
  page: number
  kind: 'files'
  fileId: number | null
  projectId: number | null
  mimeType: string | null
}

export interface SkillsRoute {
  page: number
  kind: 'skills'
  skillId: number | null
  projectId: number | null
  importanceMin: number | null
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

export interface SessionsRoute {
  kind: 'sessions'
  sessionId: number | null
  page: number
}

export interface TimelineRoute {
  kind: 'timeline'
  page: number
  entityType: string | null
  action: string | null
}

export interface UnknownRoute {
  kind: 'unknown'
}

export type AppRoute =
  | MemoryRoute
  | GraphRoute
  | DashboardRoute
  | SearchRoute
  | ProjectsRoute
  | PlansRoute
  | DocumentsRoute
  | CodeRoute
  | FilesRoute
  | SkillsRoute
  | EntitiesRoute
  | SessionsRoute
  | TimelineRoute
  | UnknownRoute

function positiveInt(value: string | null, fallback: number): number {
  if (value === null) return fallback
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}

function optionalPositiveInt(value: string | null): number | null {
  if (value === null) return null
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null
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
    route.updatedTo !== null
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
  }
}

// `node=<type>_<id>` is the canonical form, matching the server's node_id. Links
// written before the graph could focus any type used `memory=<id>`, so that
// still parses.
function graphFocusFromParams(params: URLSearchParams): GraphFocus | null {
  const node = params.get('node')
  if (node !== null && node !== '') return parseGraphNodeId(node)
  const memoryId = optionalPositiveInt(params.get('memory'))
  return memoryId === null ? null : { type: 'memory', id: memoryId }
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

export function parseRoute(hash: string): AppRoute {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash
  if (raw === '' || raw === '/') {
    return {
      kind: 'memories',
      memoryId: null,
      page: 1,
      projectId: null,
      sortBy: DEFAULT_MEMORY_SORT_BY,
      sortOrder: DEFAULT_MEMORY_SORT_ORDER,
      importanceMin: null,
      importanceMax: null,
      q: null,
      mode: 'substring',
      updatedFrom: null,
      updatedTo: null,
    }
  }

  const [rawPath = '', query = ''] = raw.split('?', 2)
  const segments = rawPath.split('/').filter(Boolean)
  const first = segments[0]

  if (first === 'memories' && segments.length <= 2) {
    const route: MemoryRoute = {
      kind: 'memories',
      memoryId: segments[1] ? optionalPositiveInt(segments[1]) : null,
      page: 1,
      projectId: null,
      sortBy: DEFAULT_MEMORY_SORT_BY,
      sortOrder: DEFAULT_MEMORY_SORT_ORDER,
      importanceMin: null,
      importanceMax: null,
      q: null,
      mode: 'substring',
      updatedFrom: null,
      updatedTo: null,
    }
    parseQuery(query, route)
    return route
  }

  if (first === 'graph' && segments.length === 1) {
    const params = new URLSearchParams(query)
    const route: GraphRoute = {
      kind: 'graph',
      focus: graphFocusFromParams(params),
      depth: 1,
      page: 1,
      projectId: null,
      nodeTypes: normalizeGraphNodeTypes((params.get('types') ?? '').split(',').filter(Boolean)),
      hiddenNodeTypes: normalizeHiddenGraphNodeTypes(
        (params.get('hide') ?? '').split(',').filter(Boolean),
      ),
      // Cross-page memory links are on unless the shared link turned them
      // off: the overview requested them before the toggle existed.
      crossPageEdges: params.get('cross') !== '0',
      hiddenEdgeGroups: normalizeHiddenEdgeGroups(
        (params.get('hideEdges') ?? '').split(',').filter(Boolean),
      ),
      sortBy: DEFAULT_MEMORY_SORT_BY,
      sortOrder: DEFAULT_MEMORY_SORT_ORDER,
      importanceMin: null,
      importanceMax: null,
      q: null,
      mode: 'substring',
      updatedFrom: null,
      updatedTo: null,
    }
    parseQuery(query, route)
    return route
  }

  if (first === 'dashboard' && segments.length === 1) {
    return { kind: 'dashboard' }
  }

  if (first === 'search' && segments.length === 1) {
    const params = paramsOf(query)
    const q = params.get('q')
    return { kind: 'search', q: q === null || q === '' ? null : q }
  }

  if (first === 'projects' && segments.length <= 2) {
    const params = paramsOf(query)
    return {
      kind: 'projects',
      page: positiveInt(params.get('page'), 1),
      projectId: segments[1] ? optionalPositiveInt(segments[1]) : null,
      status: textParam(params, 'status'),
      repoName: textParam(params, 'repo'),
    }
  }

  if (first === 'plans' && segments.length <= 2) {
    const params = paramsOf(query)
    const viewParam = params.get('view')
    return {
      kind: 'plans',
      page: positiveInt(params.get('page'), 1),
      planId: segments[1] ? optionalPositiveInt(segments[1]) : null,
      taskId: optionalPositiveInt(params.get('task')),
      projectId: optionalPositiveInt(params.get('project')),
      status: textParam(params, 'status'),
      view: viewParam === 'deps' ? 'deps' : 'board',
    }
  }

  if (first === 'documents' && segments.length <= 2) {
    const params = paramsOf(query)
    return {
      kind: 'documents',
      page: positiveInt(params.get('page'), 1),
      documentId: segments[1] ? optionalPositiveInt(segments[1]) : null,
      projectId: optionalPositiveInt(params.get('project')),
      documentType: textParam(params, 'type'),
    }
  }

  if (first === 'code' && segments.length <= 2) {
    const params = paramsOf(query)
    return {
      kind: 'code',
      page: positiveInt(params.get('page'), 1),
      artifactId: segments[1] ? optionalPositiveInt(segments[1]) : null,
      projectId: optionalPositiveInt(params.get('project')),
      language: textParam(params, 'language'),
    }
  }

  if (first === 'files' && segments.length <= 2) {
    const params = paramsOf(query)
    return {
      kind: 'files',
      page: positiveInt(params.get('page'), 1),
      fileId: segments[1] ? optionalPositiveInt(segments[1]) : null,
      projectId: optionalPositiveInt(params.get('project')),
      mimeType: textParam(params, 'mime'),
    }
  }

  if (first === 'skills' && segments.length <= 2) {
    const params = paramsOf(query)
    return {
      kind: 'skills',
      page: positiveInt(params.get('page'), 1),
      skillId: segments[1] ? optionalPositiveInt(segments[1]) : null,
      projectId: optionalPositiveInt(params.get('project')),
      importanceMin: optionalPositiveInt(params.get('importance')),
    }
  }

  if (first === 'entities' && segments.length <= 2) {
    const params = paramsOf(query)
    const q = params.get('q')
    return {
      kind: 'entities',
      entityId: segments[1] ? optionalPositiveInt(segments[1]) : null,
      page: positiveInt(params.get('page'), 1),
      entityType: parseEntityTypeName(textParam(params, 'type')),
      q: q === null || q === '' ? null : q,
    }
  }

  if (first === 'sessions' && segments.length <= 2) {
    const params = paramsOf(query)
    return {
      kind: 'sessions',
      sessionId: segments[1] ? optionalPositiveInt(segments[1]) : null,
      page: positiveInt(params.get('page'), 1),
    }
  }

  if (first === 'sessions' && segments.length <= 2) {
    const params = paramsOf(query)
    return {
      kind: 'sessions',
      sessionId: segments[1] ? optionalPositiveInt(segments[1]) : null,
      page: positiveInt(params.get('page'), 1),
    }
  }

  if (first === 'timeline' && segments.length === 1) {
    const params = paramsOf(query)
    return {
      kind: 'timeline',
      page: positiveInt(params.get('page'), 1),
      entityType: textParam(params, 'entity'),
      action: textParam(params, 'action'),
    }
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
}): string {
  const memoryId = params.memoryId ?? null
  const query = queryString(memoryListQueryValues(params))
  return memoryId === null ? `#/memories${query}` : `#/memories/${memoryId}${query}`
}

export function graphHref(params: {
  focus?: GraphFocus | null
  depth?: number
  page?: number
  projectId?: number | null
  nodeTypes?: readonly GraphNodeType[]
  hiddenNodeTypes?: readonly GraphNodeType[]
  hiddenEdgeGroups?: readonly EdgeGroupId[]
  crossPageEdges?: boolean
  sortBy?: MemorySortBy
  sortOrder?: MemorySortOrder
  importanceMin?: number | null
  importanceMax?: number | null
  q?: string | null
  mode?: MemorySearchMode
  updatedFrom?: string | null
  updatedTo?: string | null
}): string {
  const depth = params.depth ?? 1
  const nodeTypes = normalizeGraphNodeTypes(params.nodeTypes ?? [])
  const defaultTypes =
    nodeTypes.length === CORE_GRAPH_NODE_TYPES.length &&
    nodeTypes.every((type, index) => type === CORE_GRAPH_NODE_TYPES[index])
  const query = queryString({
    node: params.focus ? `${params.focus.type}_${params.focus.id}` : null,
    depth: depth > 1 ? depth : null,
    ...memoryListQueryValues(params),
    types: defaultTypes ? null : nodeTypes.join(','),
    hide: normalizeHiddenGraphNodeTypes(params.hiddenNodeTypes ?? []).join(','),
    hideEdges: normalizeHiddenEdgeGroups(params.hiddenEdgeGroups ?? []).join(','),
    cross: params.crossPageEdges === false ? '0' : null,
  })
  return `#/graph${query}`
}

export function dashboardHref(): string {
  return '#/dashboard'
}

export function searchHref(params: { q?: string | null } = {}): string {
  return `#/search${queryString({ q: params.q ?? null })}`
}

export function projectsHref(params: {
  projectId?: number | null
  page?: number
  status?: string | null
  repoName?: string | null
}): string {
  const page = params.page ?? 1
  const query = queryString({
    page: page > 1 ? page : null,
    status: params.status ?? null,
    repo: params.repoName ?? null,
  })
  const projectId = params.projectId ?? null
  return projectId === null ? `#/projects${query}` : `#/projects/${projectId}${query}`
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
  const page = params.page ?? 1
  const view = params.view ?? 'board'
  const query = queryString({
    task: planId !== null ? (params.taskId ?? null) : null,
    page: page > 1 ? page : null,
    project: params.projectId ?? null,
    status: params.status ?? null,
    view: view === 'deps' ? 'deps' : null,
  })
  return planId === null ? `#/plans${query}` : `#/plans/${planId}${query}`
}

export function documentsHref(params: {
  documentId?: number | null
  page?: number
  projectId?: number | null
  documentType?: string | null
}): string {
  const documentId = params.documentId ?? null
  const page = params.page ?? 1
  const query = queryString({
    page: page > 1 ? page : null,
    project: params.projectId ?? null,
    type: params.documentType ?? null,
  })
  return documentId === null ? `#/documents${query}` : `#/documents/${documentId}${query}`
}

export function codeHref(params: {
  artifactId?: number | null
  page?: number
  projectId?: number | null
  language?: string | null
}): string {
  const artifactId = params.artifactId ?? null
  const page = params.page ?? 1
  const query = queryString({
    page: page > 1 ? page : null,
    project: params.projectId ?? null,
    language: params.language ?? null,
  })
  return artifactId === null ? `#/code${query}` : `#/code/${artifactId}${query}`
}

export function filesHref(params: {
  fileId?: number | null
  page?: number
  projectId?: number | null
  mimeType?: string | null
}): string {
  const fileId = params.fileId ?? null
  const page = params.page ?? 1
  const query = queryString({
    page: page > 1 ? page : null,
    project: params.projectId ?? null,
    mime: params.mimeType ?? null,
  })
  return fileId === null ? `#/files${query}` : `#/files/${fileId}${query}`
}

export function skillsHref(params: {
  skillId?: number | null
  page?: number
  projectId?: number | null
  importanceMin?: number | null
}): string {
  const skillId = params.skillId ?? null
  const page = params.page ?? 1
  const query = queryString({
    page: page > 1 ? page : null,
    project: params.projectId ?? null,
    importance: params.importanceMin ?? null,
  })
  return skillId === null ? `#/skills${query}` : `#/skills/${skillId}${query}`
}

export function entitiesHref(params: {
  entityId?: number | null
  page?: number
  entityType?: EntityTypeName | null
  q?: string | null
}): string {
  const entityId = params.entityId ?? null
  const page = params.page ?? 1
  const query = queryString({
    q: params.q ?? null,
    type: params.entityType ?? null,
    page: page > 1 ? page : null,
  })
  return entityId === null ? `#/entities${query}` : `#/entities/${entityId}${query}`
}

export function timelineHref(params: {
  page?: number
  entityType?: string | null
  action?: string | null
}): string {
  const page = params.page ?? 1
  const query = queryString({
    page: page > 1 ? page : null,
    entity: params.entityType ?? null,
    action: params.action ?? null,
  })
  return `#/timeline${query}`
}

export function sessionsHref(params: { sessionId?: number | null; page?: number } = {}): string {
  const sessionId = params.sessionId ?? null
  const page = params.page ?? 1
  const query = queryString({ page: page > 1 ? page : null })
  return sessionId === null ? `#/sessions${query}` : `#/sessions/${sessionId}${query}`
}

export function navigate(href: string): void {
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

/** List URL when Escape closes a resource detail pane; null when not on a detail route. */
export function detailEscapeHref(route: AppRoute): string | null {
  switch (route.kind) {
    case 'memories':
      if (route.memoryId === null) return null
      return memoriesHref({
        memoryId: null,
        page: route.page,
        projectId: route.projectId,
        sortBy: route.sortBy,
        sortOrder: route.sortOrder,
        importanceMin: route.importanceMin,
        importanceMax: route.importanceMax,
        q: route.q,
        mode: route.mode,
        updatedFrom: route.updatedFrom,
        updatedTo: route.updatedTo,
      })
    case 'entities':
      if (route.entityId === null) return null
      return entitiesHref({ page: route.page, entityType: route.entityType, q: route.q })
    case 'plans':
      if (route.planId === null) return null
      if (route.taskId !== null) {
        return plansHref({
          page: route.page,
          projectId: route.projectId,
          status: route.status,
          planId: route.planId,
          view: route.view,
        })
      }
      return plansHref({ page: route.page, projectId: route.projectId, status: route.status })
    case 'projects':
      if (route.projectId === null) return null
      return projectsHref({ page: route.page, status: route.status, repoName: route.repoName })
    case 'documents':
      if (route.documentId === null) return null
      return documentsHref({
        page: route.page,
        projectId: route.projectId,
        documentType: route.documentType,
      })
    case 'code':
      if (route.artifactId === null) return null
      return codeHref({
        page: route.page,
        projectId: route.projectId,
        language: route.language,
      })
    case 'files':
      if (route.fileId === null) return null
      return filesHref({
        page: route.page,
        projectId: route.projectId,
        mimeType: route.mimeType,
      })
    case 'skills':
      if (route.skillId === null) return null
      return skillsHref({
        page: route.page,
        projectId: route.projectId,
        importanceMin: route.importanceMin,
      })
    default:
      return null
  }
}

function subscribe(callback: () => void): () => void {
  window.addEventListener('hashchange', callback)
  return () => window.removeEventListener('hashchange', callback)
}

function getHash(): string {
  return window.location.hash
}

export function useHashRoute(): AppRoute {
  const hash = useSyncExternalStore(subscribe, getHash, () => '#/memories')
  return parseRoute(hash)
}
