import type {
  ActivityListResponse,
  AuthInfoResponse,
  CapabilitySet,
  CodeArtifactListResponse,
  CodeArtifactRecord,
  CodeArtifactTitleEntry,
  CodeArtifactTitlesResponse,
  DocumentListResponse,
  DocumentRecord,
  DocumentTitleEntry,
  DocumentTitlesResponse,
  EntityListResponse,
  EntityMemoriesResponse,
  EntityRecord,
  EntityRelationshipRecord,
  EntityRelationshipsResponse,
  FileListResponse,
  FileRecord,
  FileTitleEntry,
  FileTitlesResponse,
  GraphNodeType,
  GraphOverviewResponse,
  HealthResponse,
  MemoryListResponse,
  MemoryRecord,
  MemorySemanticSearchResponse,
  MemoryTitleEntry,
  MemoryTitlesResponse,
  NodeDetail,
  PlanListResponse,
  PlanRecord,
  ProjectListResponse,
  ProjectRecord,
  SessionDetailRecord,
  SessionListResponse,
  SessionRecordsResponse,
  SkillLinks,
  SkillListResponse,
  SkillRecord,
  SubgraphResponse,
  TaskDetailRecord,
  TaskListResponse,
  TaskTitleEntry,
  TaskTitlesResponse,
} from './types'

export const ACCESS_DENIED_EVENT = 'forgetful:access-denied'

/** Fired when the instance refuses a write because REST writes are disabled.
 *  The app lowers the write gate on this instead of replacing the screen. */
export const WRITE_DISABLED_EVENT = 'forgetful:write-disabled'

/** Exact refusal the server sends while REST_WRITES_ENABLED is false. */
export const WRITES_DISABLED_MESSAGE = 'Writes are disabled on this instance'

export interface AccessDeniedDetail {
  status: 401 | 403
}

export class ApiError extends Error {
  readonly status: number
  /** Parsed response body when the server sent JSON. */
  readonly body: unknown

  constructor(message: string, status: number, body?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.body = body
  }
}

/**
 * Whether a failure names `field` in its validation errors. The server sends
 * validation failures as a list of `{loc, msg}` objects under `error`, so a
 * field check has to read the locations rather than search the message text.
 */
export function errorNamesField(error: unknown, field: string): boolean {
  if (!(error instanceof ApiError)) return false
  const body = error.body as { error?: unknown; detail?: unknown } | null
  const entries = [body?.error, body?.detail]
  for (const entry of entries) {
    if (!Array.isArray(entry)) continue
    for (const item of entry) {
      if (item === null || typeof item !== 'object') continue
      const loc = (item as { loc?: unknown }).loc
      if (Array.isArray(loc) && loc.some((part) => String(part) === field)) return true
      if (typeof loc === 'string' && loc === field) return true
    }
  }
  return false
}

/** Whether the error is the instance refusing a write while REST writes are disabled. */
export function isWritesDisabledError(error: unknown): boolean {
  return (
    error instanceof ApiError && error.status === 403 && error.message === WRITES_DISABLED_MESSAGE
  )
}

/**
 * Whether a failed write is known not to have been applied. Only a 4xx
 * response proves that: the server understood the request and refused it. A
 * network failure, a 5xx, or a 2xx whose body could not be read leaves open
 * whether the write committed before the answer was lost.
 */
export function isDefinitiveWriteRefusal(error: unknown): boolean {
  return error instanceof ApiError && error.status >= 400 && error.status < 500
}

/** Whether the server refused a save because the record changed since it was read (409/412). */
export function isMemoryConflictError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false
  if (error.status === 409 || error.status === 412) return true
  const body = error.body as { error_code?: unknown } | null
  return body?.error_code === 'version_conflict' || body?.error_code === 'precondition_failed'
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}

export function deploymentPrefix(pathname: string): string {
  const clean = pathname.replace(/\/+$/, '')
  if (clean === '' || clean === '/') return ''
  const match = /^(.*)\/ui(?:\/index\.html)?$/.exec(clean)
  return match?.[1] ?? ''
}

export function appRoot(pathname = window.location.pathname): string {
  return deploymentPrefix(pathname)
}

export function apiRoot(pathname = window.location.pathname): string {
  return `${deploymentPrefix(pathname)}/api/v1`
}

type RequestMethod = 'GET' | 'POST' | 'PUT' | 'DELETE'

/** One FastAPI/Pydantic validation failure: `loc` names the field, `msg` says why. */
interface ValidationFailure {
  loc?: unknown
  msg?: unknown
}

function formatValidationError(error: unknown): string | null {
  if (typeof error === 'string') return error === '' ? null : error
  if (Array.isArray(error)) {
    const parts: string[] = []
    for (const item of error as ValidationFailure[]) {
      if (typeof item === 'string') {
        if (item !== '') parts.push(item)
        continue
      }
      if (item !== null && typeof item === 'object') {
        const loc = Array.isArray(item.loc) ? item.loc.map(String).join('.') : null
        const msg = typeof item.msg === 'string' ? item.msg : null
        if (loc && msg) parts.push(`${loc}: ${msg}`)
        else if (msg) parts.push(msg)
        else parts.push(JSON.stringify(item))
      }
    }
    return parts.length > 0 ? parts.join('; ') : null
  }
  return null
}

async function parseJsonResponse<T>(
  response: Response,
  options?: { suppressAccessDenied?: boolean },
): Promise<T> {
  if (!response.ok) {
    let message = `Request failed with status ${response.status}`
    let errorBody: unknown
    try {
      const body = (await response.json()) as { error?: unknown; detail?: unknown }
      errorBody = body
      const formatted = formatValidationError(body.error) ?? formatValidationError(body.detail)
      if (formatted !== null) message = formatted
    } catch {
      // Keep the status-based message when the body is not JSON.
    }
    if (response.status === 403 && message === WRITES_DISABLED_MESSAGE) {
      // The instance disabled REST writes. Lower the write gate instead of
      // replacing the app: the draft and the screen stay exactly as they were.
      window.dispatchEvent(new Event(WRITE_DISABLED_EVENT))
    } else if (
      !options?.suppressAccessDenied &&
      (response.status === 401 || response.status === 403)
    ) {
      window.dispatchEvent(
        new CustomEvent<AccessDeniedDetail>(ACCESS_DENIED_EVENT, {
          detail: { status: response.status },
        }),
      )
    }
    throw new ApiError(message, response.status, errorBody)
  }

  return (await response.json()) as T
}

