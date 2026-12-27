import type { TaskSummaryRecord } from '../api/types'

export interface PlanDependencyInPlanEdge {
  kind: 'in-plan'
  from: number
  to: number
}

export interface PlanDependencyExternalEdge {
  kind: 'external'
  from: number
  to: number
}

export type PlanDependencyEdge = PlanDependencyInPlanEdge | PlanDependencyExternalEdge

export interface PlanDependencyNode {
  task: TaskSummaryRecord
  layer: number
  indexInLayer: number
}

export interface PlanDependencyGraphStats {
  totalTasks: number
  inPlanEdgeCount: number
  externalEdgeCount: number
  criticalPathDepth: number
}

export interface PlanDependencyGraphLayout {
  nodes: PlanDependencyNode[]
  edges: PlanDependencyEdge[]
  stats: PlanDependencyGraphStats
  hasCycle: boolean
  cyclicTaskIds: number[]
  layerCount: number
  maxNodesInLayer: number
}

export const PLAN_DEP_NODE_WIDTH = 176
export const PLAN_DEP_NODE_HEIGHT = 76
export const PLAN_DEP_LAYER_GAP = 88
export const PLAN_DEP_ROW_GAP = 14
export const PLAN_DEP_PADDING = 24
export const PLAN_DEP_SKIP_ARC_OFFSET = 44
export const PLAN_DEP_SKIP_LANE_STAGGER = 12
export const PLAN_DEP_SELF_LOOP_EXTENT = 40

function findStronglyConnectedComponents(
  taskIds: number[],
  inPlanAdj: Map<number, number[]>,
): number[][] {
  const index = new Map<number, number>()
  const lowlink = new Map<number, number>()
  const onStack = new Set<number>()
  const stack: number[] = []
  const sccs: number[][] = []
  let currentIndex = 0

  function strongConnect(v: number): void {
    index.set(v, currentIndex)
    lowlink.set(v, currentIndex)
    currentIndex += 1
    stack.push(v)
    onStack.add(v)

    for (const w of inPlanAdj.get(v) ?? []) {
      const vLow = lowlink.get(v) ?? 0
      if (!index.has(w)) {
        strongConnect(w)
        lowlink.set(v, Math.min(vLow, lowlink.get(w) ?? 0))
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(vLow, index.get(w) ?? 0))
      }
    }

    if (lowlink.get(v) === index.get(v)) {
      const component: number[] = []
      let w: number | undefined
      do {
        w = stack.pop()
        if (w === undefined) break
        onStack.delete(w)
        component.push(w)
      } while (w !== v)
      sccs.push(component.sort((a, b) => a - b))
    }
  }

  for (const id of [...taskIds].sort((a, b) => a - b)) {
    if (!index.has(id)) strongConnect(id)
  }
  return sccs
}

function computeCyclicTaskIds(
  tasks: TaskSummaryRecord[],
  inPlanAdj: Map<number, number[]>,
): Set<number> {
  const cyclic = new Set<number>()
  for (const task of tasks) {
    if ((task.dependency_ids ?? []).includes(task.id)) cyclic.add(task.id)
  }
  const taskIds = tasks.map((task) => task.id)
  for (const scc of findStronglyConnectedComponents(taskIds, inPlanAdj)) {
    if (scc.length >= 2) {
      for (const id of scc) cyclic.add(id)
    }
  }
  return cyclic
}

