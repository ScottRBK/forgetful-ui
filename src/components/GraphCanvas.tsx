import type { ReactHTMLElement } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ForceGraphMethods } from 'react-force-graph-2d'
import ForceGraph2D from 'react-force-graph-2d'
import type { GraphNodeRecord, SubgraphEdge } from '../api/types'
import { edgeGroupStyleFor, edgeRelationshipSubtype, scaledDash } from '../lib/graphEdges'
import { nodeColorFor } from '../lib/graphStyle'
import {
  boundsExceedView,
  computeLayoutPositions,
  debunchPushes,
  fitZoomForBounds,
  frozenDragDelta,
  frozenDragPullFactors,
  frozenDragPullPositions,
  graphBounds,
  type LayoutLinkInput,
  type LayoutNodeInput,
  PROJECT_GRAVITY_STRENGTH,
  PROJECT_RING_STRENGTH,
  refinePlacementMode,
} from './graphLayout'
import {
  createGraphStore,
  endpointId,
  type GraphLink,
  type GraphNode,
  type GraphStore,
  seedPositionFor,
  syncGraphStore,
} from './graphStore'

export function shouldDrawNodeLabel(
  node: { type: string },
  opts: {
    selected: boolean
    hovered: boolean
    globalScale: number
    accessHighlighted?: boolean
    annotationsHidden?: boolean
  },
): boolean {
  if (opts.annotationsHidden === true) return false
  // Hover shows the node's tooltip only; its painted label hides
  // until the pointer leaves (a selected node keeps its label).
  if (opts.hovered && !opts.selected) return false
  if (node.type === 'project') return true
  if (opts.selected || opts.accessHighlighted === true) return true
  return node.type === 'memory' && opts.globalScale >= 1.15
}

interface GraphCanvasProps {
  nodes: GraphNodeRecord[]
  edges: SubgraphEdge[]
  selectedId: string | null
  centerId: string | null
  onSelect: (id: string) => void
  theme?: 'light' | 'dark'
  /** Edges skipped because an endpoint is outside the current node set. */
  onSkippedEdges?: (count: number) => void
  /**
   * Initial load in progress: camera input is locked until the load
   * completes, arrivals are worker-refined and gently settled per
   * batch, and the camera widens only when placed bounds spill past
   * the current view. One settled fit at load completion frames the
   * whole corpus the same way in every load mode.
   */
  loading?: boolean
  depth?: number
  /**
   * Node id briefly highlighted because the activity stream reported
   * it accessed, or null. Purely visual: it never moves the camera,
   * and hover/selection highlights still win where they overlap.
   */
  accessHighlightId?: string | null
  /**
   * The task board eclipses the canvas: paint no node labels, centre
   * rings or other annotations under it.
   */
  hideAnnotations?: boolean
  /** Frozen layout: every node pinned at its current spot, simulation held. */
  layoutFrozen?: boolean
  /** Spread-by-project lobes active (live force, or applied placement while frozen). */
  spreadActive?: boolean
}

const HIGHLIGHT = '#f6d7d6'
const HIGHLIGHT_LINK = 'rgba(246,215,214,0.95)'

function nodeRadius(node: GraphNode): number {
  if (node.type === 'memory') return 4.5 + Math.max(0, Math.min(10, node.importance)) * 0.45
  if (node.type === 'project') return 9
  return 4.5
}

function drawRadius(node: GraphNode, globalScale: number): number {
  const minimumScreenRadius = node.type === 'project' ? 4.5 : 2.2
  return Math.max(nodeRadius(node), minimumScreenRadius / Math.max(globalScale, 0.001))
}

function shorten(value: string, limit: number): string {
  return value.length > limit ? `${value.slice(0, limit - 1)}…` : value
}

// Canvas strokes take the group colour at a faint alpha until the edge is
// incident to the hovered or selected node.
function withAlpha(hex: string, alpha: number): string {
  const value = hex.replace('#', '')
  const red = Number.parseInt(value.slice(0, 2), 16)
  const green = Number.parseInt(value.slice(2, 4), 16)
  const blue = Number.parseInt(value.slice(4, 6), 16)
  return `rgba(${red},${green},${blue},${alpha})`
}

function safeTooltipLabel(node: GraphNode): ReactHTMLElement<HTMLElement> {
  // The graph library accepts a DOM element and appends it without parsing HTML.
  const element = document.createElement('span')
  element.textContent = `${node.label} · ${node.type}`
  return element as unknown as ReactHTMLElement<HTMLElement>
}

let sharedLayoutWorker: Worker | null | undefined

function getLayoutWorker(): Worker | null {
  if (sharedLayoutWorker !== undefined) return sharedLayoutWorker
  try {
    sharedLayoutWorker = new Worker(new URL('./graphLayout.worker.ts', import.meta.url), {
      type: 'module',
    })
  } catch {
    sharedLayoutWorker = null
  }
  return sharedLayoutWorker
}

function computePositionsInWorker(
  nodesIn: LayoutNodeInput[],
  linksIn: LayoutLinkInput[],
  ticks?: number,
  spread?: boolean,
): Promise<Map<string, { x: number; y: number }>> {
  const worker = getLayoutWorker()
  if (worker === null) {
    return Promise.resolve(computeLayoutPositions(nodesIn, linksIn, ticks, { spread }))
  }
  return new Promise((resolve) => {
    const finish = (positions?: Map<string, { x: number; y: number }>) => {
      window.clearTimeout(timer)
      worker.removeEventListener('message', onMessage)
      worker.removeEventListener('error', onError)
      resolve(positions ?? computeLayoutPositions(nodesIn, linksIn, ticks))
    }
    const onMessage = (event: MessageEvent<Array<{ id: string; x: number; y: number }>>) => {
      finish(new Map(event.data.map((entry) => [entry.id, { x: entry.x, y: entry.y }])))
    }
    const onError = () => finish()
    const timer = window.setTimeout(() => finish(), 3000)
    worker.addEventListener('message', onMessage)
    worker.addEventListener('error', onError)
    worker.postMessage({ nodes: nodesIn, links: linksIn, ticks, spread })
  })
}