async function requestJson<T>(
  method: RequestMethod,
  url: string,
  body: unknown,
  signal?: AbortSignal,
  options?: { suppressAccessDenied?: boolean },
): Promise<T> {
  const hasBody = body !== undefined
  const response = await fetch(url, {
    method,
    headers: hasBody
      ? { Accept: 'application/json', 'Content-Type': 'application/json' }
      : { Accept: 'application/json' },
    body: hasBody ? JSON.stringify(body) : undefined,
    signal,
  })
  return parseJsonResponse<T>(response, options)
}

async function getJson<T>(
  url: string,
  signal?: AbortSignal,
  options?: { suppressAccessDenied?: boolean },
): Promise<T> {
  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  })
  return parseJsonResponse<T>(response, options)
}

async function postJson<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  return parseJsonResponse<T>(response)
}

export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return getJson<HealthResponse>(`${appRoot()}/health`, signal)
}

export function getAuthInfo(signal?: AbortSignal): Promise<AuthInfoResponse> {
  return getJson<AuthInfoResponse>(`${apiRoot()}/auth/info`, signal)
}

/**
 * The UI obsolete modes (`all` / `only` / null) as the server
 * spells them on search/list requests: `only` travels as
 * `obsolete`, `all` as `all`, and the default (null) stays absent
 * so the historical not-obsolete request is byte-identical.
 */
export function obsoleteWireValue(
  mode: 'all' | 'only' | null | undefined,
): 'all' | 'obsolete' | null {
  if (mode === 'only') return 'obsolete'
  if (mode === 'all') return 'all'
  return null
}

export function listMemories(
  params: {
    limit: number
    offset: number
    projectId: number | null
    sortBy: 'updated_at' | 'importance' | 'title' | 'project_name'
    sortOrder: 'asc' | 'desc'
    importanceMin: number | null
    importanceMax: number | null
    q: string | null
    updatedFrom: string | null
    updatedTo: string | null
    includeObsolete?: boolean
    obsolete?: 'all' | 'only' | null
  },
  signal?: AbortSignal,
): Promise<MemoryListResponse> {
  const query = new URLSearchParams({
    limit: String(params.limit),
    offset: String(params.offset),
    sort_by: params.sortBy,
    sort_order: params.sortOrder,
  })
  if (params.projectId !== null) query.set('project_id', String(params.projectId))
  if (params.importanceMin !== null) query.set('importance_min', String(params.importanceMin))
  if (params.importanceMax !== null) query.set('importance_max', String(params.importanceMax))
  if (params.q !== null && params.q !== '') query.set('q', params.q)
  if (params.updatedFrom !== null) query.set('updated_from', params.updatedFrom)
  if (params.updatedTo !== null) query.set('updated_to', params.updatedTo)
  if (params.includeObsolete) query.set('include_obsolete', 'true')
  const wireObsolete = obsoleteWireValue(params.obsolete)
  if (wireObsolete) query.set('obsolete', wireObsolete)
  return getResourcePage<MemoryListResponse>(
    `${apiRoot()}/memories?${query.toString()}`,
    params.limit,
    params.offset,
    'memories',
    signal,
  )
}

/**
 * Number of primary results requested from semantic search.
 *
 * 10 is deliberately below the server maximum of 20. At the maximum the
 * server does not run its cross-encoder reranking and returns a null
 * `rerank_score` for every result, so widening this to 20 would remove the
 * relevance ordering the screen relies on.
 */
export const SEMANTIC_SEARCH_K = 10

export function searchMemoriesSemantic(
  query: string,
  signal?: AbortSignal,
  obsolete?: 'all' | 'only' | null,
): Promise<MemorySemanticSearchResponse> {
  // Deliberately no query_context in the body: HTTP callers must be able to
  // search by meaning alone (ScottRBK/forgetful#268). Do not add a placeholder.
  // The obsolete mode rides along only when the caller chose one, so the
  // default (not obsolete) request is byte-identical to the historical one.
  const wireObsolete = obsoleteWireValue(obsolete)
  return postJson<MemorySemanticSearchResponse>(
    `${apiRoot()}/memories/search`,
    { query, k: SEMANTIC_SEARCH_K, ...(wireObsolete ? { obsolete: wireObsolete } : {}) },
    signal,
  )
}

export function getMemory(memoryId: number, signal?: AbortSignal): Promise<MemoryRecord> {
  return getJson<MemoryRecord>(`${apiRoot()}/memories/${memoryId}`, signal)
}

function validatedTitleEntries<T extends { id: number; title: string }>(
  body: unknown,
  key: string,
): T[] {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error('The server returned a malformed title lookup response.')
  }
  const entries = (body as Record<string, unknown>)[key]
  if (!Array.isArray(entries)) {
    throw new Error('The server returned a malformed title lookup response.')
  }
  for (const entry of entries) {
    if (
      entry === null ||
      typeof entry !== 'object' ||
      typeof (entry as { id?: unknown }).id !== 'number' ||
      !Number.isSafeInteger((entry as { id: number }).id) ||
      typeof (entry as { title?: unknown }).title !== 'string'
    ) {
      throw new Error('The server returned a malformed title lookup response.')
    }
  }
  return entries as T[]
}

// Batched id-to-title lookups from the server draft. These are enhancements
// only: a server without them must not break the screen, so failures are
// reported to the caller for degradation and never raise the app-wide
// access-denied state. Callers send at most 100 ids per request.
export async function resolveMemoryTitles(
  ids: readonly number[],
  signal?: AbortSignal,
): Promise<MemoryTitlesResponse> {
  if (ids.length === 0) return { memories: [] }
  const body = await getJson<unknown>(
    queryPath(`${apiRoot()}/memories/resolve`, { ids: ids.join(',') }),
    signal,
    { suppressAccessDenied: true },
  )
  return { memories: validatedTitleEntries<MemoryTitleEntry>(body, 'memories') }
}

export async function resolveTaskTitles(
  ids: readonly number[],
  signal?: AbortSignal,
): Promise<TaskTitlesResponse> {
  if (ids.length === 0) return { tasks: [] }
  const body = await getJson<unknown>(
    queryPath(`${apiRoot()}/tasks/resolve`, { ids: ids.join(',') }),
    signal,
    { suppressAccessDenied: true },
  )
  return { tasks: validatedTitleEntries<TaskTitleEntry>(body, 'tasks') }
}

