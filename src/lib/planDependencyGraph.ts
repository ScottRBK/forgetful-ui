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
  totalDependencyEdges: number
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
export const PLAN_DEP_SELF_LOOP_EXTENT = 40

function pushSorted(queue: number[], id: number): void {
  let lo = 0
  let hi = queue.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    const midValue = queue[mid]
    if (midValue === undefined || midValue < id) lo = mid + 1
    else hi = mid
  }
  queue.splice(lo, 0, id)
}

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
    layer.set(task.id, cyclicTaskIdsSet.has(task.id) ? 0 : 0)
  }

  const queue: number[] = []
  const inDegreeWork = new Map(inDegree)

  for (const task of [...tasks].sort((a, b) => a.id - b.id)) {
    if ((inDegreeWork.get(task.id) ?? 0) === 0) pushSorted(queue, task.id)
  }

  const order: number[] = []
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === undefined) break
    order.push(current)
    const nextNodes = [...(inPlanAdj.get(current) ?? [])].sort((a, b) => a - b)
    for (const next of nextNodes) {
      if (!cyclicTaskIdsSet.has(next)) {
        const fromLayer = cyclicTaskIdsSet.has(current) ? 0 : (layer.get(current) ?? 0)
        layer.set(next, Math.max(layer.get(next) ?? 0, fromLayer + 1))
      }
      const nextDegree = (inDegreeWork.get(next) ?? 0) - 1
      inDegreeWork.set(next, nextDegree)
      if (nextDegree === 0) pushSorted(queue, next)
    }
  }

  for (const taskId of cyclicTaskIds) {
    layer.set(taskId, 0)
  }

  for (const edge of edges) {
    if (edge.kind !== 'in-plan') continue
    if (cyclicTaskIdsSet.has(edge.to)) continue
    const fromLayer = cyclicTaskIdsSet.has(edge.from) ? 0 : (layer.get(edge.from) ?? 0)
    layer.set(edge.to, Math.max(layer.get(edge.to) ?? 0, fromLayer + 1))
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
      totalDependencyEdges: edges.length,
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

export interface PlanDependencyEdgeGeometry {
  d: string
  selfLoop: boolean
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
    const intermediateYs = intermediateNodeYs(layout, fromNode.layer, toNode.layer)
    const minMid = intermediateYs.length > 0 ? Math.min(...intermediateYs) : Math.min(y1, y2)
    const maxMid = intermediateYs.length > 0 ? Math.max(...intermediateYs) : Math.max(y1, y2)
    const aboveRoom = minMid - PLAN_DEP_PADDING
    const belowRoom =
      planDependencyGraphBaseDimensions(layout).baseHeight - maxMid - PLAN_DEP_PADDING
    const routeAbove = aboveRoom >= belowRoom
    const arcY = routeAbove ? minMid - PLAN_DEP_SKIP_ARC_OFFSET : maxMid + PLAN_DEP_SKIP_ARC_OFFSET
    const midX = (x1 + x2) / 2
    const d = `M ${x1} ${y1} C ${midX} ${arcY}, ${midX} ${arcY}, ${x2} ${y2}`
    return { d, selfLoop: false }
  }

  const bend = Math.max(28, (x2 - x1) * 0.45)
  const d = `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`
  return { d, selfLoop: false }
}

function parseCubicExtents(d: string): { minY: number; maxY: number; maxX: number } {
  const numbers = d.match(/-?\d*\.?\d+/g)?.map(Number) ?? []
  let minY = Number.POSITIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  let maxX = 0
  for (const n of numbers) {
    if (Number.isNaN(n)) continue
    maxX = Math.max(maxX, n)
  }
  for (let i = 0; i < numbers.length; i += 2) {
    const y = numbers[i + 1]
    if (y === undefined) break
    minY = Math.min(minY, y)
    maxY = Math.max(maxY, y)
  }
  if (!Number.isFinite(minY)) minY = 0
  if (!Number.isFinite(maxY)) maxY = 0
  return { minY, maxY, maxX }
}

function planDependencyGraphBaseDimensions(layout: PlanDependencyGraphLayout): {
  baseWidth: number
  baseHeight: number
} {
  if (layout.nodes.length === 0) {
    return { baseWidth: 320, baseHeight: 120 }
  }
  const baseWidth =
    PLAN_DEP_PADDING * 2 +
    Math.max(1, layout.layerCount) * PLAN_DEP_NODE_WIDTH +
    Math.max(0, layout.layerCount - 1) * PLAN_DEP_LAYER_GAP
  const baseHeight =
    PLAN_DEP_PADDING * 2 +
    layout.maxNodesInLayer * PLAN_DEP_NODE_HEIGHT +
    Math.max(0, layout.maxNodesInLayer - 1) * PLAN_DEP_ROW_GAP
  return { baseWidth, baseHeight }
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

  for (const edge of layout.edges) {
    if (edge.kind !== 'in-plan') continue
    const geom = planDependencyEdgeGeometry(layout, edge, nodeById)
    if (!geom) continue
    const extents = parseCubicExtents(geom.d)
    minY = Math.min(minY, extents.minY)
    maxY = Math.max(maxY, extents.maxY)
    maxX = Math.max(maxX, extents.maxX)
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