export function buildPlanDependencyGraph(tasks: TaskSummaryRecord[]): PlanDependencyGraphLayout {
  const taskById = new Map<number, TaskSummaryRecord>()
  for (const task of tasks) {
    taskById.set(task.id, task)
  }

  const edges: PlanDependencyEdge[] = []
  const inPlanAdj = new Map<number, number[]>()
  const inDegree = new Map<number, number>()

  for (const task of tasks) {
    inDegree.set(task.id, 0)
    inPlanAdj.set(task.id, [])
  }

  for (const task of tasks) {
    const depIds = [...new Set(task.dependency_ids ?? [])]
    for (const depId of depIds) {
      if (taskById.has(depId)) {
        edges.push({ kind: 'in-plan', from: depId, to: task.id })
        inPlanAdj.get(depId)?.push(task.id)
        inDegree.set(task.id, (inDegree.get(task.id) ?? 0) + 1)
      } else {
        edges.push({ kind: 'external', from: depId, to: task.id })
      }
    }
  }

  const cyclicTaskIdsSet = computeCyclicTaskIds(tasks, inPlanAdj)
  const cyclicTaskIds = [...cyclicTaskIdsSet].sort((a, b) => a - b)
  const hasCycle = cyclicTaskIds.length > 0

  const layer = new Map<number, number>()
  for (const task of tasks) {
    layer.set(task.id, 0)
  }

  const inDegreeWork = new Map(inDegree)

  let currentLayer = [...tasks]
    .filter((task) => (inDegreeWork.get(task.id) ?? 0) === 0)
    .map((task) => task.id)
    .sort((a, b) => a - b)

  while (currentLayer.length > 0) {
    const nextLayerIds = new Set<number>()
    for (const current of currentLayer) {
      const nextNodes = [...(inPlanAdj.get(current) ?? [])].sort((a, b) => a - b)
      for (const next of nextNodes) {
        if (!cyclicTaskIdsSet.has(next)) {
          const fromLayer = cyclicTaskIdsSet.has(current) ? 0 : (layer.get(current) ?? 0)
          layer.set(next, Math.max(layer.get(next) ?? 0, fromLayer + 1))
        }
        const nextDegree = (inDegreeWork.get(next) ?? 0) - 1
        inDegreeWork.set(next, nextDegree)
        if (nextDegree === 0) nextLayerIds.add(next)
      }
    }
    currentLayer = [...nextLayerIds].sort((a, b) => a - b)
  }

  for (const taskId of cyclicTaskIds) {
    layer.set(taskId, 0)
  }

  let layerAssignmentChanged = true
  while (layerAssignmentChanged) {
    layerAssignmentChanged = false
    for (const edge of edges) {
      if (edge.kind !== 'in-plan') continue
      if (cyclicTaskIdsSet.has(edge.to)) continue
      const fromLayer = cyclicTaskIdsSet.has(edge.from) ? 0 : (layer.get(edge.from) ?? 0)
      const nextLayer = Math.max(layer.get(edge.to) ?? 0, fromLayer + 1)
      if (nextLayer !== (layer.get(edge.to) ?? 0)) {
        layer.set(edge.to, nextLayer)
        layerAssignmentChanged = true
      }
    }
  }

  const byLayer = new Map<number, number[]>()
  for (const task of [...tasks].sort((a, b) => a.id - b.id)) {
    const taskLayer = layer.get(task.id) ?? 0
    const bucket = byLayer.get(taskLayer) ?? []
    bucket.push(task.id)
    byLayer.set(taskLayer, bucket)
  }

  const layers = [...byLayer.keys()].sort((a, b) => a - b)
  const nodes: PlanDependencyNode[] = []
  let maxNodesInLayer = 0
  for (const taskLayer of layers) {
    const ids = (byLayer.get(taskLayer) ?? []).sort((a, b) => a - b)
    maxNodesInLayer = Math.max(maxNodesInLayer, ids.length)
    ids.forEach((taskId, indexInLayer) => {
      const task = taskById.get(taskId)
      if (!task) return
      nodes.push({ task, layer: taskLayer, indexInLayer })
    })
  }

  const inPlanEdgeCount = edges.filter((edge) => edge.kind === 'in-plan').length
  const criticalPathDepth = layers.length > 0 ? Math.max(...layers) + 1 : 0

  return {
    nodes,
    edges,
    stats: {
      totalTasks: tasks.length,
      inPlanEdgeCount,
      externalEdgeCount: edges.length - inPlanEdgeCount,
      criticalPathDepth,
    },
    hasCycle,
    cyclicTaskIds,
    layerCount: layers.length > 0 ? Math.max(...layers) + 1 : 0,
    maxNodesInLayer,
  }
}

export function nodePosition(node: PlanDependencyNode): { x: number; y: number } {
  return {
    x: PLAN_DEP_PADDING + node.layer * (PLAN_DEP_NODE_WIDTH + PLAN_DEP_LAYER_GAP),
    y: PLAN_DEP_PADDING + node.indexInLayer * (PLAN_DEP_NODE_HEIGHT + PLAN_DEP_ROW_GAP),
  }
}

function intermediateNodeYs(
  layout: PlanDependencyGraphLayout,
  fromLayer: number,
  toLayer: number,
): number[] {
  const ys: number[] = []
  for (const node of layout.nodes) {
    if (node.layer > fromLayer && node.layer < toLayer) {
      const { y } = nodePosition(node)
      ys.push(y, y + PLAN_DEP_NODE_HEIGHT)
    }
  }
  return ys
}

function skipEdgeKey(edge: PlanDependencyInPlanEdge): string {
  return `${edge.from}-${edge.to}`
}