export async function resolveDocumentTitles(
  ids: readonly number[],
  signal?: AbortSignal,
): Promise<DocumentTitlesResponse> {
  if (ids.length === 0) return { documents: [] }
  const body = await getJson<unknown>(
    queryPath(`${apiRoot()}/documents/resolve`, { ids: ids.join(',') }),
    signal,
    { suppressAccessDenied: true },
  )
  return { documents: validatedTitleEntries<DocumentTitleEntry>(body, 'documents') }
}

export async function resolveFileTitles(
  ids: readonly number[],
  signal?: AbortSignal,
): Promise<FileTitlesResponse> {
  if (ids.length === 0) return { files: [] }
  const body = await getJson<unknown>(
    queryPath(`${apiRoot()}/files/resolve`, { ids: ids.join(',') }),
    signal,
    { suppressAccessDenied: true },
  )
  return { files: validatedTitleEntries<FileTitleEntry>(body, 'files') }
}

export async function resolveCodeArtifactTitles(
  ids: readonly number[],
  signal?: AbortSignal,
): Promise<CodeArtifactTitlesResponse> {
  if (ids.length === 0) return { code_artifacts: [] }
  const body = await getJson<unknown>(
    queryPath(`${apiRoot()}/code-artifacts/resolve`, { ids: ids.join(',') }),
    signal,
    { suppressAccessDenied: true },
  )
  return {
    code_artifacts: validatedTitleEntries<CodeArtifactTitleEntry>(body, 'code_artifacts'),
  }
}

export function getGraphOverview(
  params: {
    nodeTypes: GraphNodeType[]
    projectId: number | null
    limit: number
    offset: number
    /**
     * Memory links whose endpoints sit on different overview pages. On by
     * default, as the overview always requested it; the graph control
     * cluster can turn it off, which the shared URL records.
     */
    crossPageEdges?: boolean
    /** Opt-in compact projection (servers that know it answer one
     *  bounded whole-graph response; older servers ignore these
     *  params and answer paginated — callers must check meta). */
    projection?: 'compact'
    maxNodes?: number
    /**
     * Graph obsolete mode (UI spelling), sent as the `obsolete` query
     * parameter through `obsoleteWireValue`: `all` includes obsolete
     * memories alongside current ones, `only` travels as `obsolete`
     * and returns obsolete memories (with the neighbours the server
     * keeps for them). Absent means the default not-obsolete view,
     * which is also what a server that predates the parameter answers.
     */
    obsolete?: 'all' | 'only' | null
  },
  signal?: AbortSignal,
): Promise<GraphOverviewResponse> {
  return getJson<GraphOverviewResponse>(
    queryPath(`${apiRoot()}/graph`, {
      node_types: params.nodeTypes.join(','),
      project_id: params.projectId,
      limit: params.limit,
      offset: params.offset,
      sort_by: 'created_at',
      sort_order: 'asc',
      cross_page_edges: params.crossPageEdges === false ? 'false' : 'true',
      projection: params.projection,
      max_nodes: params.maxNodes,
      obsolete: obsoleteWireValue(params.obsolete),
    }),
    signal,
  )
}

export function getSubgraph(
  params: {
    nodeId: string
    depth: number
    maxNodes: number
    /** Graph obsolete mode (`obsolete` query parameter); absent is the default not-obsolete view. */
    obsolete?: 'all' | 'only' | null
  },
  signal?: AbortSignal,
): Promise<SubgraphResponse> {
  const query = new URLSearchParams({
    node_id: params.nodeId,
    depth: String(params.depth),
    max_nodes: String(params.maxNodes),
  })
  const wireObsolete = obsoleteWireValue(params.obsolete)
  if (wireObsolete) query.set('obsolete', wireObsolete)
  return getJson<SubgraphResponse>(`${apiRoot()}/graph/subgraph?${query.toString()}`, signal)
}

function queryPath(
  path: string,
  params: Record<string, string | number | null | undefined>,
): string {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== '') query.set(key, String(value))
  }
  const suffix = query.toString()
  return suffix ? `${path}?${suffix}` : path
}

export async function getCapabilities(signal?: AbortSignal): Promise<CapabilitySet> {
  const response = await getJson<{
    schema_version?: number
    capabilities?: Record<string, unknown>
  }>(`${appRoot()}/.well-known`, signal)
  const capabilities = response.capabilities ?? {}
  const asFlag = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null)
  return {
    schemaVersion: typeof response.schema_version === 'number' ? response.schema_version : 0,
    planning: asFlag(capabilities.planning),
    skills: asFlag(capabilities.skills),
    files: asFlag(capabilities.files),
    activityStream: asFlag(capabilities.activity_stream),
    sessions: asFlag(capabilities.sessions),
    restWrites: asFlag(capabilities.rest_writes),
  }
}

function getResourcePage<T>(
  url: string,
  limit: number,
  offset: number,
  arrayKey: string,
  signal?: AbortSignal,
): Promise<T> {
  return getJson<T>(url, signal).then((response) => {
    if (response === null || typeof response !== 'object' || Array.isArray(response)) {
      throw new Error('The server returned a malformed resource page.')
    }
    const record = response as Record<string, unknown>
    if (
      record.limit === null ||
      record.limit === undefined ||
      record.offset === null ||
      record.offset === undefined ||
      record.total === null ||
      record.total === undefined
    ) {
      throw new Error(
        'This resource needs Forgetful v0.8.0 pagination metadata (total, limit and offset). ' +
          'Update the backend; the UI will not render an incomplete page.',
      )
    }
    if (
      typeof record.limit !== 'number' ||
      !Number.isSafeInteger(record.limit) ||
      typeof record.offset !== 'number' ||
      !Number.isSafeInteger(record.offset) ||
      typeof record.total !== 'number' ||
      !Number.isSafeInteger(record.total) ||
      record.total < 0
    ) {
      throw new Error('The server returned invalid resource pagination metadata.')
    }
    if (record.limit !== limit || record.offset !== offset) {
      throw new Error('The server returned unexpected resource pagination metadata.')
    }
    const rows = record[arrayKey]
    if (!Array.isArray(rows)) {
      throw new Error(`The server returned a resource page without its ${arrayKey} array.`)
    }
    if (rows.length > limit) {
      throw new Error(`The server returned more rows than the requested ${limit}-row page limit.`)
    }
    for (const row of rows) {
      if (row === null || typeof row !== 'object' || Array.isArray(row)) {
        throw new Error(`The server returned a malformed ${arrayKey} row.`)
      }
      const id = (row as { id?: unknown }).id
      if (typeof id !== 'number' || !Number.isSafeInteger(id)) {
        throw new Error(`The server returned a malformed ${arrayKey} row.`)
      }
    }
    return response
  })
}