export default function GraphCanvas({
  nodes,
  edges,
  selectedId,
  centerId,
  onSelect,
  onSkippedEdges,
  theme = 'dark',
  loading = false,
  depth,
  accessHighlightId = null,
  hideAnnotations = false,
  layoutFrozen = false,
  spreadActive = false,
}: GraphCanvasProps) {
  const dark = theme !== 'light'
  const highlight = dark ? HIGHLIGHT : '#9d2c3d'
  const highlightLink = dark ? HIGHLIGHT_LINK : 'rgba(157, 44, 61, 0.95)'
  const boardBg = dark ? '#0c1722' : '#f4f3ee'
  const labelColor = dark ? '#cfdde2' : '#384853'
  const labelBright = dark ? '#f8fafc' : '#0a5c55'
  const ringDefault = dark ? 'rgba(232, 245, 242, 0.32)' : 'rgba(22, 35, 46, 0.35)'
  const ringCenter = dark ? '#e8f5f2' : '#16232e'
  const ringHighlighted = dark ? '#9ce7dc' : '#0a5c55'
  const ringOuterHighlighted = dark ? 'rgba(156, 231, 220, 0.65)' : 'rgba(10, 92, 85, 0.5)'
  const ringOuterCenter = dark ? 'rgba(94, 234, 212, 0.45)' : 'rgba(22, 35, 46, 0.4)'
  const accessRing = dark ? '#fbbf24' : '#b45309'
  const accessLink = dark ? 'rgba(251, 191, 36, 0.95)' : 'rgba(180, 83, 9, 0.95)'
  const containerRef = useRef<HTMLDivElement | null>(null)
  const graphRef = useRef<ForceGraphMethods<GraphNode, GraphLink> | undefined>(undefined)
  const autoFitPending = useRef(true)
  // Only the initial entry fits immediately; view-mode changes arm
  // the settled fit, because the nodes still sit in the previous
  // view's layout until the reheat settles them into the new one.
  const autoFitImmediate = useRef(true)
  // Set by the immediate entry fit: the settled refit at the first
  // engine stop then glides to the spread layout's bounds.
  const earlyRefitPending = useRef(false)
  // Camera before the latest batch: react-force-graph auto-zooms to
  // 4/cbrt(nodeCount) on every data update while zoom is untouched,
  // which would move the camera on every page arrival. Restoring
  // the pre-batch camera after render keeps paging camera-stable;
  // the one-time initial fit still runs afterwards on engine stop.
  const cameraSnapshot = useRef<{ k: number; cx: number; cy: number } | null>(null)
  const prevSelectedRef = useRef<string | null>(null)
  const lastDragEndAtRef = useRef(0)
  const userInteractedRef = useRef(false)
  const prevSyncDepthRef = useRef<number | null>(null)
  // A depth change arms this instead of reframing immediately: the
  // new neighbourhood has landed but its layout has not settled, so
  // fitting now would frame the old positions. The engine-stop
  // handler consumes it once the settled bounds exist. A manual
  // pan/zoom after arming cancels it (the user's camera wins).
  const depthRefitPendingRef = useRef(false)
  // Armed by the first batch of an overview load and consumed once
  // at engine stop after loading completes: one settled fit frames
  // the finished corpus identically whether pages arrived one at a
  // time (sequential), in bursts (parallel) or in a single compact
  // response. A manual pan/zoom after the load cancels it.
  const loadSettleFitPendingRef = useRef(false)
  // The one reheat allowed in the post-request settle window: while
  // the settled fit is pending, commits must not snapshot-jump,
  // widen or re-stimulate the simulation per batch. That repeated
  // camera/simulation stimulation after the last request landed is
  // the remaining loading wiggle.
  const settleReheatedRef = useRef(false)
  // The camera target of the last during-load widen. Batches whose
  // widen would land (nearly) there do not restart a camera glide:
  // repeated 600ms tweens retriggered per batch are what read as
  // jiggle while nodes attach.
  const lastWidenTargetRef = useRef<{ k: number; cx: number; cy: number } | null>(null)
  const loadingRef = useRef(loading)
  loadingRef.current = loading
  const frozenRef = useRef(layoutFrozen)
  frozenRef.current = layoutFrozen
  const spreadActiveRef = useRef(spreadActive)
  spreadActiveRef.current = spreadActive
  const prevFrozenRef = useRef(false)
  const prevSpreadRef = useRef(false)
  // Frozen-drag gravitational pull: base positions captured when
  // freeze engages (refreshed after spread placement and at each
  // drag end), plus the active drag's neighbour factors.
  const frozenSnapshotRef = useRef<Map<string, { x: number; y: number }> | null>(null)
  const dragPullRef = useRef<{
    id: string
    factors: Map<string, number>
    base: Map<string, { x: number; y: number }>
    draggedBase: { x: number; y: number }
  } | null>(null)
  const loadingFitDoneRef = useRef(false)
  const zoomRef = useRef(1)
  const [size, setSize] = useState({ width: 0, height: 0 })
  // react-force-graph needs a real 2D context; where none exists
  // (jsdom) the board renders its labelled container only.
  const canvasSupported = useMemo(() => {
    try {
      return document.createElement('canvas').getContext('2d') !== null
    } catch {
      return false
    }
  }, [])
  const [hoveredId, setHoveredId] = useState<string | null>(null)

  // A load owns the camera: input is locked for its duration (the
  // handlers and the library flags below both ignore it), so widen
  // decisions during the load never consult a stale interaction.
  useEffect(() => {
    if (!loading) return
    userInteractedRef.current = false
    lastWidenTargetRef.current = null
  }, [loading])

  useEffect(() => {
    const element = containerRef.current
    if (!element) return

    if (typeof ResizeObserver === 'undefined') {
      // No observer available (jsdom, very old engines): measure
      // once so the canvas can still size itself.
      setSize({
        width: Math.max(1, element.clientWidth),
        height: Math.max(1, element.clientHeight),
      })
      return
    }
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (!entry) return
      const { width, height } = entry.contentRect
      setSize({ width: Math.max(1, Math.floor(width)), height: Math.max(1, Math.floor(height)) })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // Identity-preserving graph store: paged batches append into the
  // same node objects (keeping their simulation coordinates), new
  // nodes seed beside a linked neighbour already on screen, and
  // nothing is re-seeded at the origin when data grows.
  const storeRef = useRef<GraphStore>(createGraphStore())
  const [dataVersion, setDataVersion] = useState(0)
  const forcesConfigured = useRef(false)

  const syncGeneration = useRef(0)
  const draggedIdsRef = useRef<Set<string>>(new Set())
  const projectOfRef = useRef<Map<string, string>>(new Map())
  // Arrivals awaiting an off-thread refine. One worker call at a
  // time (the shared worker answers in order); batches arriving
  // mid-call queue for the next pass instead of racing listeners.
  const refineQueueRef = useRef<Set<string>>(new Set())
  const refineBusyRef = useRef(false)
  const glideTargetsRef = useRef<Map<string, { x: number; y: number }>>(new Map())
  const glideRafRef = useRef<number | null>(null)
  // Glide bumps redraw the canvas without a sync batch: the
  // snapshot/restore effect must not reheat or refit on them.
  const glideBumpRef = useRef(false)
  const glideFramesRef = useRef(0)
  const glideStep = (): void => {
    const targets = glideTargetsRef.current
    glideFramesRef.current += 1
    if (targets.size === 0 || glideFramesRef.current > 240) {
      // Hard cap: snap any stragglers and stop (a target the live
      // forces keep pushing away from must not loop forever).
      for (const [id, target] of targets) {
        const node = storeRef.current.nodeById.get(id)
        if (node && !draggedIdsRef.current.has(id)) {
          node.x = target.x
          node.y = target.y
        }
      }
      targets.clear()
      glideFramesRef.current = 0
      glideRafRef.current = null
      setDataVersion((value) => value + 1)
      return
    }
    let moved = false
    for (const [id, target] of [...targets]) {
      const node = storeRef.current.nodeById.get(id)
      if (!node || draggedIdsRef.current.has(id)) {
        targets.delete(id)
        continue
      }
      const x = typeof node.x === 'number' ? node.x : target.x
      const y = typeof node.y === 'number' ? node.y : target.y
      const dx = target.x - x
      const dy = target.y - y
      if (Math.abs(dx) < 0.75 && Math.abs(dy) < 0.75) {
        node.x = target.x
        node.y = target.y
        targets.delete(id)
      } else {
        node.x = x + dx * 0.12
        node.y = y + dy * 0.12
      }
      moved = true
    }
    if (moved) {
      glideBumpRef.current = true
      setDataVersion((value) => value + 1)
    }
    if (targets.size > 0) {
      glideRafRef.current = window.requestAnimationFrame(glideStep)
    } else {
      glideRafRef.current = null
    }
  }
  const startGlide = (): void => {
    if (glideRafRef.current === null && glideTargetsRef.current.size > 0) {
      glideRafRef.current = window.requestAnimationFrame(glideStep)
    }
  }
  const scheduleRefine = (ids: readonly string[]): void => {
    for (const id of ids) refineQueueRef.current.add(id)
    if (refineBusyRef.current || refineQueueRef.current.size === 0) return
    refineBusyRef.current = true
    void (async () => {
      try {
        while (refineQueueRef.current.size > 0) {
          const queued = new Set(refineQueueRef.current)
          refineQueueRef.current.clear()
          const store = storeRef.current
          const layoutNodes: LayoutNodeInput[] = store.nodes.map((node) => {
            const id = String(node.id)
            const carried: LayoutNodeInput = {
              id,
              x: typeof node.x === 'number' ? node.x : undefined,
              y: typeof node.y === 'number' ? node.y : undefined,
              projectId: projectOfRef.current.get(id),
            }
            return queued.has(id) && !draggedIdsRef.current.has(id)
              ? carried
              : { ...carried, pinned: true }
          })
          const layoutLinks: LayoutLinkInput[] = store.links.flatMap((link) => {
            const source = endpointId(link.source)
            const target = endpointId(link.target)
            return source !== null && target !== null ? [{ source, target }] : []
          })
          const computed = await computePositionsInWorker(layoutNodes, layoutLinks, 80)
          const placement = refinePlacementMode({
            loading: loadingRef.current,
            settlePending: loadSettleFitPendingRef.current,
            frozen: frozenRef.current,
            hasActiveGlide: glideTargetsRef.current.size > 0,
          })
          if (placement === 'arrivals-pinned') {
            // Frozen: arrivals land at their computed spots and pin
            // there; settled nodes were pinned inputs to the worker
            // and are never written here, so nothing disturbs them.
            let changed = false
            for (const id of queued) {
              const stored = store.nodeById.get(id)
              const pos = computed.get(id)
              if (stored && pos && !draggedIdsRef.current.has(id)) {
                stored.x = pos.x
                stored.y = pos.y
                stored.fx = pos.x
                stored.fy = pos.y
                changed = true
              }
            }
            if (changed) setDataVersion((value) => value + 1)
          } else if (placement === 'glide') {
            // During load (and the settle window after the last
            // request, until the settled fit lands and the queued
            // refinements drain) arrivals glide to their refined
            // spots frame by frame instead of teleporting per batch
            // and then drifting under a fresh reheat. A direct
            // landing after the fit would also bump a commit whose
            // snapshot restore jumps the camera.
            for (const id of queued) {
              const stored = store.nodeById.get(id)
              const pos = computed.get(id)
              if (stored && pos && !draggedIdsRef.current.has(id)) {
                glideTargetsRef.current.set(id, pos)
              }
            }
            startGlide()
          } else {
            // Post-load arrivals land directly; the reheated live
            // simulation settles them from there (and stops).
            let changed = false
            for (const id of queued) {
              const stored = store.nodeById.get(id)
              const pos = computed.get(id)
              if (stored && pos && !draggedIdsRef.current.has(id)) {
                stored.x = pos.x
                stored.y = pos.y
                changed = true
              }
            }
            if (changed) setDataVersion((value) => value + 1)
          }
        }
      } finally {
        refineBusyRef.current = false
      }
    })()
  }
  // Spread-by-project while frozen: compute the de-bunched arrangement
  // off-thread (everyone free to move to their lobe), then place
  // and pin every node there in one commit. Live spread is the
  // projectSpread force below; this is its frozen twin.
  const applySpreadPositions = useCallback(async (): Promise<void> => {
    const store = storeRef.current
    if (store.nodes.length === 0) return
    const layoutNodes: LayoutNodeInput[] = store.nodes.map((node) => {
      const id = String(node.id)
      return {
        id,
        x: typeof node.x === 'number' ? node.x : undefined,
        y: typeof node.y === 'number' ? node.y : undefined,
        projectId: projectOfRef.current.get(id),
        pinned: draggedIdsRef.current.has(id),
      }
    })
    const layoutLinks: LayoutLinkInput[] = store.links.flatMap((link) => {
      const source = endpointId(link.source)
      const target = endpointId(link.target)
      return source !== null && target !== null ? [{ source, target }] : []
    })
    const computed = await computePositionsInWorker(layoutNodes, layoutLinks, 160, true)
    let changed = false
    for (const node of store.nodes) {
      const pos = computed.get(String(node.id))
      if (pos && !draggedIdsRef.current.has(String(node.id))) {
        node.x = pos.x
        node.y = pos.y
        node.fx = pos.x
        node.fy = pos.y
        changed = true
      }
    }
    if (changed) {
      setDataVersion((value) => value + 1)
      if (frozenRef.current) {
        frozenSnapshotRef.current = new Map(
          store.nodes.flatMap((node) =>
            typeof node.x === 'number' && typeof node.y === 'number'
              ? [[String(node.id), { x: node.x, y: node.y }]]
              : [],
          ),
        )
      }
    }
  }, [])
  // Incremental fit: when the placed bounds spill outside the
  // view, glide the camera (zoom out only, centre easing toward
  // the bounds centre over a long transition) so growth reads as
  // the view opening up, never as a jump or a zoom-in. When the
  // placed nodes already fit the view this does nothing: during a
  // paged load the camera stays exactly where it is instead of
  // reframing after every batch, which read as shaking while the
  // graph stitched and grew underneath it.
  const widenIfBoundsExceedView = (graph: ForceGraphMethods<GraphNode, GraphLink>): void => {
    const bounds = graphBounds(storeRef.current.nodes)
    if (bounds === null || size.width === 0 || size.height === 0) return
    try {
      const topLeft = graph.screen2GraphCoords(0, 0)
      const bottomRight = graph.screen2GraphCoords(size.width, size.height)
      if (!topLeft || !bottomRight) return
      const k = graph.zoom() || 1
      const pad = (72 + 0.1 * Math.min(size.width, size.height)) / Math.max(k, 0.001)
      if (
        boundsExceedView(
          bounds,
          { minX: topLeft.x, minY: topLeft.y, maxX: bottomRight.x, maxY: bottomRight.y },
          pad,
        )
      ) {
        const fitK = fitZoomForBounds(bounds, size.width, size.height, 72)
        const cx = (bounds.minX + bounds.maxX) / 2
        const cy = (bounds.minY + bounds.maxY) / 2
        // Only when nodes sit outside the current camera, and only
        // once per material change: a batch whose widen lands where
        // the last one already aimed must not restart the glide
        // (that restart-every-batch motion is the loading jiggle).
        const last = lastWidenTargetRef.current
        const centreTolerance = Math.max(4, (size.width / Math.max(k, 0.001)) * 0.02)
        if (
          last !== null &&
          Math.abs(fitK - last.k) <= last.k * 0.02 &&
          Math.hypot(cx - last.cx, cy - last.cy) <= centreTolerance
        ) {
          return
        }
        lastWidenTargetRef.current = { k: fitK, cx, cy }
        if (fitK < k * 0.98) graph.zoom(fitK, 600)
        graph.centerAt(cx, cy, 600)
      }
    } catch {
      // Camera not ready (canvas unsized): the next batch retries.
    }
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: sync runs on prop batches; helpers read refs live
  useEffect(() => {
    let cancelled = false
    syncGeneration.current += 1
    const generation = syncGeneration.current
    void (async () => {
      const store = storeRef.current
      const beforeIds = new Set(store.nodeById.keys())
      if (cancelled || generation !== syncGeneration.current) return
      const graphForSnapshot = graphRef.current
      if (autoFitPending.current && !centerId) {
        // Overview entry: never capture the library auto-zoom over
        // the pre-arrival graph as the snapshot to restore; the
        // restore effect fits the arrived data instead (below). A
        // focussed entry keeps its capture: its settled fit is the
        // designed framing for the neighbourhood.
        cameraSnapshot.current = null
      } else if (graphForSnapshot) {
        try {
          const k = graphForSnapshot.zoom()
          const centre = graphForSnapshot.centerAt()
          if (typeof k === 'number' && centre) {
            cameraSnapshot.current = { k, cx: centre.x, cy: centre.y }
          }
        } catch {
          // No camera to preserve yet (canvas not sized).
        }
      }
      const arrivedIds = nodes.filter((node) => !beforeIds.has(node.id)).map((node) => node.id)
      const { skippedEdges } = syncGraphStore(store, nodes, edges)
      const projectOf = new Map<string, string>()
      for (const node of store.nodes) {
        if (node.type === 'project') projectOf.set(node.id, node.id)
        const pid = node.data?.project_id
        if (typeof pid === 'number') projectOf.set(node.id, `project_${pid}`)
      }
      for (const link of store.links) {
        const source = endpointId(link.source)
        const target = endpointId(link.target)
        if (source && target?.startsWith('project_')) projectOf.set(source, target)
      }
      projectOfRef.current = projectOf
      if (arrivedIds.length > 0) scheduleRefine(arrivedIds)
      // A depth change arms one settled refit (consumed at engine
      // stop, below): the new neighbourhood has just landed in the
      // store, but its nodes still sit in the previous layout until
      // the simulation settles them, so fitting here would frame
      // the old bounds. Paged loads do not reframe here at all —
      // the restore effect widens only when growth actually spills
      // past the view.
      const depthChanged =
        centerId !== undefined &&
        prevSyncDepthRef.current !== null &&
        depth !== undefined &&
        depth !== prevSyncDepthRef.current
      if (depth !== undefined) prevSyncDepthRef.current = depth
      if (depthChanged && store.nodes.length > 0) depthRefitPendingRef.current = true
      onSkippedEdges?.(skippedEdges)
      setHoveredId(null)
      if (containerRef.current) containerRef.current.dataset.graphEngine = 'running'
      setDataVersion((value) => value + 1)
    })()
    return () => {
      cancelled = true
    }
  }, [nodes, edges, onSkippedEdges])

  // biome-ignore lint/correctness/useExhaustiveDependencies: the identity store rebuilds per dataVersion bump
  const graphData = useMemo(
    () => ({ nodes: storeRef.current.nodes, links: storeRef.current.links }),
    // Rebuilt per sync batch: the arrays (and node objects) keep
    // identity, only the wrapper handed to force-graph is new.
    [dataVersion],
  )

  // Passive effect on purpose: react-force-graph applies graphData (and
  // its auto-zoom) from its own passive effect, which runs
  // before ours, so restoring here wins over the library zoom.
  // biome-ignore lint/correctness/useExhaustiveDependencies: dataVersion bump is the trigger; size is read live
  useEffect(() => {
    const graph = graphRef.current
    if (!graph) return
    if (glideBumpRef.current) {
      glideBumpRef.current = false
      return
    }
    if (loading) {
      // Incremental growth with the camera locked: frame on the
      // first batch, then widen only when placed bounds spill past
      // the current view, in every load mode. Batches whose nodes
      // already fit (or whose widen target barely moved) leave the
      // camera untouched, so stitching and growth never shake the
      // view. Worker refinement (sync effect) spreads each batch
      // among the placed nodes meanwhile.
      if (storeRef.current.nodes.length > 0) {
        if (!loadingFitDoneRef.current) {
          // A first batch whose nodes all sit on one seeded point has
          // no spread to fit yet: the library fit divides by a zero
          // bbox and can report a NaN zoom, so retry on the next
          // batch once refinement has spread them.
          const firstBounds = graphBounds(storeRef.current.nodes)
          const hasSpread =
            firstBounds !== null &&
            (firstBounds.maxX - firstBounds.minX > 0 || firstBounds.maxY - firstBounds.minY > 0)
          if (hasSpread) {
            loadingFitDoneRef.current = true
            if (!centerId) {
              // Overview: keep the settled fit armed (consumed at
              // engine stop after the load completes) so the final
              // framing is the same one glide in sequential,
              // parallel and compact loads alike, instead of
              // wherever the last per-batch widen happened to stop.
              autoFitImmediate.current = false
              loadSettleFitPendingRef.current = true
              settleReheatedRef.current = false
            }
            graph.zoomToFit(250, 72)
          }
        } else {
          widenIfBoundsExceedView(graph)
        }
      }
      return
    }
    loadingFitDoneRef.current = false
    if (loadSettleFitPendingRef.current) {
      // Post-request settle window: arrivals glide (refine path
      // above), the camera does not move, and the simulation is
      // reheated exactly once so the layout settles before the
      // one engine-stop fit frames it. No snapshot restore (that
      // instant jump fought the widen/settle tweens), no widen
      // restart, no per-commit reheat.
      if (
        !settleReheatedRef.current &&
        !frozenRef.current &&
        dataVersion > 0 &&
        storeRef.current.nodes.length > 0
      ) {
        settleReheatedRef.current = true
        graph.d3ReheatSimulation()
      }
      return
    }
    if (
      autoFitPending.current &&
      autoFitImmediate.current &&
      !centerId &&
      storeRef.current.nodes.length > 0
    ) {
      // Fit before the settled jump: glide from the library
      // auto-zoom to the fitted framing in the same commit the
      // data lands, so first paint is already travelling to the
      // fit instead of snapping to it at engine stop.
      autoFitPending.current = false
      autoFitImmediate.current = false
      earlyRefitPending.current = true
      graph.zoomToFit(600, 72)
    } else {
      const snapshot = cameraSnapshot.current
      if (snapshot) {
        graph.centerAt(snapshot.cx, snapshot.cy)
        graph.zoom(snapshot.k)
      }
      if (!userInteractedRef.current) widenIfBoundsExceedView(graph)
    }
    // Live simulation: each appended batch reheats once so arrivals
    // drift in under the same forces that settle a drag (and the
    // loading->loaded transition reheats once for the settle).
    if (!frozenRef.current && dataVersion > 0 && storeRef.current.nodes.length > 0) {
      graph.d3ReheatSimulation()
    }
  }, [dataVersion, loading, centerId])

  useEffect(() => {
    const graph = graphRef.current
    if (!graph || forcesConfigured.current || size.width === 0 || size.height === 0) return
    forcesConfigured.current = true
    const charge = graph.d3Force('charge')
    charge?.strength?.(-160)
    const link = graph.d3Force('link') as { distance?: (value: number) => void } | undefined
    link?.distance?.(190)
    const collide = graph.d3Force('collide') as { radius?: (value: unknown) => void } | undefined
    collide?.radius?.((node: GraphNode) => nodeRadius(node) + 8)
    graph.d3Force(
      'projectRing',
      Object.assign(
        (alpha: number) => {
          const projectOf = projectOfRef.current
          const hubs = storeRef.current.nodes.filter(
            (node) => node.type === 'project' && projectOf.get(String(node.id)) === node.id,
          )
          if (hubs.length === 0) return
          const radius = Math.max(260, Math.sqrt(storeRef.current.nodes.length) * 22)
          hubs.forEach((node, index) => {
            if (typeof node.x !== 'number' || typeof node.y !== 'number') return
            const angle = (index / hubs.length) * Math.PI * 2
            node.vx =
              (node.vx ?? 0) + (Math.cos(angle) * radius - node.x) * PROJECT_RING_STRENGTH * alpha
            node.vy =
              (node.vy ?? 0) + (Math.sin(angle) * radius - node.y) * PROJECT_RING_STRENGTH * alpha
          })
        },
        { initialize: () => undefined },
      ),
    )
    graph.d3Force(
      'projectGravity',
      Object.assign(
        (alpha: number) => {
          const projectOf = projectOfRef.current
          if (projectOf.size === 0) return
          const centres = new Map<string, { x: number; y: number; n: number }>()
          for (const node of storeRef.current.nodes) {
            const key = projectOf.get(String(node.id))
            if (!key || typeof node.x !== 'number' || typeof node.y !== 'number') continue
            const c = centres.get(key) ?? { x: 0, y: 0, n: 0 }
            c.x += node.x
            c.y += node.y
            c.n += 1
            centres.set(key, c)
          }
          const hubByProject = new Map<string, GraphNode>()
          for (const node of storeRef.current.nodes) {
            if (node.type === 'project') hubByProject.set(String(node.id), node)
          }
          for (const node of storeRef.current.nodes) {
            const key = projectOf.get(String(node.id))
            if (!key || typeof node.x !== 'number' || typeof node.y !== 'number') continue
            const hub = hubByProject.get(key)
            const c = centres.get(key)
            const tx = hub && typeof hub.x === 'number' ? hub.x : c ? c.x / c.n : null
            const ty = hub && typeof hub.y === 'number' ? hub.y : c ? c.y / c.n : null
            if (tx === null || ty === null) continue
            node.vx = (node.vx ?? 0) + (tx - node.x) * PROJECT_GRAVITY_STRENGTH * alpha
            node.vy = (node.vy ?? 0) + (ty - node.y) * PROJECT_GRAVITY_STRENGTH * alpha
          }
        },
        {
          initialize: () => undefined,
        },
      ),
    )
    // Spread-by-project (de-bunching): while active, project
    // centroids repel each other with strength proportional to
    // their shared cross-links, so tightly-coupled projects get
    // more room and cross-links fan out instead of criss-crossing.
    // Inactive, this force is a no-op and the default
    // ring/gravity arrangement holds.
    graph.d3Force(
      'projectDebunch',
      Object.assign(
        (alpha: number) => {
          if (!spreadActiveRef.current) return
          const projectOf = projectOfRef.current
          const store = storeRef.current
          const debunchNodes = store.nodes.flatMap((node) =>
            typeof node.x === 'number' && typeof node.y === 'number'
              ? [
                  {
                    id: String(node.id),
                    x: node.x,
                    y: node.y,
                    projectId: projectOf.get(String(node.id)),
                  },
                ]
              : [],
          )
          const debunchLinks = store.links.flatMap((link) => {
            const source = endpointId(link.source)
            const target = endpointId(link.target)
            return source !== null && target !== null ? [{ source, target }] : []
          })
          const pushes = debunchPushes(debunchNodes, debunchLinks, alpha)
          for (const node of store.nodes) {
            const push = pushes.get(String(node.id))
            if (!push) continue
            node.vx = (node.vx ?? 0) + push.vx
            node.vy = (node.vy ?? 0) + push.vy
          }
        },
        { initialize: () => undefined },
      ),
    )
  }, [size.width, size.height])

  // Freeze: pin every placed node at its current spot and stop the
  // simulation's alpha, so nothing drifts or springs back; edges
  // keep following because the link force still reads positions
  // each tick and pinned nodes simply hold theirs. Dragging while
  // frozen re-pins the dragged node at its release spot (see
  // onNodeDragEnd). Resume clears every pin and reheats once so
  // the graph relaxes from wherever it is. While frozen, spread
  // applies its lobed arrangement as a placement (and pins it);
  // while live, spread is the projectSpread force above.
  useEffect(() => {
    const graph = graphRef.current
    if (layoutFrozen) {
      prevFrozenRef.current = true
      for (const node of storeRef.current.nodes) {
        if (typeof node.x === 'number' && typeof node.y === 'number') {
          node.fx = node.x
          node.fy = node.y
        }
      }
      frozenSnapshotRef.current = new Map(
        storeRef.current.nodes.flatMap((node) =>
          typeof node.x === 'number' && typeof node.y === 'number'
            ? [[String(node.id), { x: node.x, y: node.y }]]
            : [],
        ),
      )
      const sim = (
        graph as unknown as
          | { d3Simulation?: () => { alpha?: (value: number) => unknown } }
          | undefined
      )?.d3Simulation?.()
      sim?.alpha?.(0)
      if (spreadActiveRef.current) void applySpreadPositions()
      return
    }
    if (!prevFrozenRef.current) return
    prevFrozenRef.current = false
    for (const node of storeRef.current.nodes) {
      node.fx = undefined
      node.fy = undefined
    }
    if (graph && storeRef.current.nodes.length > 0) graph.d3ReheatSimulation()
  }, [layoutFrozen, applySpreadPositions])

  useEffect(() => {
    const was = prevSpreadRef.current
    prevSpreadRef.current = spreadActive
    if (spreadActive === was) return
    if (frozenRef.current) {
      if (spreadActive) void applySpreadPositions()
      return
    }
    const graph = graphRef.current
    if (graph && storeRef.current.nodes.length > 0) graph.d3ReheatSimulation()
  }, [spreadActive, applySpreadPositions])

  // Pan-on-select: a newly selected node is centred smoothly (zoom
  // A view-mode change is a new framing context: frame once on each
  // transition into a view (overview <-> focussed), never again within
  // it. The focussed side already arms the settled-fit below; the
  // overview side must refit too or the snapshot captured in the
  // focussed view is restored over the whole corpus on Back. The
  // snapshot is dropped on transition so no batch can resurrect the
  // previous view's camera; declared after the restore effect so the
  // fit wins within the commit.
  const prevCenterIdRef = useRef(centerId)
  useEffect(() => {
    const prev = prevCenterIdRef.current
    if (prev === centerId) return
    prevCenterIdRef.current = centerId
    cameraSnapshot.current = null
    loadingFitDoneRef.current = false
    loadSettleFitPendingRef.current = false
    settleReheatedRef.current = false
    lastWidenTargetRef.current = null
    // Arm the one-time settled fit for the new view (overview return
    // included): onEngineStop fits once the new view's layout has
    // settled, instead of fitting the bounds the previous view left
    // the nodes in. User pan/zoom inside the view still wins because
    // the fit fires once and the snapshot takes over from there.
    autoFitPending.current = true
    autoFitImmediate.current = false
  }, [centerId])

  // unchanged unless it was off-screen and too small to read).
  // Declared after the snapshot-restore effect so it wins within a
  // commit; the next batch snapshot then preserves the panned camera.
  useEffect(() => {
    const prev = prevSelectedRef.current
    prevSelectedRef.current = selectedId
    if (!selectedId || selectedId === prev) return
    // A selection landing on drag release (click after dragging the
    // node itself) must not yank the camera: the node is already
    // under the cursor.
    if (Date.now() - lastDragEndAtRef.current < 500) return
    const graph = graphRef.current
    const node = storeRef.current.nodeById.get(selectedId)
    if (!graph || !node || typeof node.x !== 'number' || typeof node.y !== 'number') return
    // Plan/task selection never moves the camera: those details open
    // in place, and focussing them is the explicit detail control.
    if (node.type === 'plan' || node.type === 'task') return
    try {
      const screen = graph.graph2ScreenCoords(node.x, node.y)
      const margin = 48
      const offscreen =
        screen.x < margin ||
        screen.x > size.width - margin ||
        screen.y < margin ||
        screen.y > size.height - margin
      graph.centerAt(node.x, node.y, 600)
      if (offscreen) {
        const k = graph.zoom()
        const r = drawRadius(node, k)
        if (r > 0 && r < 10) {
          graph.zoom(Math.min(3, k * (10 / r)), 600)
        }
      }
    } catch {
      // Camera not ready (canvas unsized): selection detail still opens.
    }
  }, [selectedId, size.width, size.height])

  useEffect(() => {
    if (centerId) autoFitPending.current = true
  }, [centerId])

  useEffect(() => {
    const onReframe = (): void => {
      graphRef.current?.zoomToFit(600, 72)
    }
    window.addEventListener('forgetful-ui:reframe-graph', onReframe)
    return () => window.removeEventListener('forgetful-ui:reframe-graph', onReframe)
  }, [])

  const activeId = hoveredId ?? selectedId
  const highlightedNodeIds = useMemo(() => {
    const ids = new Set<string>()
    if (activeId === null) return ids
    ids.add(activeId)
    for (const edge of edges) {
      const source = endpointId(edge.source)
      const target = endpointId(edge.target)
      if (source === activeId || target === activeId) {
        if (source !== null) ids.add(source)
        if (target !== null) ids.add(target)
      }
    }
    return ids
  }, [activeId, edges])

  function linkIsActive(link: GraphLink): boolean {
    if (activeId === null) return false
    return endpointId(link.source) === activeId || endpointId(link.target) === activeId
  }

  // The activity-access highlight is secondary to hover/selection:
  // it rings the accessed node and warms its edges, but wherever
  // the hover/selection highlight already applies, that colour wins.
  function linkIsAccess(link: GraphLink): boolean {
    if (accessHighlightId === null || linkIsActive(link)) return false
    return (
      endpointId(link.source) === accessHighlightId || endpointId(link.target) === accessHighlightId
    )
  }

  const drawNode = useMemo(
    () =>
      (node: GraphNode, context: CanvasRenderingContext2D, globalScale: number): void => {
        const x = node.x ?? 0
        const y = node.y ?? 0
        const radius = drawRadius(node, globalScale)
        const selected = node.id === selectedId
        const hovered = node.id === hoveredId
        const isCenter = node.id === centerId
        const highlighted = highlightedNodeIds.has(node.id)
        const accessHighlighted = node.id === accessHighlightId && !selected && !hovered
        const showLabel = shouldDrawNodeLabel(node, {
          selected,
          hovered,
          globalScale,
          accessHighlighted,
          annotationsHidden: hideAnnotations,
        })

        context.beginPath()
        context.arc(x, y, radius, 0, Math.PI * 2)
        context.fillStyle = nodeColorFor(node.type, dark)
        context.fill()
        context.lineWidth =
          selected || hovered
            ? 2.4
            : accessHighlighted
              ? 2.2
              : highlighted
                ? 1.8
                : isCenter
                  ? 1.7
                  : 1
        context.strokeStyle =
          selected || hovered
            ? highlight
            : accessHighlighted
              ? accessRing
              : highlighted
                ? ringHighlighted
                : isCenter
                  ? ringCenter
                  : ringDefault
        context.stroke()

        if (!hideAnnotations && accessHighlighted) {
          context.beginPath()
          context.arc(x, y, radius + 3.5, 0, Math.PI * 2)
          context.strokeStyle = accessRing
          context.lineWidth = 1.4
          context.stroke()
        } else if (!hideAnnotations && (isCenter || highlighted)) {
          context.beginPath()
          context.arc(x, y, radius + 3.5, 0, Math.PI * 2)
          context.strokeStyle = highlighted ? ringOuterHighlighted : ringOuterCenter
          context.lineWidth = 0.8
          context.stroke()
        }

        if (showLabel) {
          const fontSize = Math.max(3.2, 10 / globalScale)
          context.font = `${fontSize}px ui-sans-serif, system-ui, sans-serif`
          context.textAlign = 'center'
          context.textBaseline = 'top'
          context.fillStyle =
            selected || hovered ? labelBright : accessHighlighted ? accessRing : labelColor
          const limit = selected || hovered ? 34 : 24
          context.fillText(shorten(node.label, limit), x, y + radius + 3 / globalScale)
        }
      },
    [
      centerId,
      highlightedNodeIds,
      hoveredId,
      selectedId,
      dark,
      highlight,
      labelBright,
      labelColor,
      ringCenter,
      ringDefault,
      ringHighlighted,
      ringOuterCenter,
      ringOuterHighlighted,
      accessHighlightId,
      accessRing,
      hideAnnotations,
    ],
  )

  const drawPointer = useMemo(
    () =>
      (
        node: GraphNode,
        color: string,
        context: CanvasRenderingContext2D,
        globalScale: number,
      ): void => {
        context.beginPath()
        context.arc(
          node.x ?? 0,
          node.y ?? 0,
          drawRadius(node, globalScale) + 4 / Math.max(globalScale, 0.001),
          0,
          Math.PI * 2,
        )
        context.fillStyle = color
        context.fill()
      },
    [],
  )

  const linkTooltip = useMemo(() => {
    const labels = new Map(nodes.map((node) => [node.id, node.label]))
    return (link: GraphLink): ReactHTMLElement<HTMLElement> => {
      const element = document.createElement('span')
      const source = endpointId(link.source)
      const target = endpointId(link.target)
      const style = edgeGroupStyleFor(link.type)
      const subtype = edgeRelationshipSubtype(link)
      const label = style.id === 'other' ? `${style.label} (${link.type})` : style.label
      const ends = `${source === null ? 'unknown' : (labels.get(source) ?? source)} to ${
        target === null ? 'unknown' : (labels.get(target) ?? target)
      }`
      element.textContent = [ends, label, subtype].filter(Boolean).join(' · ')
      return element as unknown as ReactHTMLElement<HTMLElement>
    }
  }, [nodes])

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full"
      role="img"
      aria-label={`Knowledge graph with ${nodes.length} nodes and ${edges.length} edges`}
      data-access-highlight={
        accessHighlightId !== null && nodes.some((node) => node.id === accessHighlightId)
          ? accessHighlightId
          : undefined
      }
      data-layout-frozen={layoutFrozen || undefined}
      data-layout-spread={spreadActive || undefined}
      onPointerLeave={() => setHoveredId(null)}
      onPointerDown={() => {
        // Locked while loading: the attempt changes nothing (no
        // pause state, no cancelled reframing) and the load keeps
        // owning the camera until it completes.
        if (loading) return
        userInteractedRef.current = true
        depthRefitPendingRef.current = false
        loadSettleFitPendingRef.current = false
        settleReheatedRef.current = false
      }}
      onWheel={() => {
        if (loading) return
        userInteractedRef.current = true
        depthRefitPendingRef.current = false
        loadSettleFitPendingRef.current = false
        settleReheatedRef.current = false
      }}
    >
      {size.width > 0 && size.height > 0 && canvasSupported && (
        <ForceGraph2D<GraphNode, GraphLink>
          ref={graphRef}
          width={size.width}
          height={size.height}
          graphData={graphData}
          backgroundColor={boardBg}
          onRenderFramePre={(context) => {
            // The library already paints its backgroundColor, so this fill
            // changes nothing on screen; it only makes the canvas pixels
            // themselves carry the background colour for image samplers.
            const { canvas } = context
            context.save()
            context.setTransform(1, 0, 0, 1, 0, 0)
            context.fillStyle = boardBg
            context.fillRect(0, 0, canvas.width, canvas.height)
            context.restore()
          }}
          nodeId="id"
          linkSource="source"
          linkTarget="target"
          nodeLabel={safeTooltipLabel}
          linkLabel={linkTooltip}
          nodeColor={(node) => nodeColorFor(node.type, dark)}
          nodeVal={(node) =>
            node.type === 'memory' ? 1 + node.importance / 4 : node.type === 'project' ? 4 : 1.4
          }
          nodeCanvasObjectMode={() => 'replace'}
          nodeCanvasObject={drawNode}
          nodePointerAreaPaint={drawPointer}
          linkColor={(link) =>
            linkIsActive(link)
              ? highlightLink
              : linkIsAccess(link)
                ? accessLink
                : withAlpha(
                    dark
                      ? edgeGroupStyleFor(link.type).color
                      : edgeGroupStyleFor(link.type).chromeColor,
                    0.55,
                  )
          }
          linkWidth={(link) =>
            linkIsActive(link) ? 1.8 : linkIsAccess(link) ? 2.2 : edgeGroupStyleFor(link.type).width
          }
          linkLineDash={(link) => {
            if (linkIsActive(link) || linkIsAccess(link)) return null
            return scaledDash(edgeGroupStyleFor(link.type).dash, zoomRef.current)
          }}
          linkDirectionalArrowLength={4}
          linkDirectionalArrowColor={(link) =>
            linkIsActive(link)
              ? highlightLink
              : linkIsAccess(link)
                ? accessLink
                : withAlpha(
                    dark
                      ? edgeGroupStyleFor(link.type).color
                      : edgeGroupStyleFor(link.type).chromeColor,
                    0.8,
                  )
          }
          linkDirectionalArrowRelPos={0.92}
          onNodeHover={(node) => setHoveredId(node ? String(node.id) : null)}
          onNodeDrag={(node, translate) => {
            if (!frozenRef.current) return
            const id = String(node.id)
            if (dragPullRef.current === null || dragPullRef.current.id !== id) {
              const store = storeRef.current
              const links = store.links.flatMap((link) => {
                const source = endpointId(link.source)
                const target = endpointId(link.target)
                return source !== null && target !== null ? [{ source, target }] : []
              })
              const base =
                frozenSnapshotRef.current ??
                new Map(
                  store.nodes.flatMap((n) =>
                    typeof n.x === 'number' && typeof n.y === 'number'
                      ? [[String(n.id), { x: n.x, y: n.y }]]
                      : [],
                  ),
                )
              dragPullRef.current = {
                id,
                factors: frozenDragPullFactors(id, links),
                base,
                draggedBase: base.get(id) ?? { x: translate.x, y: translate.y },
              }
            }
            const drag = dragPullRef.current
            // `translate` here is only the incremental step since
            // the last drag event, not an absolute position; the
            // drag vector comes from the node's own coordinates
            // against its drag-start base, so pulled neighbours
            // track the cursor (and reverse with it).
            const pulled = frozenDragPullPositions(
              drag.base,
              drag.factors,
              frozenDragDelta(
                {
                  x: typeof node.x === 'number' ? node.x : translate.x,
                  y: typeof node.y === 'number' ? node.y : translate.y,
                },
                drag.draggedBase,
              ),
            )
            for (const [neighbourId, pos] of pulled) {
              const neighbour = storeRef.current.nodeById.get(neighbourId)
              if (!neighbour) continue
              neighbour.x = pos.x
              neighbour.y = pos.y
              neighbour.fx = pos.x
              neighbour.fy = pos.y
            }
          }}
          onNodeDragEnd={(node) => {
            draggedIdsRef.current.add(String(node.id))
            lastDragEndAtRef.current = Date.now()
            // Frozen drop: pin at the release spot so there is no
            // spring-back when the library clears its drag pin.
            if (frozenRef.current && typeof node.x === 'number' && typeof node.y === 'number') {
              node.fx = node.x
              node.fy = node.y
              // The pull has landed: today's dragged arrangement is
              // the base for the next drag.
              frozenSnapshotRef.current = new Map(
                storeRef.current.nodes.flatMap((n) =>
                  typeof n.x === 'number' && typeof n.y === 'number'
                    ? [[String(n.id), { x: n.x, y: n.y }]]
                    : [],
                ),
              )
            }
            dragPullRef.current = null
          }}
          onNodeClick={(node) => {
            if (typeof node.id === 'string') onSelect(node.id)
          }}
          onZoom={(transform) => {
            zoomRef.current = transform.k
            if (containerRef.current) {
              const camera = `${transform.k}:${transform.x}:${transform.y}`
              containerRef.current.dataset.graphCamera = camera
            }
          }}
          onEngineStop={() => {
            const graph = graphRef.current
            if (!graph || loading) return
            const needsFit = autoFitPending.current || earlyRefitPending.current
            // A depth change fits here, once the new neighbourhood
            // has settled — growth and shrinkage alike — instead of
            // at the moment the depth changed, when only the old
            // layout existed to frame.
            const depthFit = depthRefitPendingRef.current
            // The load-completion fit lands here too: the handler
            // returns early while loading, so the first engine stop
            // after the load is the settled state every load mode
            // shares.
            const settleFit = loadSettleFitPendingRef.current
            if ((needsFit || depthFit || settleFit) && storeRef.current.nodes.length > 0) {
              autoFitPending.current = false
              earlyRefitPending.current = false
              depthRefitPendingRef.current = false
              loadSettleFitPendingRef.current = false
              settleReheatedRef.current = false
              lastWidenTargetRef.current = null
              // Glide to the settled fit unless it would clamp past
              // 1.5, which stays instant (the clamp reads zoom()).
              const bounds = graphBounds(storeRef.current.nodes)
              const hasSpread =
                bounds !== null && (bounds.maxX - bounds.minX > 0 || bounds.maxY - bounds.minY > 0)
              if (!hasSpread) {
                // A single placed node (or a coincident stack) has no
                // spread to fit: centre on the point at the clamped
                // zoom instead of asking the library to fit a zero
                // bbox (which leaves its max auto-zoom in place and
                // blocks further zoom-in).
                if (bounds !== null) {
                  graph.centerAt(
                    (bounds.minX + bounds.maxX) / 2,
                    (bounds.minY + bounds.maxY) / 2,
                    0,
                  )
                  graph.zoom(1.5, 0)
                }
                if (containerRef.current) containerRef.current.dataset.graphEngine = 'stopped'
                return
              }
              const fitK =
                bounds !== null && size.width > 0
                  ? fitZoomForBounds(bounds, size.width, size.height, 72)
                  : null
              if (fitK !== null && fitK > 1.5) {
                graph.zoomToFit(0, 72)
                graph.zoom(1.5, 0)
              } else {
                graph.zoomToFit(600, 72)
              }
            }
            if (containerRef.current) containerRef.current.dataset.graphEngine = 'stopped'
          }}
          cooldownTicks={loading ? 18 : 90}
          cooldownTime={3000}
          warmupTicks={0}
          d3AlphaDecay={0.035}
          d3VelocityDecay={0.32}
          minZoom={0.001}
          maxZoom={4}
          enableNodeDrag={!loading}
          enableZoomInteraction={!loading}
          enablePanInteraction={!loading}
        />
      )}
    </div>
  )
}