function buildSkipEdgeLaneMap(
  layout: PlanDependencyGraphLayout,
  nodeById: Map<number, PlanDependencyNode>,
): Map<string, number> {
  const laneByEdge = new Map<string, number>()
  const aboveEdges: PlanDependencyInPlanEdge[] = []
  const belowEdges: PlanDependencyInPlanEdge[] = []

  let globalMinY = Number.POSITIVE_INFINITY
  let globalMaxY = Number.NEGATIVE_INFINITY
  for (const node of layout.nodes) {
    const { y } = nodePosition(node)
    globalMinY = Math.min(globalMinY, y)
    globalMaxY = Math.max(globalMaxY, y + PLAN_DEP_NODE_HEIGHT)
  }
  if (!Number.isFinite(globalMinY)) {
    globalMinY = PLAN_DEP_PADDING
    globalMaxY = PLAN_DEP_PADDING + PLAN_DEP_NODE_HEIGHT
  }

  for (const edge of layout.edges) {
    if (edge.kind !== 'in-plan') continue
    if (edge.from === edge.to) continue
    const fromNode = nodeById.get(edge.from)
    const toNode = nodeById.get(edge.to)
    if (!fromNode || !toNode) continue
    if (toNode.layer - fromNode.layer <= 1) continue

    const intermediateYs = intermediateNodeYs(layout, fromNode.layer, toNode.layer)
    const fromPos = nodePosition(fromNode)
    const toPos = nodePosition(toNode)
    const y1 = fromPos.y + PLAN_DEP_NODE_HEIGHT / 2
    const y2 = toPos.y + PLAN_DEP_NODE_HEIGHT / 2
    const minMid = intermediateYs.length > 0 ? Math.min(...intermediateYs) : Math.min(y1, y2)
    const maxMid = intermediateYs.length > 0 ? Math.max(...intermediateYs) : Math.max(y1, y2)
    const aboveRoom = minMid - globalMinY
    const belowRoom = globalMaxY - maxMid
    if (aboveRoom >= belowRoom) {
      aboveEdges.push(edge)
    } else {
      belowEdges.push(edge)
    }
  }

  const sortSkipEdges = (a: PlanDependencyInPlanEdge, b: PlanDependencyInPlanEdge) => {
    const aFrom = nodeById.get(a.from)
    const bFrom = nodeById.get(b.from)
    const aY = aFrom ? nodePosition(aFrom).y : 0
    const bY = bFrom ? nodePosition(bFrom).y : 0
    if (aY !== bY) return aY - bY
    return a.from - b.from || a.to - b.to
  }

  aboveEdges.sort(sortSkipEdges)
  belowEdges.sort(sortSkipEdges)

  const assignLanes = (edges: PlanDependencyInPlanEdge[], direction: 'above' | 'below') => {
    edges.forEach((edge, index) => {
      const fromNode = nodeById.get(edge.from)
      const toNode = nodeById.get(edge.to)
      if (!fromNode || !toNode) return
      const intermediateYs = intermediateNodeYs(layout, fromNode.layer, toNode.layer)
      const fromPos = nodePosition(fromNode)
      const toPos = nodePosition(toNode)
      const y1 = fromPos.y + PLAN_DEP_NODE_HEIGHT / 2
      const y2 = toPos.y + PLAN_DEP_NODE_HEIGHT / 2
      const minMid = intermediateYs.length > 0 ? Math.min(...intermediateYs) : Math.min(y1, y2)
      const maxMid = intermediateYs.length > 0 ? Math.max(...intermediateYs) : Math.max(y1, y2)
      const stagger = index * PLAN_DEP_SKIP_LANE_STAGGER
      const laneY =
        direction === 'above'
          ? minMid - PLAN_DEP_SKIP_ARC_OFFSET - stagger
          : maxMid + PLAN_DEP_SKIP_ARC_OFFSET + stagger
      laneByEdge.set(skipEdgeKey(edge), laneY)
    })
  }

  assignLanes(aboveEdges, 'above')
  assignLanes(belowEdges, 'below')
  return laneByEdge
}

/** Conservative margin so cubic segments stay inside the padded viewBox (no path sampling). */
const PLAN_DEP_CURVE_MARGIN = 3

function includePathPoint(
  includeCoord: (x: number, y: number) => void,
  x: number,
  y: number,
): void {
  includeCoord(x, y)
}