export function listProjects(
  params: {
    status: string | null
    repoName: string | null
    limit: number
    offset: number
  },
  signal?: AbortSignal,
): Promise<ProjectListResponse> {
  return getResourcePage<ProjectListResponse>(
    queryPath(`${apiRoot()}/projects`, {
      status: params.status,
      repo_name: params.repoName,
      limit: params.limit,
      offset: params.offset,
    }),
    params.limit,
    params.offset,
    'projects',
    signal,
  )
}

export function getProject(projectId: number, signal?: AbortSignal): Promise<ProjectRecord> {
  return getJson<ProjectRecord>(`${apiRoot()}/projects/${projectId}`, signal)
}

/**
 * The writable project fields, as carried on `ProjectRecord`: `name` is the
 * only required one. `memory_count`, `last_encoding_point`, and the
 * timestamps are server-maintained and are not sent.
 */
export interface ProjectCreateInput {
  name: string
  description?: string
  notes?: string
  project_type?: string
  status?: string
  repo_name?: string
}

export type ProjectWriteInput = Omit<ProjectCreateInput, 'name'> &
  Partial<Pick<ProjectCreateInput, 'name'>>

export type ProjectWriteResult = ProjectRecord & WriteWarnings

export function createProject(
  input: ProjectCreateInput,
  signal?: AbortSignal,
): Promise<ProjectWriteResult> {
  return requestJson<ProjectWriteResult>('POST', `${apiRoot()}/projects`, input, signal)
}

export function updateProject(
  projectId: number,
  input: ProjectWriteInput,
  signal?: AbortSignal,
): Promise<ProjectWriteResult> {
  return requestJson<ProjectWriteResult>('PUT', `${apiRoot()}/projects/${projectId}`, input, signal)
}

export function deleteProject(
  projectId: number,
  signal?: AbortSignal,
): Promise<{ success: boolean } & WriteWarnings> {
  return requestJson<{ success: boolean } & WriteWarnings>(
    'DELETE',
    `${apiRoot()}/projects/${projectId}`,
    undefined,
    signal,
  )
}

export function listPlans(
  params: {
    projectId: number | null
    status: string | null
    externalRef?: string | null
    limit: number
    offset: number
  },
  signal?: AbortSignal,
): Promise<PlanListResponse> {
  return getResourcePage<PlanListResponse>(
    queryPath(`${apiRoot()}/plans`, {
      project_id: params.projectId,
      status: params.status,
      external_ref: params.externalRef ?? null,
      limit: params.limit,
      offset: params.offset,
    }),
    params.limit,
    params.offset,
    'plans',
    signal,
  )
}

export interface PlanCreateInput {
  title: string
  project_id: number
  goal?: string
  context?: string
  status?: string
  source_repo?: string
  source_files?: string[]
  source_url?: string
  confidence?: number
  encoding_agent?: string
  encoding_version?: string
  agent_id?: string
  agent_version?: string
  agent_model?: string
}

export type PlanWriteInput = Omit<PlanCreateInput, 'project_id' | 'title'> &
  Partial<Pick<PlanCreateInput, 'title'>>

export type PlanWriteResult = PlanRecord & WriteWarnings

export function createPlan(input: PlanCreateInput, signal?: AbortSignal): Promise<PlanWriteResult> {
  return requestJson<PlanWriteResult>('POST', `${apiRoot()}/plans`, input, signal)
}

export function updatePlan(
  planId: number,
  input: PlanWriteInput,
  signal?: AbortSignal,
): Promise<PlanWriteResult> {
  return requestJson<PlanWriteResult>('PUT', `${apiRoot()}/plans/${planId}`, input, signal)
}

export function deletePlan(
  planId: number,
  signal?: AbortSignal,
): Promise<{ success: boolean } & WriteWarnings> {
  return requestJson<{ success: boolean } & WriteWarnings>(
    'DELETE',
    `${apiRoot()}/plans/${planId}`,
    undefined,
    signal,
  )
}

export function getPlan(planId: number, signal?: AbortSignal): Promise<PlanRecord> {
  return getJson<PlanRecord>(`${apiRoot()}/plans/${planId}`, signal)
}

export function listTasks(
  params: {
    planId: number
    state?: string | null
    priority?: string | null
    limit: number
    offset: number
  },
  signal?: AbortSignal,
): Promise<TaskListResponse> {
  return getResourcePage<TaskListResponse>(
    queryPath(`${apiRoot()}/tasks`, {
      plan_id: params.planId,
      state: params.state ?? null,
      priority: params.priority ?? null,
      limit: params.limit,
      offset: params.offset,
    }),
    params.limit,
    params.offset,
    'tasks',
    signal,
  )
}

export interface TaskCreateInput {
  title: string
  plan_id: number
  description?: string
  priority?: string
  assigned_agent?: string
  criteria?: { description: string }[]
  dependency_ids?: number[]
  source_repo?: string
  source_files?: string[]
  source_url?: string
  confidence?: number
  encoding_agent?: string
  encoding_version?: string
  agent_id?: string
  agent_version?: string
  agent_model?: string
}

export interface TaskWriteInput {
  title?: string
  description?: string
  priority?: string
  source_repo?: string
  source_files?: string[]
  source_url?: string
  confidence?: number
  encoding_agent?: string
  encoding_version?: string
  agent_id?: string
  agent_version?: string
  agent_model?: string
}

export type TaskWriteResult = TaskDetailRecord & WriteWarnings

export function createTask(input: TaskCreateInput, signal?: AbortSignal): Promise<TaskWriteResult> {
  return requestJson<TaskWriteResult>('POST', `${apiRoot()}/tasks`, input, signal)
}

