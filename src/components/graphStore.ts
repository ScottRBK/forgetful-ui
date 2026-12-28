import type { LinkObject, NodeObject } from 'react-force-graph-2d'
import type { GraphNodeRecord, SubgraphEdge } from '../api/types'

export interface GraphNode extends NodeObject {
  id: string
  type: string
  label: string
  importance: number
}

export interface GraphLink extends LinkObject {
  id: string
  type: string
  data?: Record<string, unknown> | null
  source?: string | GraphNode
  target?: string | GraphNode
}

export interface GraphStore {
  nodes: GraphNode[]
  links: GraphLink[]
  nodeById: Map<string, GraphNode>
  linkById: Map<string, GraphLink>
}

export function createGraphStore(): GraphStore {
  return { nodes: [], links: [], nodeById: new Map(), linkById: new Map() }
}

export function endpointId(value: unknown): string | null {
  if (typeof value === 'string' || typeof value === 'number') return String(value)
  if (value && typeof value === 'object' && 'id' in value) {
    const id = (value as { id?: unknown }).id
    return typeof id === 'string' || typeof id === 'number' ? String(id) : null
  }
  return null
}

function importanceFrom(node: GraphNodeRecord): number {
  const value = node.data.importance
  return typeof value === 'number' && Number.isFinite(value) ? value : 5
}

/**
 * Arrival seed: beside a linked neighbour already in the store
 * when one exists, else a deterministic ring around the centre.
 */
export function seedPositionFor(
  id: string,
  edges: readonly SubgraphEdge[],
  byId: ReadonlyMap<string, GraphNode>,
): { x: number; y: number } {
  let hash = 0
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) >>> 0
  const angle = ((hash % 360) * Math.PI) / 180
  for (const edge of edges) {
    const source = endpointId(edge.source)
    const target = endpointId(edge.target)
    const neighbourId = source === id ? target : target === id ? source : null
    if (neighbourId === null) continue
    const neighbour = byId.get(neighbourId)
    if (neighbour && typeof neighbour.x === 'number' && typeof neighbour.y === 'number') {
      const distance = 36 + (hash % 4) * 14
      return {
        x: neighbour.x + Math.cos(angle) * distance,
        y: neighbour.y + Math.sin(angle) * distance,
      }
    }
  }
  const radius = 60 + (hash % 5) * 30
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius }
}

export interface SyncGraphResult {
  /** Edges not drawn because an endpoint is outside the node set. */
  skippedEdges: number
  /** Node ids created by this sync (worker refinement targets). */
  addedIds: string[]
}

/**
 * Identity-preserving merge of one delivered node/edge set into
 * the store: existing node objects keep identity and coordinates
 * (fields update in place), new nodes append, absent nodes and
 * links are removed. Invariant: a stored link's endpoints are
 * always the live node objects - the server emits cross-page
 * edges whose other endpoint arrives on a later page (or sits
 * outside this view), and carrying a bare id string into the
 * simulation crashes its tick. Such edges are skipped here and
 * counted instead of drawn.
 */
export function syncGraphStore(
  store: GraphStore,
  nodes: readonly GraphNodeRecord[],
  edges: readonly SubgraphEdge[],
): SyncGraphResult {
  const addedIds: string[] = []
  const incoming = new Set<string>()
  for (const node of nodes) {
    incoming.add(node.id)
    const existing = store.nodeById.get(node.id)
    if (existing) {
      existing.label = node.label
      existing.type = node.type
      existing.importance = importanceFrom(node)
      continue
    }
    const seed = seedPositionFor(node.id, edges, store.nodeById)
    const created: GraphNode = {
      ...node,
      id: node.id,
      label: node.label,
      type: node.type,
      importance: importanceFrom(node),
      x: seed.x,
      y: seed.y,
    }
    store.nodes.push(created)
    store.nodeById.set(node.id, created)
    addedIds.push(node.id)
  }
  for (let i = store.nodes.length - 1; i >= 0; i -= 1) {
    const current = store.nodes[i]
    if (!current) continue
    const id = String(current.id)
    if (!incoming.has(id)) {
      store.nodeById.delete(id)
      store.nodes.splice(i, 1)
    }
  }
  const incomingLinks = new Set<string>()
  let skippedEdges = 0
  for (const edge of edges) {
    incomingLinks.add(edge.id)
    const sourceId = endpointId(edge.source)
    const targetId = endpointId(edge.target)
    const sourceNode = sourceId !== null ? store.nodeById.get(sourceId) : undefined
    const targetNode = targetId !== null ? store.nodeById.get(targetId) : undefined
    if (!sourceNode || !targetNode) {
      skippedEdges += 1
      const stale = store.linkById.get(edge.id)
      if (stale) {
        store.linkById.delete(edge.id)
        const staleIndex = store.links.indexOf(stale)
        if (staleIndex >= 0) store.links.splice(staleIndex, 1)
      }
      continue
    }
    const existing = store.linkById.get(edge.id)
    if (existing) {
      existing.type = edge.type
      existing.source = sourceNode
      existing.target = targetNode
      continue
    }
    const created: GraphLink = {
      id: edge.id,
      type: edge.type,
      data: edge.data ?? null,
      source: sourceNode,
      target: targetNode,
    }
    store.links.push(created)
    store.linkById.set(edge.id, created)
  }
  for (let i = store.links.length - 1; i >= 0; i -= 1) {
    const current = store.links[i]
    if (!current) continue
    const id = String(current.id)
    if (!incomingLinks.has(id)) {
      store.linkById.delete(id)
      store.links.splice(i, 1)
    }
  }
  return { skippedEdges, addedIds }
}
