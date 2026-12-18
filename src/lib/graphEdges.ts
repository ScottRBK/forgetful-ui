// The server emits typed edges and may add kinds without a client release, so
// the client maps every edge type onto one of a small set of visual groups and
// keeps a default for anything it does not recognise.
export type EdgeGroupId =
  | 'memory-link'
  | 'entity-relationship'
  | 'reference'
  | 'project-membership'
  | 'plan-task'
  | 'other'

export interface EdgeGroupStyle {
  id: EdgeGroupId
  label: string
  summary: string
  /** Stroke colour on the dark canvas. */
  color: string
  /** Equivalent colour for swatches on the light chrome. */
  chromeColor: string
  width: number
  dash: readonly number[] | null
}

export const EDGE_GROUP_ORDER: EdgeGroupId[] = [
  'memory-link',
  'entity-relationship',
  'reference',
  'project-membership',
  'plan-task',
  'other',
]

export const EDGE_GROUP_STYLES: Record<EdgeGroupId, EdgeGroupStyle> = {
  'memory-link': {
    id: 'memory-link',
    label: 'Memory link',
    summary: 'A stored link between two memories.',
    color: '#5eead4',
    chromeColor: '#0f766e',
    width: 1.4,
    dash: null,
  },
  'entity-relationship': {
    id: 'entity-relationship',
    label: 'Entity relationship',
    summary: 'A typed relationship between two entities. Its subtype is shown on hover.',
    color: '#d2691e',
    chromeColor: '#a55a2a',
    width: 1.2,
    dash: [7, 4],
  },
  reference: {
    id: 'reference',
    label: 'Reference',
    summary: 'A memory, entity or skill pointing at a document, file, code artifact or skill.',
    color: '#b07ee8',
    chromeColor: '#6d4fa1',
    width: 1,
    dash: [2, 3],
  },
  'project-membership': {
    id: 'project-membership',
    label: 'Project membership',
    summary: 'A record belonging to a project.',
    color: '#c8d9f2',
    chromeColor: '#2f5d8f',
    width: 0.9,
    dash: null,
  },
  'plan-task': {
    id: 'plan-task',
    label: 'Plan task',
    summary: 'A task inside a plan.',
    color: '#e879f9',
    chromeColor: '#a21caf',
    width: 1,
    dash: null,
  },
  other: {
    id: 'other',
    label: 'Other',
    summary: 'An edge type this client does not recognise yet.',
    color: '#9aadb8',
    chromeColor: '#66747f',
    width: 0.9,
    dash: [1, 3],
  },
}

// Every type the server's graph metadata counts. A type missing here still
// renders, through the default group.
export const EDGE_GROUP_TYPES: Record<EdgeGroupId, readonly string[]> = {
  'memory-link': ['memory_link'],
  'entity-relationship': ['entity_relationship'],
  reference: [
    'entity_memory',
    'entity_file',
    'memory_document',
    'memory_code_artifact',
    'memory_file',
    'memory_skill',
    'skill_file',
    'skill_code_artifact',
    'skill_document',
  ],
  'project-membership': [
    'memory_project',
    'entity_project',
    'document_project',
    'code_artifact_project',
    'file_project',
    'skill_project',
    'plan_project',
  ],
  'plan-task': ['plan_task'],
  other: [],
}

// A Map rather than an object literal: an edge type such as `__proto__` must
// fall to the default group instead of reaching Object.prototype.
const EDGE_GROUP_BY_TYPE = new Map<string, EdgeGroupId>(
  EDGE_GROUP_ORDER.flatMap((group) =>
    EDGE_GROUP_TYPES[group].map((type) => [type, group] as const),
  ),
)

export function edgeGroupFor(type: string): EdgeGroupId {
  return EDGE_GROUP_BY_TYPE.get(type) ?? 'other'
}

export function edgeGroupStyleFor(type: string): EdgeGroupStyle {
  return EDGE_GROUP_STYLES[edgeGroupFor(type)]
}

/**
 * Dash segments for the canvas at the current zoom. Widths are world units
 * and scale with the camera, but the library applies the dash pattern in
 * screen space, so dividing by the zoom keeps each group's dash treatment
 * the same on screen at every zoom instead of shrinking to solid when
 * zoomed out. A non-positive zoom reads as 1.
 */
export function scaledDash(dash: readonly number[] | null, zoom: number): number[] | null {
  if (dash === null) return null
  const k = zoom > 0 ? zoom : 1
  return dash.map((segment) => segment / k)
}

/** Groups present in a set of edges, in legend order. */
export function edgeGroupsInUse(edges: readonly { type: string }[]): EdgeGroupId[] {
  const used = new Set<EdgeGroupId>()
  for (const edge of edges) used.add(edgeGroupFor(edge.type))
  return EDGE_GROUP_ORDER.filter((group) => used.has(group))
}

export function normalizeHiddenEdgeGroups(values: readonly string[]): EdgeGroupId[] {
  const hidden = new Set<string>(values)
  return EDGE_GROUP_ORDER.filter((group) => hidden.has(group))
}

export interface GraphEdgeLike {
  type: string
  data?: Record<string, unknown> | null
}

/** The entity relationship subtype, when the edge carries one. */
export function edgeRelationshipSubtype(edge: GraphEdgeLike): string | null {
  const value = edge.data?.relationship_type
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

/** Distinct relationship subtypes among entity relationship edges, sorted. */
export function entityRelationshipSubtypes(edges: readonly GraphEdgeLike[]): string[] {
  const subtypes = new Set<string>()
  for (const edge of edges) {
    if (edgeGroupFor(edge.type) !== 'entity-relationship') continue
    const subtype = edgeRelationshipSubtype(edge)
    if (subtype !== null) subtypes.add(subtype)
  }
  return Array.from(subtypes).sort((left, right) => left.localeCompare(right))
}