export function updateTask(
  taskId: number,
  input: TaskWriteInput,
  signal?: AbortSignal,
): Promise<TaskWriteResult> {
  return requestJson<TaskWriteResult>('PUT', `${apiRoot()}/tasks/${taskId}`, input, signal)
}

export function deleteTask(
  taskId: number,
  signal?: AbortSignal,
): Promise<{ success: boolean } & WriteWarnings> {
  return requestJson<{ success: boolean } & WriteWarnings>(
    'DELETE',
    `${apiRoot()}/tasks/${taskId}`,
    undefined,
    signal,
  )
}

export type TaskTransitionResult = TaskDetailRecord & WriteWarnings

/** A state transition the server rejected because the record changed first. */
export class TaskConflictError extends ApiError {
  constructor(message: string) {
    super(message, 409)
    this.name = 'TaskConflictError'
  }
}

export async function transitionTask(
  taskId: number,
  state: string,
  version: number,
  signal?: AbortSignal,
): Promise<TaskTransitionResult> {
  try {
    return await requestJson<TaskTransitionResult>(
      'POST',
      `${apiRoot()}/tasks/${taskId}/transition`,
      { state, version },
      signal,
    )
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) {
      throw new TaskConflictError(error.message)
    }
    throw error
  }
}

export async function claimTask(
  taskId: number,
  agentId: string,
  version: number,
  signal?: AbortSignal,
): Promise<TaskTransitionResult> {
  try {
    return await requestJson<TaskTransitionResult>(
      'POST',
      `${apiRoot()}/tasks/${taskId}/claim`,
      { agent_id: agentId, version },
      signal,
    )
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) {
      throw new TaskConflictError(error.message)
    }
    throw error
  }
}

export interface TaskDependencyRecord {
  id: number
  task_id: number
  depends_on_task_id: number
  created_at?: string
}

export type TaskDependencyWriteResult = TaskDependencyRecord & WriteWarnings

export function addTaskDependency(
  taskId: number,
  dependsOnTaskId: number,
  signal?: AbortSignal,
): Promise<TaskDependencyWriteResult> {
  return requestJson<TaskDependencyWriteResult>(
    'POST',
    `${apiRoot()}/tasks/${taskId}/dependencies`,
    { depends_on_task_id: dependsOnTaskId },
    signal,
  )
}

export function removeTaskDependency(
  taskId: number,
  dependsOnTaskId: number,
  signal?: AbortSignal,
): Promise<{ success: boolean } & WriteWarnings> {
  return requestJson<{ success: boolean } & WriteWarnings>(
    'DELETE',
    `${apiRoot()}/tasks/${taskId}/dependencies/${dependsOnTaskId}`,
    undefined,
    signal,
  )
}

export function getTask(taskId: number, signal?: AbortSignal): Promise<TaskDetailRecord> {
  return getJson<TaskDetailRecord>(`${apiRoot()}/tasks/${taskId}`, signal)
}

export function listDocuments(
  params: {
    projectId: number | null
    documentType: string | null
    limit: number
    offset: number
  },
  signal?: AbortSignal,
): Promise<DocumentListResponse> {
  return getResourcePage<DocumentListResponse>(
    queryPath(`${apiRoot()}/documents`, {
      project_id: params.projectId,
      document_type: params.documentType,
      limit: params.limit,
      offset: params.offset,
    }),
    params.limit,
    params.offset,
    'documents',
    signal,
  )
}

export interface DocumentCreateInput {
  title: string
  description: string
  content: string
  document_type?: string
  filename?: string
  size_bytes?: number
  tags: string[]
  project_id?: number
  source_repo?: string
  source_files?: string[]
  source_url?: string
  confidence?: number
  encoding_agent?: string
  encoding_version?: string
  agent_id?: string
  agent_version?: string
  agent_model?: string
}

export type DocumentWriteInput = Omit<
  DocumentCreateInput,
  'title' | 'description' | 'content' | 'tags'
> &
  Partial<Pick<DocumentCreateInput, 'title' | 'description' | 'content' | 'tags'>>

export type DocumentWriteResult = DocumentRecord & WriteWarnings

export function createDocument(
  input: DocumentCreateInput,
  signal?: AbortSignal,
): Promise<DocumentWriteResult> {
  return requestJson<DocumentWriteResult>('POST', `${apiRoot()}/documents`, input, signal)
}

export function updateDocument(
  documentId: number,
  input: DocumentWriteInput,
  signal?: AbortSignal,
): Promise<DocumentWriteResult> {
  return requestJson<DocumentWriteResult>(
    'PUT',
    `${apiRoot()}/documents/${documentId}`,
    input,
    signal,
  )
}

export function deleteDocument(
  documentId: number,
  signal?: AbortSignal,
): Promise<{ success: boolean } & WriteWarnings> {
  return requestJson<{ success: boolean } & WriteWarnings>(
    'DELETE',
    `${apiRoot()}/documents/${documentId}`,
    undefined,
    signal,
  )
}

export function getDocument(documentId: number, signal?: AbortSignal): Promise<DocumentRecord> {
  return getJson<DocumentRecord>(`${apiRoot()}/documents/${documentId}`, signal)
}

export function listCodeArtifacts(
  params: {
    projectId: number | null
    language: string | null
    limit: number
    offset: number
  },
  signal?: AbortSignal,
): Promise<CodeArtifactListResponse> {
  return getResourcePage<CodeArtifactListResponse>(
    queryPath(`${apiRoot()}/code-artifacts`, {
      project_id: params.projectId,
      language: params.language,
      limit: params.limit,
      offset: params.offset,
    }),
    params.limit,
    params.offset,
    'code_artifacts',
    signal,
  )
}

export interface CodeArtifactCreateInput {
  title: string
  description: string
  code: string
  language: string
  tags: string[]
  project_id?: number
  source_repo?: string
  source_files?: string[]
  source_url?: string
  confidence?: number
  encoding_agent?: string
  encoding_version?: string
  agent_id?: string
  agent_version?: string
  agent_model?: string
}

export type CodeArtifactWriteInput = Omit<
  CodeArtifactCreateInput,
  'title' | 'description' | 'code' | 'language' | 'tags'
> &
  Partial<Pick<CodeArtifactCreateInput, 'title' | 'description' | 'code' | 'language' | 'tags'>>

export type CodeArtifactWriteResult = CodeArtifactRecord & WriteWarnings

