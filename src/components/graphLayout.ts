import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation } from 'd3-force-3d'

export interface LayoutNodeInput {
  id: string
  x?: number
  y?: number
  /** Project cluster key (project node id); gravity pulls members together. */
  projectId?: string
  /** Pinned nodes keep their coordinates; free nodes start at x/y and move. */
  pinned?: boolean
}

export interface LayoutLinkInput {
  source: string
  target: string
}

interface SimNode {
  [key: string]: unknown
  id: string
  x?: number
  y?: number
  fx?: number
  fy?: number
  projectId?: string
}

/** Weak per-project centroid attraction: keeps each project's
 * neighbourhood distinct (and.gaps between projects) even when
 * cross-project links interleave the clusters. */
export const PROJECT_GRAVITY_STRENGTH = 0.05

export function projectGravityForce(strength = PROJECT_GRAVITY_STRENGTH) {
  let simNodes: SimNode[] = []
  const force = (alpha: number) => {
    const centres = new Map<string, { x: number; y: number; n: number }>()
    for (const node of simNodes) {
      if (!node.projectId) continue
      const c = centres.get(node.projectId) ?? { x: 0, y: 0, n: 0 }
      c.x += node.x ?? 0
      c.y += node.y ?? 0
      c.n += 1
      centres.set(node.projectId, c)
    }
    const hubByProject = new Map<string, SimNode>()
    for (const node of simNodes) {
      if (node.projectId && node.projectId === node.id) hubByProject.set(node.id, node)
    }
    for (const node of simNodes) {
      if (!node.projectId || typeof node.x !== 'number' || typeof node.y !== 'number') continue
      const hub = hubByProject.get(node.projectId)
      const c = centres.get(node.projectId)
      const tx = hub && typeof hub.x === 'number' ? hub.x : c ? c.x / c.n : null
      const ty = hub && typeof hub.y === 'number' ? hub.y : c ? c.y / c.n : null
      if (tx === null || ty === null) continue
      node.vx = Number(node.vx ?? 0) + (tx - node.x) * strength * alpha
      node.vy = Number(node.vy ?? 0) + (ty - node.y) * strength * alpha
    }
  }
  force.initialize = (nodes: SimNode[]) => {
    simNodes = nodes
  }
  return force
}

/**
 * Weak ring anchors for project hubs: each hub is pulled toward its
 * own point on a circle sized to the corpus, so neighbourhoods sit
 * in distinct sectors with visible gaps instead of one central
 * blob. Members follow via the gravity term above.
 */
export const PROJECT_RING_STRENGTH = 0.05

export function projectRingForce(strength = PROJECT_RING_STRENGTH) {
  let simNodes: SimNode[] = []
  const force = (alpha: number) => {
    const hubs = simNodes.filter((n) => n.projectId && n.projectId === n.id)
    if (hubs.length === 0) return
    const radius = Math.max(260, Math.sqrt(simNodes.length) * 22)
    hubs.forEach((node, index) => {
      if (typeof node.x !== 'number' || typeof node.y !== 'number') return
      const angle = (index / hubs.length) * Math.PI * 2
      const ax = Math.cos(angle) * radius
      const ay = Math.sin(angle) * radius
      node.vx = Number(node.vx ?? 0) + (ax - node.x) * strength * alpha
      node.vy = Number(node.vy ?? 0) + (ay - node.y) * strength * alpha
    })
  }
  force.initialize = (nodes: SimNode[]) => {
    simNodes = nodes
  }
  return force
}

/**
 * Force layout computed outside the render loop: existing nodes
 * arrive pinned at their current coordinates and stay there;
 * only newly arrived nodes move, settling beside the neighbours
 * they link to. Runs identically in the layout worker and, where
 * Worker is unavailable (jsdom), synchronously on this thread.
 */
export function computeLayoutPositions(
  nodes: readonly LayoutNodeInput[],
  links: readonly LayoutLinkInput[],
  ticks = 140,
): Map<string, { x: number; y: number }> {
  const simNodes: SimNode[] = nodes.map((node) => ({
    id: node.id,
    projectId: node.projectId,
    x: node.x,
    y: node.y,
    fx: node.pinned && typeof node.x === 'number' ? node.x : undefined,
    fy: node.pinned && typeof node.y === 'number' ? node.y : undefined,
  }))
  const byId = new Map(simNodes.map((node) => [node.id, node]))
  const simLinks = links
    .map((link) => ({
      source: byId.get(link.source),
      target: byId.get(link.target),
    }))
    .filter(
      (link): link is { source: SimNode; target: SimNode } =>
        link.source !== undefined && link.target !== undefined,
    )
  const sim = forceSimulation<SimNode>(simNodes).stop()
  sim
    .force(
      'link',
      forceLink<SimNode, { source: SimNode; target: SimNode }>(simLinks)
        .id((node) => node.id)
        .distance(190)
        .strength(0.6),
    )
    .force('charge', forceManyBody<SimNode>().strength(-160))
    .force('center', forceCenter<SimNode>(0, 0))
    .force('collide', forceCollide<SimNode>().radius(13))
    .force('projectGravity', projectGravityForce())
    .force('projectRing', projectRingForce())
  for (let i = 0; i < ticks; i += 1) sim.tick()
  const positions = new Map<string, { x: number; y: number }>()
  for (const node of simNodes) {
    positions.set(node.id, { x: node.x ?? 0, y: node.y ?? 0 })
  }
  return positions
}

export interface GraphBounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

/** Bounds over positioned nodes, or null when nothing is placed yet. */
export function graphBounds(nodes: readonly { x?: number; y?: number }[]): GraphBounds | null {
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  let placed = false
  for (const node of nodes) {
    if (typeof node.x !== 'number' || typeof node.y !== 'number') continue
    placed = true
    if (node.x < minX) minX = node.x
    if (node.x > maxX) maxX = node.x
    if (node.y < minY) minY = node.y
    if (node.y > maxY) maxY = node.y
  }
  return placed ? { minX, minY, maxX, maxY } : null
}

/**
 * True when the graph bounds spill outside the visible world rect
 * (shrunk by pad on every side). The incremental camera uses this
 * to widen the view only — never to zoom back in — as a growing
 * corpus outgrows the frame.
 */
export function boundsExceedView(bounds: GraphBounds, view: GraphBounds, pad: number): boolean {
  return (
    bounds.minX < view.minX + pad ||
    bounds.maxX > view.maxX - pad ||
    bounds.minY < view.minY + pad ||
    bounds.maxY > view.maxY - pad
  )
}

/** Zoom that fits bounds in a w×h view with padding (screen px). */
export function fitZoomForBounds(
  bounds: GraphBounds,
  width: number,
  height: number,
  padding = 72,
): number {
  const bw = Math.max(1, bounds.maxX - bounds.minX)
  const bh = Math.max(1, bounds.maxY - bounds.minY)
  const k = Math.min((width - padding * 2) / bw, (height - padding * 2) / bh)
  return Math.min(4, Math.max(0.05, k))
}
