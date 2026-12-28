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

/** Sorted `a|b` key for an unordered project pair. */
function projectPairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`
}

/**
 * Cross-project link counts per project pair: how entangled each
 * pair of projects is, in edges. Intra-project links and links to
 * ungrouped nodes never count.
 */
export function crossLinkCounts(
  links: readonly LayoutLinkInput[],
  projectOf: ReadonlyMap<string, string>,
): Map<string, number> {
  const counts = new Map<string, number>()
  for (const link of links) {
    const a = projectOf.get(link.source)
    const b = projectOf.get(link.target)
    if (!a || !b || a === b) continue
    const key = projectPairKey(a, b)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return counts
}

/**
 * How far apart two project centroids should sit while spread:
 * light padding that grows with the number of cross-links the pair
 * shares (tightly-coupled projects get more room, so their shared
 * edges fan out instead of criss-crossing a shared blob) and with
 * project/corpus size.
 */
export function debunchDesiredSeparation(
  crossCount: number,
  nodeCount: number,
  sizeA: number,
  sizeB: number,
): number {
  const base = Math.max(420, Math.sqrt(Math.max(1, nodeCount)) * 36)
  return base + crossCount * 55 + (Math.sqrt(sizeA) + Math.sqrt(sizeB)) * 16
}

export const PROJECT_DEBUNCH_STRENGTH = 0.06

export interface DebunchNodeInput {
  id: string
  x?: number
  y?: number
  projectId?: string
}

/**
 * De-bunching pushes: each project pair whose centroids sit closer
 * than their desired separation (see debunchDesiredSeparation)
 * pushes its centroids apart along the pair axis, with strength
 * proportional to their shared cross-links. Every member receives
 * its project's push unchanged — the whole project translates, so
 * intra-project shape (kept tight by projectGravityForce and the
 * link forces) is preserved while project regions fan out by
 * mutual entanglement, with no ring of anchors. Ungrouped nodes
 * receive no push. Coincident centroids separate along a
 * deterministic fallback direction.
 */
export function debunchPushes(
  nodes: readonly DebunchNodeInput[],
  links: readonly LayoutLinkInput[],
  alpha: number,
  strength = PROJECT_DEBUNCH_STRENGTH,
): Map<string, { vx: number; vy: number }> {
  const pushes = new Map<string, { vx: number; vy: number }>()
  const centroids = new Map<string, { x: number; y: number; n: number }>()
  const projectOf = new Map<string, string>()
  for (const node of nodes) {
    if (!node.projectId) continue
    projectOf.set(node.id, node.projectId)
    if (typeof node.x !== 'number' || typeof node.y !== 'number') continue
    const c = centroids.get(node.projectId) ?? { x: 0, y: 0, n: 0 }
    c.x += node.x
    c.y += node.y
    c.n += 1
    centroids.set(node.projectId, c)
  }
  const projectIds = [...centroids.keys()].sort()
  if (projectIds.length < 2) return pushes
  const cross = crossLinkCounts(links, projectOf)
  let pairIndex = 0
  for (let i = 0; i < projectIds.length; i += 1) {
    for (let j = i + 1; j < projectIds.length; j += 1) {
      pairIndex += 1
      const a = projectIds[i] as string
      const b = projectIds[j] as string
      const ca = centroids.get(a) as { x: number; y: number; n: number }
      const cb = centroids.get(b) as { x: number; y: number; n: number }
      const ax = ca.x / ca.n
      const ay = ca.y / ca.n
      const bx = cb.x / cb.n
      const by = cb.y / cb.n
      const dx = bx - ax
      const dy = by - ay
      const dist = Math.hypot(dx, dy)
      const crossCount = cross.get(projectPairKey(a, b)) ?? 0
      const desired = debunchDesiredSeparation(crossCount, nodes.length, ca.n, cb.n)
      if (dist >= desired) continue
      const angle = pairIndex * 2.399963
      const ux = dist > 1e-6 ? dx / dist : Math.cos(angle)
      const uy = dist > 1e-6 ? dy / dist : Math.sin(angle)
      const weight = 0.5 + Math.min(crossCount, 12) * 0.08
      const magnitude = (desired - dist) * strength * weight * alpha
      for (const node of nodes) {
        if (node.projectId !== a && node.projectId !== b) continue
        if (typeof node.x !== 'number' || typeof node.y !== 'number') continue
        const sign = node.projectId === b ? 1 : -1
        const push = pushes.get(node.id) ?? { vx: 0, vy: 0 }
        push.vx += ux * magnitude * sign
        push.vy += uy * magnitude * sign
        pushes.set(node.id, push)
      }
    }
  }
  return pushes
}

/**
 * Spread-by-project as a simulation force (worker-side twin of the
 * live canvas force, which calls debunchPushes directly): pushes
 * project centroids apart by cross-link coupling. Intra-project
 * links stay tight via the gravity/link forces; cross links draw
 * as bridges between the fanned-out regions.
 */
export function projectDebunchForce(
  links: readonly LayoutLinkInput[],
  strength = PROJECT_DEBUNCH_STRENGTH,
) {
  let simNodes: SimNode[] = []
  const force = (alpha: number) => {
    const pushes = debunchPushes(simNodes, links, alpha, strength)
    for (const node of simNodes) {
      const push = pushes.get(node.id)
      if (!push) continue
      node.vx = Number(node.vx ?? 0) + push.vx
      node.vy = Number(node.vy ?? 0) + push.vy
    }
  }
  force.initialize = (nodes: SimNode[]) => {
    simNodes = nodes
  }
  return force
}

/** Frozen-drag pull per link depth: a dragged node drags its
 * neighbourhood with it, falling off with graph distance. */
export const FROZEN_DRAG_PULL_FACTORS: Readonly<Record<number, number>> = {
  1: 0.7,
  2: 0.45,
  3: 0.3,
}

/**
 * BFS pull factors from the dragged node over undirected links:
 * direct neighbours inherit most of the drag delta, neighbours
 * three links out a third of it, and anything farther (or the
 * dragged node itself) is untouched.
 */
export function frozenDragPullFactors(
  draggedId: string,
  links: readonly LayoutLinkInput[],
): Map<string, number> {
  const adjacency = new Map<string, string[]>()
  for (const link of links) {
    const a = adjacency.get(link.source) ?? []
    a.push(link.target)
    adjacency.set(link.source, a)
    const b = adjacency.get(link.target) ?? []
    b.push(link.source)
    adjacency.set(link.target, b)
  }
  const factors = new Map<string, number>()
  const seen = new Set([draggedId])
  let frontier = [draggedId]
  for (let depth = 1; depth <= 3; depth += 1) {
    const next: string[] = []
    for (const id of frontier) {
      for (const neighbour of adjacency.get(id) ?? []) {
        if (seen.has(neighbour)) continue
        seen.add(neighbour)
        factors.set(neighbour, FROZEN_DRAG_PULL_FACTORS[depth] ?? 0)
        next.push(neighbour)
      }
    }
    frontier = next
  }
  return factors
}

/**
 * The drag vector since the drag started: current dragged-node
 * position minus its position at drag start. (force-graph's
 * onNodeDrag `translate` argument is only the incremental step
 * since the previous event, NOT an absolute position — deriving
 * the vector from the node's own x/y is what makes pulled
 * neighbours track the cursor instead of jumping by a constant.)
 */
export function frozenDragDelta(
  current: { x: number; y: number },
  dragStart: { x: number; y: number },
): { x: number; y: number } {
  return { x: current.x - dragStart.x, y: current.y - dragStart.y }
}

/**
 * Positions after a frozen drag: each pulled neighbour moves by
 * the drag delta scaled by its depth factor, from its base
 * position. Nodes without a base position are skipped.
 */
export function frozenDragPullPositions(
  base: ReadonlyMap<string, { x: number; y: number }>,
  factors: ReadonlyMap<string, number>,
  delta: { x: number; y: number },
): Map<string, { x: number; y: number }> {
  const moved = new Map<string, { x: number; y: number }>()
  for (const [id, factor] of factors) {
    const at = base.get(id)
    if (!at) continue
    moved.set(id, { x: at.x + delta.x * factor, y: at.y + delta.y * factor })
  }
  return moved
}

/** How a refinement pass may move nodes, given the layout mode. */
export type RefinePlacement = 'glide' | 'direct' | 'arrivals-pinned'

/**
 * Placement decision for refined arrivals: while frozen, only the
 * arriving nodes move (landed pinned at their computed spots) and
 * settled nodes never move; otherwise arrivals glide during loads
 * and the settle window, and land directly for live appends.
 */
export function refinePlacementMode(ctx: {
  loading: boolean
  settlePending: boolean
  frozen: boolean
  hasActiveGlide: boolean
}): RefinePlacement {
  if (ctx.frozen) return 'arrivals-pinned'
  if (ctx.loading || ctx.settlePending || ctx.hasActiveGlide) return 'glide'
  return 'direct'
}

/**
 * Force layout computed outside the render loop: existing nodes
 * arrive pinned at their current coordinates and stay there;
 * only newly arrived nodes move, settling beside the neighbours
 * they link to. Runs identically in the layout worker and, where
 * Worker is unavailable (jsdom), synchronously on this thread.
 * With `spread`, the project de-bunching force joins the usual
 * forces so projects fan out by their cross-link coupling.
 */
export function computeLayoutPositions(
  nodes: readonly LayoutNodeInput[],
  links: readonly LayoutLinkInput[],
  ticks = 140,
  options?: { spread?: boolean },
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
  if (options?.spread) sim.force('projectDebunch', projectDebunchForce(links))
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