export function createCodeArtifact(
  input: CodeArtifactCreateInput,
  signal?: AbortSignal,
): Promise<CodeArtifactWriteResult> {
  return requestJson<CodeArtifactWriteResult>('POST', `${apiRoot()}/code-artifacts`, input, signal)
}

export function updateCodeArtifact(
  artifactId: number,
  input: CodeArtifactWriteInput,
  signal?: AbortSignal,
): Promise<CodeArtifactWriteResult> {
  return requestJson<CodeArtifactWriteResult>(
    'PUT',
    `${apiRoot()}/code-artifacts/${artifactId}`,
    input,
    signal,
  )
}

export function deleteCodeArtifact(
  artifactId: number,
  signal?: AbortSignal,
): Promise<{ success: boolean } & WriteWarnings> {
  return requestJson<{ success: boolean } & WriteWarnings>(
    'DELETE',
    `${apiRoot()}/code-artifacts/${artifactId}`,
    undefined,
    signal,
  )
}

export function getCodeArtifact(
  artifactId: number,
  signal?: AbortSignal,
): Promise<CodeArtifactRecord> {
  return getJson<CodeArtifactRecord>(`${apiRoot()}/code-artifacts/${artifactId}`, signal)
}

export function listFiles(
  params: {
    projectId: number | null
    mimeType: string | null
    limit: number
    offset: number
  },
  signal?: AbortSignal,
): Promise<FileListResponse> {
  return getResourcePage<FileListResponse>(
    queryPath(`${apiRoot()}/files`, {
      project_id: params.projectId,
      mime_type: params.mimeType,
      limit: params.limit,
      offset: params.offset,
    }),
    params.limit,
    params.offset,
    'files',
    signal,
  )
}

export interface FileCreateInput {
  filename: string
  description: string
  data: string
  mime_type: string
  tags: string[]
  project_id?: number
  source_repo?: string
  source_files?: string[]
  source_url?: string
  confidence?: number
  encoding_agent?: string
  encoding_version?: string
  agent_id?: string
  agent_version?: string
  agent_model?: string
}

export type FileWriteInput = Omit<
  FileCreateInput,
  'filename' | 'description' | 'data' | 'mime_type' | 'tags'
> &
  Partial<Pick<FileCreateInput, 'filename' | 'description' | 'data' | 'mime_type' | 'tags'>>

export type FileWriteResult = FileRecord & WriteWarnings

export function createFile(input: FileCreateInput, signal?: AbortSignal): Promise<FileWriteResult> {
  return requestJson<FileWriteResult>('POST', `${apiRoot()}/files`, input, signal)
}

export function updateFile(
  fileId: number,
  input: FileWriteInput,
  signal?: AbortSignal,
): Promise<FileWriteResult> {
  return requestJson<FileWriteResult>('PUT', `${apiRoot()}/files/${fileId}`, input, signal)
}

export function deleteFile(
  fileId: number,
  signal?: AbortSignal,
): Promise<{ success: boolean } & WriteWarnings> {
  return requestJson<{ success: boolean } & WriteWarnings>(
    'DELETE',
    `${apiRoot()}/files/${fileId}`,
    undefined,
    signal,
  )
}

export function getFile(fileId: number, signal?: AbortSignal): Promise<FileRecord> {
  return getJson<FileRecord>(`${apiRoot()}/files/${fileId}`, signal)
}

export function listSkills(
  params: {
    projectId: number | null
    importanceThreshold: number | null
    limit: number
    offset: number
  },
  signal?: AbortSignal,
): Promise<SkillListResponse> {
  return getResourcePage<SkillListResponse>(
    queryPath(`${apiRoot()}/skills`, {
      project_id: params.projectId,
      importance_threshold: params.importanceThreshold,
      limit: params.limit,
      offset: params.offset,
    }),
    params.limit,
    params.offset,
    'skills',
    signal,
  )
}

export function getSkill(skillId: number, signal?: AbortSignal): Promise<SkillRecord> {
  return getJson<SkillRecord>(`${apiRoot()}/skills/${skillId}`, signal)
}

export function getSkillLinks(skillId: number, signal?: AbortSignal): Promise<SkillLinks> {
  return getJson<SkillLinks>(`${apiRoot()}/skills/${skillId}/links`, signal)
}

export function listSessions(
  params: { limit: number; offset: number },
  signal?: AbortSignal,
): Promise<SessionListResponse> {
  return getResourcePage<SessionListResponse>(
    queryPath(`${apiRoot()}/sessions`, {
      limit: params.limit,
      offset: params.offset,
    }),
    params.limit,
    params.offset,
    'sessions',
    signal,
  )
}

export function getSession(sessionId: number, signal?: AbortSignal): Promise<SessionDetailRecord> {
  return getJson<SessionDetailRecord>(`${apiRoot()}/sessions/${sessionId}`, signal)
}

export function listSessionRecords(
  sessionId: number,
  params: { limit: number; cursor?: string | null },
  signal?: AbortSignal,
): Promise<SessionRecordsResponse> {
  return getJson<SessionRecordsResponse>(
    queryPath(`${apiRoot()}/sessions/${sessionId}/records`, {
      limit: params.limit,
      cursor: params.cursor ?? null,
    }),
    signal,
  )
}

/**
 * The session update contract is strict (extra keys rejected): the whole
 * `info` object (sessionId/cwd required by the server validator) plus
 * `project_ids`, and nothing else. Callers send back the info they read
 * with only the changed field altered, so everything else is preserved.
 */
export interface SessionUpdateInput {
  info: Record<string, unknown>
  project_ids: number[]
}

export function updateSession(
  sessionId: number,
  input: SessionUpdateInput,
  signal?: AbortSignal,
): Promise<SessionDetailRecord> {
  return requestJson<SessionDetailRecord>(
    'PUT',
    `${apiRoot()}/sessions/${sessionId}`,
    input,
    signal,
  )
}

/** Delete answers 204 with no body; errors still parse through the shared path. */
export async function deleteSession(
  sessionId: number,
  signal?: AbortSignal,
): Promise<{ success: true }> {
  const response = await fetch(`${apiRoot()}/sessions/${sessionId}`, {
    method: 'DELETE',
    headers: { Accept: 'application/json' },
    signal,
  })
  if (!response.ok) return parseJsonResponse<{ success: true }>(response)
  return { success: true }
}