function includeInPlanEdgeAnalyticalBounds(
  layout: PlanDependencyGraphLayout,
  edge: PlanDependencyInPlanEdge,
  nodeById: Map<number, PlanDependencyNode>,
  includeCoord: (x: number, y: number) => void,
): void {
  const fromNode = nodeById.get(edge.from)
  const toNode = nodeById.get(edge.to)
  if (!fromNode || !toNode) return

  const from = nodePosition(fromNode)
  const to = nodePosition(toNode)
  const x1 = from.x + PLAN_DEP_NODE_WIDTH
  const y1 = from.y + PLAN_DEP_NODE_HEIGHT / 2
  const x2 = to.x
  const y2 = to.y + PLAN_DEP_NODE_HEIGHT / 2

  if (edge.from === edge.to) {
    const loopX = from.x + PLAN_DEP_NODE_WIDTH
    const midY = from.y + PLAN_DEP_NODE_HEIGHT / 2
    const extent = PLAN_DEP_SELF_LOOP_EXTENT
    includePathPoint(includeCoord, loopX, midY)
    includePathPoint(includeCoord, loopX + extent, midY - extent)
    includePathPoint(includeCoord, loopX + extent, midY + extent)
    return
  }

  const layerSpan = toNode.layer - fromNode.layer
  if (layerSpan > 1) {
    const laneMap = skipEdgeLaneMap(layout, nodeById)
    const laneY =
      laneMap.get(skipEdgeKey(edge)) ?? from.y + PLAN_DEP_NODE_HEIGHT / 2 - PLAN_DEP_SKIP_ARC_OFFSET
    const gapInset = PLAN_DEP_LAYER_GAP * 0.25
    const firstGapCenter = x1 + PLAN_DEP_LAYER_GAP / 2
    const lastGapCenter = x2 - PLAN_DEP_LAYER_GAP / 2
    includePathPoint(includeCoord, x1, y1)
    includePathPoint(includeCoord, x1 + gapInset, y1)
    includePathPoint(includeCoord, firstGapCenter, y1)
    includePathPoint(includeCoord, firstGapCenter, laneY)
    includePathPoint(includeCoord, lastGapCenter, laneY)
    includePathPoint(includeCoord, x2 - gapInset, y2)
    includePathPoint(includeCoord, x2, y2)
    return
  }

  const bend = Math.max(28, (x2 - x1) * 0.45)
  includePathPoint(includeCoord, x1, y1)
  includePathPoint(includeCoord, x1 + bend, y1)
  includePathPoint(includeCoord, x2 - bend, y2)
  includePathPoint(includeCoord, x2, y2)
}

export interface PlanDependencyEdgeGeometry {
  d: string
  selfLoop: boolean
}

const skipEdgeLaneMapCache: WeakMap<PlanDependencyGraphLayout, Map<string, number>> = new WeakMap()

function skipEdgeLaneMap(
  layout: PlanDependencyGraphLayout,
  nodeById: Map<number, PlanDependencyNode>,
): Map<string, number> {
  let cached = skipEdgeLaneMapCache.get(layout)
  if (!cached) {
    cached = buildSkipEdgeLaneMap(layout, nodeById)
    skipEdgeLaneMapCache.set(layout, cached)
  }
  return cached
}

export function planDependencyEdgeGeometry(
  layout: PlanDependencyGraphLayout,
  edge: PlanDependencyInPlanEdge,
  nodeById: Map<number, PlanDependencyNode>,
): PlanDependencyEdgeGeometry | null {
  const fromNode = nodeById.get(edge.from)
  const toNode = nodeById.get(edge.to)
  if (!fromNode || !toNode) return null

  const from = nodePosition(fromNode)
  const to = nodePosition(toNode)

  if (edge.from === edge.to) {
    const loopX = from.x + PLAN_DEP_NODE_WIDTH
    const midY = from.y + PLAN_DEP_NODE_HEIGHT / 2
    const extent = PLAN_DEP_SELF_LOOP_EXTENT
    const d = `M ${loopX} ${midY} C ${loopX + extent} ${midY - extent}, ${loopX + extent} ${midY + extent}, ${loopX} ${midY}`
    return { d, selfLoop: true }
  }

  const x1 = from.x + PLAN_DEP_NODE_WIDTH
  const y1 = from.y + PLAN_DEP_NODE_HEIGHT / 2
  const x2 = to.x
  const y2 = to.y + PLAN_DEP_NODE_HEIGHT / 2
  const layerSpan = toNode.layer - fromNode.layer

  if (layerSpan > 1) {
    const laneMap = skipEdgeLaneMap(layout, nodeById)
    const laneY =
      laneMap.get(skipEdgeKey(edge)) ?? from.y + PLAN_DEP_NODE_HEIGHT / 2 - PLAN_DEP_SKIP_ARC_OFFSET
    const gapInset = PLAN_DEP_LAYER_GAP * 0.25
    const firstGapCenter = x1 + PLAN_DEP_LAYER_GAP / 2
    const lastGapCenter = x2 - PLAN_DEP_LAYER_GAP / 2
    const d = [
      `M ${x1} ${y1}`,
      `C ${x1 + gapInset} ${y1}, ${firstGapCenter} ${y1}, ${firstGapCenter} ${laneY}`,
      `L ${lastGapCenter} ${laneY}`,
      `C ${lastGapCenter} ${laneY}, ${x2 - gapInset} ${y2}, ${x2} ${y2}`,
    ].join(' ')
    return { d, selfLoop: false }
  }

  const bend = Math.max(28, (x2 - x1) * 0.45)
  const d = `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`
  return { d, selfLoop: false }
}