/**
 * The writable skill fields from the server's SkillCreate model: name,
 * description, and content are required; the rest are optional, and
 * importance (1-10, default 7) and project_id are accepted on create.
 */
export interface SkillCreateInput {
  name: string
  description: string
  content: string
  license?: string
  compatibility?: string
  allowed_tools?: string[]
  metadata?: Record<string, unknown>
  tags?: string[]
  importance?: number
  project_id?: number
}

export type SkillWriteInput = Omit<SkillCreateInput, 'name' | 'description' | 'content'> &
  Partial<Pick<SkillCreateInput, 'name' | 'description' | 'content'>>

export type SkillWriteResult = SkillRecord & WriteWarnings

export function createSkill(
  input: SkillCreateInput,
  signal?: AbortSignal,
): Promise<SkillWriteResult> {
  return requestJson<SkillWriteResult>('POST', `${apiRoot()}/skills`, input, signal)
}

export function updateSkill(
  skillId: number,
  input: SkillWriteInput,
  signal?: AbortSignal,
): Promise<SkillWriteResult> {
  return requestJson<SkillWriteResult>('PUT', `${apiRoot()}/skills/${skillId}`, input, signal)
}

export interface SkillImportInput {
  skill_md: string
  project_id?: number
  importance?: number
}

export function importSkill(
  input: SkillImportInput,
  signal?: AbortSignal,
): Promise<SkillWriteResult> {
  return requestJson<SkillWriteResult>('POST', `${apiRoot()}/skills/import`, input, signal)
}

export function exportSkill(skillId: number, signal?: AbortSignal): Promise<{ skill_md: string }> {
  return getJson<{ skill_md: string }>(`${apiRoot()}/skills/${skillId}/export`, signal)
}

export function deleteSkill(
  skillId: number,
  signal?: AbortSignal,
): Promise<{ success: boolean } & WriteWarnings> {
  return requestJson<{ success: boolean } & WriteWarnings>(
    'DELETE',
    `${apiRoot()}/skills/${skillId}`,
    undefined,
    signal,
  )
}

export function listEntities(
  params: { entityType: string | null; limit: number; offset: number; q: string | null },
  signal?: AbortSignal,
): Promise<EntityListResponse> {
  return getResourcePage<EntityListResponse>(
    queryPath(`${apiRoot()}/entities`, {
      entity_type: params.entityType,
      limit: params.limit,
      offset: params.offset,
      q: params.q,
    }),
    params.limit,
    params.offset,
    'entities',
    signal,
  )
}

export function getEntity(entityId: number, signal?: AbortSignal): Promise<EntityRecord> {
  return getJson<EntityRecord>(`${apiRoot()}/entities/${entityId}`, signal)
}

export function getEntityMemories(
  entityId: number,
  signal?: AbortSignal,
): Promise<EntityMemoriesResponse> {
  return getJson<EntityMemoriesResponse>(`${apiRoot()}/entities/${entityId}/memories`, signal)
}

export function getEntityRelationships(
  entityId: number,
  signal?: AbortSignal,
): Promise<EntityRelationshipsResponse> {
  return getJson<EntityRelationshipsResponse>(
    `${apiRoot()}/entities/${entityId}/relationships`,
    signal,
  )
}

/**
 * The writable entity fields from the server's EntityCreate model: name and
 * entity_type are required (custom_type is required when the type is
 * Other); the rest are optional.
 */
export interface EntityCreateInput {
  name: string
  entity_type: string
  custom_type?: string
  notes?: string
  tags?: string[]
  aka?: string[]
  project_ids?: number[]
  source_repo?: string
  source_files?: string[]
  source_url?: string
  confidence?: number
  encoding_agent?: string
  encoding_version?: string
  agent_id?: string
  agent_version?: string
  agent_model?: string
}

export type EntityWriteInput = Omit<EntityCreateInput, 'name' | 'entity_type'> &
  Partial<Pick<EntityCreateInput, 'name' | 'entity_type'>>

export type EntityWriteResult = EntityRecord & WriteWarnings

export function createEntity(
  input: EntityCreateInput,
  signal?: AbortSignal,
): Promise<EntityWriteResult> {
  return requestJson<EntityWriteResult>('POST', `${apiRoot()}/entities`, input, signal)
}

export function updateEntity(
  entityId: number,
  input: EntityWriteInput,
  signal?: AbortSignal,
): Promise<EntityWriteResult> {
  return requestJson<EntityWriteResult>('PUT', `${apiRoot()}/entities/${entityId}`, input, signal)
}

export function deleteEntity(
  entityId: number,
  signal?: AbortSignal,
): Promise<{ success: boolean } & WriteWarnings> {
  return requestJson<{ success: boolean } & WriteWarnings>(
    'DELETE',
    `${apiRoot()}/entities/${entityId}`,
    undefined,
    signal,
  )
}

export function linkEntityToMemory(
  entityId: number,
  memoryId: number,
  signal?: AbortSignal,
): Promise<{ success: boolean }> {
  return requestJson<{ success: boolean }>(
    'POST',
    `${apiRoot()}/entities/${entityId}/memories`,
    { memory_id: memoryId },
    signal,
  )
}

export function unlinkEntityFromMemory(
  entityId: number,
  memoryId: number,
  signal?: AbortSignal,
): Promise<{ success: boolean }> {
  return requestJson<{ success: boolean }>(
    'DELETE',
    `${apiRoot()}/entities/${entityId}/memories/${memoryId}`,
    undefined,
    signal,
  )
}

export interface EntityRelationshipCreateInput {
  target_entity_id: number
  relationship_type: string
  strength?: number
  confidence?: number
  metadata?: Record<string, unknown>
}

export interface EntityRelationshipUpdateInput {
  relationship_type?: string
  strength?: number
  confidence?: number
  metadata?: Record<string, unknown>
}

export type EntityRelationshipWriteResult = EntityRelationshipRecord & WriteWarnings

export function createEntityRelationship(
  entityId: number,
  input: EntityRelationshipCreateInput,
  signal?: AbortSignal,
): Promise<EntityRelationshipWriteResult> {
  return requestJson<EntityRelationshipWriteResult>(
    'POST',
    `${apiRoot()}/entities/${entityId}/relationships`,
    input,
    signal,
  )
}

export function updateEntityRelationship(
  relationshipId: number,
  input: EntityRelationshipUpdateInput,
  signal?: AbortSignal,
): Promise<EntityRelationshipWriteResult> {
  return requestJson<EntityRelationshipWriteResult>(
    'PUT',
    `${apiRoot()}/entities/relationships/${relationshipId}`,
    input,
    signal,
  )
}

export function deleteEntityRelationship(
  relationshipId: number,
  signal?: AbortSignal,
): Promise<{ success: boolean } & WriteWarnings> {
  return requestJson<{ success: boolean } & WriteWarnings>(
    'DELETE',
    `${apiRoot()}/entities/relationships/${relationshipId}`,
    undefined,
    signal,
  )
}

export function listActivity(
  params: {
    limit: number
    offset: number
    entityType?: string | null
    action?: string | null
  },
  signal?: AbortSignal,
): Promise<ActivityListResponse> {
  return getJson<ActivityListResponse>(
    queryPath(`${apiRoot()}/activity`, {
      limit: params.limit,
      offset: params.offset,
      entity_type: params.entityType ?? null,
      action: params.action ?? null,
    }),
    signal,
  )
}

export function activityStreamUrl(params?: { entityType?: string; action?: string }): string {
  return queryPath(`${apiRoot()}/activity/stream`, {
    entity_type: params?.entityType ?? null,
    action: params?.action ?? null,
  })
}

const detailPaths: Record<GraphNodeType, string> = {
  memory: 'memories',
  entity: 'entities',
  project: 'projects',
  document: 'documents',
  code_artifact: 'code-artifacts',
  file: 'files',
  skill: 'skills',
  plan: 'plans',
  task: 'tasks',
}

export function getNodeDetail(
  type: GraphNodeType,
  id: number,
  signal?: AbortSignal,
): Promise<NodeDetail> {
  return getJson<NodeDetail>(`${apiRoot()}/${detailPaths[type]}/${id}`, signal)
}

// Writes. These are only called from the write-mode UI, which the server
// capability gates and this browser can opt out of. A fresh browser has not
// opted out, so it gets the controls when the instance advertises rest_writes.

export interface MemoryWriteInput {
  title?: string
  content?: string
  context?: string
  keywords?: string[]
  tags?: string[]
  importance?: number
  project_ids?: number[]
  code_artifact_ids?: number[]
  document_ids?: number[]
  file_ids?: number[]
  skill_ids?: number[]
  source_repo?: string
  source_files?: string[]
  source_url?: string
  confidence?: number
  encoding_agent?: string
  encoding_version?: string
  agent_id?: string
  agent_version?: string
  agent_model?: string
}

/**
 * The whole create body the server accepts. Title, content, context, keywords
 * and tags are required by the server validator, so they are always sent (an
 * empty context or an empty list validates; a missing field does not). Every
 * other field is optional and is omitted when empty rather than sent blank.
 */
export interface MemoryCreateInput {
  title: string
  content: string
  context: string
  keywords: string[]
  tags: string[]
  importance?: number
  project_ids?: number[]
  code_artifact_ids?: number[]
  document_ids?: number[]
  file_ids?: number[]
  skill_ids?: number[]
  source_repo?: string
  source_files?: string[]
  source_url?: string
  confidence?: number
  encoding_agent?: string
  encoding_version?: string
  agent_id?: string
  agent_version?: string
  agent_model?: string
}

/** The lightweight create answer: identity and associations, not the full record. */
export interface MemoryCreateResult extends WriteWarnings {
  id: number
  title: string
  linked_memory_ids?: number[]
  project_ids?: number[]
  code_artifact_ids?: number[]
  document_ids?: number[]
  file_ids?: number[]
  skill_ids?: number[]
  link_outcomes?: MemoryLinkOutcome[]
}

/** One advisory warning on a saved write. The server persists first: warnings never block. */
export interface PluginWarning {
  outcome: string
  message: string
  code?: string | null
}

/** One link outcome when a link plugin ran: created, rejected, skipped, removed or noop. */
export interface MemoryLinkOutcome {
  target_id: number
  status: string
}

interface WriteWarnings {
  plugin_warnings?: PluginWarning[]
}

export type MemoryWriteResult = MemoryRecord & WriteWarnings

export function createMemory(
  input: MemoryCreateInput,
  signal?: AbortSignal,
): Promise<MemoryCreateResult> {
  return requestJson<MemoryCreateResult>('POST', `${apiRoot()}/memories`, input, signal)
}

export function updateMemory(
  memoryId: number,
  input: MemoryWriteInput,
  signal?: AbortSignal,
): Promise<MemoryWriteResult> {
  return requestJson<MemoryWriteResult>('PUT', `${apiRoot()}/memories/${memoryId}`, input, signal)
}

export interface ObsoleteInput {
  reason: string
  superseded_by: number | null
}

export function markMemoryObsolete(
  memoryId: number,
  input: ObsoleteInput,
  signal?: AbortSignal,
): Promise<{ success: boolean } & WriteWarnings> {
  return requestJson<{ success: boolean } & WriteWarnings>(
    'DELETE',
    `${apiRoot()}/memories/${memoryId}`,
    input,
    signal,
  )
}

export function restoreMemory(
  memoryId: number,
  signal?: AbortSignal,
): Promise<{ success: boolean } & WriteWarnings> {
  return requestJson<{ success: boolean } & WriteWarnings>(
    'POST',
    `${apiRoot()}/memories/${memoryId}/restore`,
    undefined,
    signal,
  )
}

export type LinkResult = {
  linked_ids: number[]
  link_outcomes?: MemoryLinkOutcome[]
} & WriteWarnings

export function linkMemories(
  memoryId: number,
  relatedIds: number[],
  signal?: AbortSignal,
): Promise<LinkResult> {
  return requestJson<LinkResult>(
    'POST',
    `${apiRoot()}/memories/${memoryId}/links`,
    { related_ids: relatedIds },
    signal,
  )
}

export function unlinkMemory(
  memoryId: number,
  targetId: number,
  signal?: AbortSignal,
): Promise<{ success: boolean } & WriteWarnings> {
  return requestJson<{ success: boolean } & WriteWarnings>(
    'DELETE',
    `${apiRoot()}/memories/${memoryId}/links/${targetId}`,
    undefined,
    signal,
  )
}