export interface PlanDependencyGraphDimensions {
  width: number
  height: number
  viewBoxX: number
  viewBoxY: number
}

export function planDependencyGraphDimensions(
  layout: PlanDependencyGraphLayout,
): PlanDependencyGraphDimensions {
  const nodeById = new Map(layout.nodes.map((node) => [node.task.id, node]))

  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY

  const includeRect = (x: number, y: number, w: number, h: number) => {
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x + w)
    maxY = Math.max(maxY, y + h)
  }

  for (const node of layout.nodes) {
    const { x, y } = nodePosition(node)
    includeRect(x, y, PLAN_DEP_NODE_WIDTH, PLAN_DEP_NODE_HEIGHT)
    if (layout.cyclicTaskIds.includes(node.task.id)) {
      includeRect(
        x + PLAN_DEP_NODE_WIDTH,
        y - 8,
        PLAN_DEP_SELF_LOOP_EXTENT,
        PLAN_DEP_NODE_HEIGHT + 16,
      )
    }
  }

  const includeCoord = (x: number, y: number) => {
    const pad = PLAN_DEP_CURVE_MARGIN
    minX = Math.min(minX, x - pad)
    minY = Math.min(minY, y - pad)
    maxX = Math.max(maxX, x + pad)
    maxY = Math.max(maxY, y + pad)
  }

  const laneMap = skipEdgeLaneMap(layout, nodeById)
  for (const laneY of laneMap.values()) {
    includeCoord(PLAN_DEP_PADDING, laneY)
    const maxLayer = Math.max(0, layout.layerCount - 1)
    const maxXCoord =
      PLAN_DEP_PADDING + maxLayer * (PLAN_DEP_NODE_WIDTH + PLAN_DEP_LAYER_GAP) + PLAN_DEP_NODE_WIDTH
    includeCoord(maxXCoord, laneY)
  }

  for (const edge of layout.edges) {
    if (edge.kind !== 'in-plan') continue
    includeInPlanEdgeAnalyticalBounds(layout, edge, nodeById, includeCoord)
  }

  if (!Number.isFinite(minX)) {
    return { width: 320, height: 120, viewBoxX: 0, viewBoxY: 0 }
  }

  minX -= PLAN_DEP_PADDING
  minY -= PLAN_DEP_PADDING
  maxX += PLAN_DEP_PADDING
  maxY += PLAN_DEP_PADDING

  return {
    viewBoxX: minX,
    viewBoxY: minY,
    width: maxX - minX,
    height: maxY - minY,
  }
}

export function directDependencyHighlightIds(
  tasks: TaskSummaryRecord[],
  selectedTaskId: number | null,
): Set<number> {
  const highlighted = new Set<number>()
  if (selectedTaskId === null) return highlighted
  highlighted.add(selectedTaskId)
  const taskById = new Map(tasks.map((task) => [task.id, task]))
  const selected = taskById.get(selectedTaskId)
  if (selected) {
    for (const depId of selected.dependency_ids ?? []) {
      if (taskById.has(depId)) highlighted.add(depId)
    }
  }
  for (const task of tasks) {
    if ((task.dependency_ids ?? []).includes(selectedTaskId)) highlighted.add(task.id)
  }
  return highlighted
}

export function downstreamDependentIds(tasks: TaskSummaryRecord[], taskId: number): number[] {
  return tasks
    .filter((task) => (task.dependency_ids ?? []).includes(taskId))
    .map((task) => task.id)
    .sort((a, b) => a - b)
}

export function upstreamDependencyIds(tasks: TaskSummaryRecord[], taskId: number): number[] {
  const taskById = new Map(tasks.map((task) => [task.id, task]))
  const task = taskById.get(taskId)
  if (!task) return []
  return (task.dependency_ids ?? []).filter((depId) => taskById.has(depId)).sort((a, b) => a - b)
}

export function isCyclicTask(layout: PlanDependencyGraphLayout, taskId: number): boolean {
  return layout.cyclicTaskIds.includes(taskId)
}
