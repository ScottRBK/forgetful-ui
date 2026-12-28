import { useEffect } from 'react'
import { ApiError, isAbortError } from '../../api/client'
import type { NodeDetail } from '../../api/types'
import { nodeNumber } from '../../lib/format'
import type { NodeDetailState } from './state'
import {
  ActivityStreamContext,
  type ActivityStreamValue,
  errorMessage,
  type GraphActivityScope,
} from './state'

const MUTATION_ACTIONS = new Set(['created', 'updated', 'deleted'])

import { type ReactNode, useCallback, useMemo, useRef, useState } from 'react'
import { getNodeDetail, getSubgraph } from '../../api/client'
import type {
  ActivityStreamFrame,
  GraphNodeRecord,
  GraphNodeType,
  SubgraphEdge,
} from '../../api/types'
import { useActivityStream } from '../../hooks/useActivityStream'
import { type CapabilityState, featureState } from '../../hooks/useCapabilities'
import { asString } from '../../lib/format'
import { type EdgeGroupId, edgeGroupFor } from '../../lib/graphEdges'
import { isGraphNodeType } from '../../lib/graphStyle'

export interface GraphPatchState {
  baseKey: string
  upserts: Map<string, GraphNodeRecord>
  removedIds: Set<string>
  addedNodes: GraphNodeRecord[]
  addedEdges: SubgraphEdge[]
  removedEdgeIds: Set<string>
  removedLinks: Set<string>
}

export function emptyPatchState(baseKey: string): GraphPatchState {
  return {
    baseKey,
    upserts: new Map(),
    removedIds: new Set(),
    addedNodes: [],
    addedEdges: [],
    removedEdgeIds: new Set(),
    removedLinks: new Set(),
  }
}

export function linkPairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`
}

/**
 * The node an activity frame reports as accessed, for the brief
 * access highlight: a single-record read/query/access frame naming
 * a graph node type. Collection-wide read/query frames (entity 0
 * with a result count) name no node and highlight nothing.
 */
export function accessHighlightNodeId(frame: ActivityStreamFrame): string | null {
  if (frame.action !== 'read' && frame.action !== 'queried' && frame.action !== 'accessed')
    return null
  if (frame.entity_id === 0 || !isGraphNodeType(frame.entity_type)) return null
  return `${frame.entity_type}_${frame.entity_id}`
}

export function snapshotRecord(frame: ActivityStreamFrame): GraphNodeRecord | null {
  const snapshot = frame.snapshot
  if (!snapshot || !isGraphNodeType(frame.entity_type)) return null
  const field =
    frame.entity_type === 'file'
      ? 'filename'
      : frame.entity_type === 'project' ||
          frame.entity_type === 'skill' ||
          frame.entity_type === 'entity'
        ? 'name'
        : 'title'
  const label = snapshot[field] ?? snapshot.title ?? snapshot.name
  if (typeof label !== 'string' || label === '') return null
  return {
    id: `${frame.entity_type}_${frame.entity_id}`,
    type: frame.entity_type,
    label,
    data: snapshot,
  }
}

export function useMergedGraph({
  nodes,
  edges,
  hiddenEdgeGroups,
  hiddenNodeTypes,
  scope,
}: {
  nodes: GraphNodeRecord[]
  edges: SubgraphEdge[]
  hiddenEdgeGroups: readonly EdgeGroupId[]
  hiddenNodeTypes: readonly GraphNodeType[]
  scope: GraphActivityScope
}) {
  const baseNodeIdsKey = useMemo(
    () =>
      nodes
        .map((node) => node.id)
        .sort()
        .join('\n'),
    [nodes],
  )
  const [patchState, setPatchState] = useState<GraphPatchState>(() =>
    emptyPatchState(baseNodeIdsKey),
  )
  const [leftOutCount, setLeftOutCount] = useState(0)
  if (patchState.baseKey !== baseNodeIdsKey) {
    setPatchState(emptyPatchState(baseNodeIdsKey))
    setLeftOutCount(0)
  }
  const scopeRef = useRef(scope)
  scopeRef.current = scope

  // Reference-stable merged arrays: when a recomputation lands on the very
  // same element references, the previous array is handed back unchanged.
  // Fresh-but-equal arrays are what reheated the force simulation and
  // refitted the camera on merges that changed nothing.
  const lastMergedNodesRef = useRef<GraphNodeRecord[]>([])
  const mergedNodes = useMemo(() => {
    const byId = new Map<string, GraphNodeRecord>()
    const hiddenTypes = new Set(hiddenNodeTypes)
    for (const node of nodes) {
      if (patchState.removedIds.has(node.id)) continue
      const patched = patchState.upserts.get(node.id) ?? node
      if (!hiddenTypes.has(patched.type) && !byId.has(patched.id)) byId.set(patched.id, patched)
    }
    for (const node of patchState.addedNodes) {
      if (
        !patchState.removedIds.has(node.id) &&
        !hiddenTypes.has(node.type) &&
        !byId.has(node.id)
      ) {
        byId.set(node.id, patchState.upserts.get(node.id) ?? node)
      }
    }
    const next = Array.from(byId.values())
    const previous = lastMergedNodesRef.current
    if (previous.length === next.length && previous.every((node, index) => node === next[index])) {
      return previous
    }
    lastMergedNodesRef.current = next
    return next
  }, [nodes, hiddenNodeTypes, patchState])
  const lastMergedEdgesRef = useRef<SubgraphEdge[]>([])
  const mergedEdges = useMemo(() => {
    const ids = new Set(mergedNodes.map((node) => node.id))
    const hiddenGroups = new Set(hiddenEdgeGroups)
    const byId = new Map<string, SubgraphEdge>()
    for (const edge of edges) {
      if (byId.has(edge.id) || patchState.removedEdgeIds.has(edge.id)) continue
      if (patchState.removedLinks.has(linkPairKey(edge.source, edge.target))) continue
      if (!ids.has(edge.source) || !ids.has(edge.target)) continue
      if (hiddenGroups.has(edgeGroupFor(edge.type))) continue
      byId.set(edge.id, edge)
    }
    for (const edge of patchState.addedEdges) {
      if (byId.has(edge.id) || patchState.removedEdgeIds.has(edge.id)) continue
      if (patchState.removedLinks.has(linkPairKey(edge.source, edge.target))) continue
      if (!ids.has(edge.source) || !ids.has(edge.target)) continue
      if (hiddenGroups.has(edgeGroupFor(edge.type))) continue
      byId.set(edge.id, edge)
    }
    const next = Array.from(byId.values())
    const previous = lastMergedEdgesRef.current
    if (previous.length === next.length && previous.every((edge, index) => edge === next[index])) {
      return previous
    }
    lastMergedEdgesRef.current = next
    return next
  }, [edges, mergedNodes, hiddenEdgeGroups, patchState])

  const mergedRef = useRef(mergedNodes)
  mergedRef.current = mergedNodes
  const edgesRef = useRef(mergedEdges)
  edgesRef.current = mergedEdges

  /**
   * Apply one debounced batch of activity frames as patches — never a
   * full reload. Payload-complete updates/deletes/links patch locally
   * with zero requests; partial updates fall back to one targeted detail
   * fetch per record; creations (and link creations between drawn
   * records) fetch one bounded depth-1 subgraph for their links.
   */
  const applyActivityBatch = useCallback(
    async (frames: ActivityStreamFrame[]) => {
      const scopeNow = scopeRef.current
      const baseKeyAtStart = baseNodeIdsKey
      const presentIds = new Set(mergedRef.current.map((node) => node.id))
      const presentEdges = edgesRef.current
      const hiddenTypes = new Set(hiddenNodeTypes)
      const upserts = new Map<string, GraphNodeRecord>()
      const removedIds = new Set<string>()
      const addedNodes: GraphNodeRecord[] = []
      const addedEdges: SubgraphEdge[] = []
      const removedEdgeIds = new Set<string>()
      const removedLinks = new Set<string>()
      const detailFetches = new Map<string, { type: GraphNodeType; id: number }>()
      let leftOutDelta = 0
      let projectedCount = presentIds.size

      const typeAllowed = (type: GraphNodeType) =>
        !hiddenTypes.has(type) &&
        (scopeNow.includedTypes === null || scopeNow.includedTypes.has(type))
      const projectAllowed = (node: GraphNodeRecord): boolean => {
        const scoped = scopeNow.scopedProjectId
        if (scoped === null) return true
        if (node.type === 'project') return node.id === `project_${scoped}`
        const projectIds = node.data.project_ids
        if (Array.isArray(projectIds)) return projectIds.includes(scoped)
        return node.data.project_id === scoped
      }
      const fetchNodeDetail = async (type: GraphNodeType, id: number) => {
        try {
          const detail = await getNodeDetail(type, id)
          const label =
            asString(detail.title) ??
            asString(detail.name) ??
            asString(detail.filename) ??
            `${type} #${id}`
          return { id: `${type}_${id}`, type, label, data: detail } satisfies GraphNodeRecord
        } catch {
          return null
        }
      }

      for (const frame of [...frames].sort((a, b) => a.seq - b.seq)) {
        if (!MUTATION_ACTIONS.has(frame.action)) continue
        const payload = frame.snapshot ?? frame.metadata ?? {}
        const directId = `${frame.entity_type}_${frame.entity_id}`
        const isLinkLike =
          frame.entity_type === 'link' ||
          frame.entity_type === 'entity_memory_link' ||
          frame.entity_type === 'entity_project_link' ||
          frame.entity_type === 'entity_relationship'
        const endpointIds = (): string[] => {
          const ids: string[] = []
          const num = (key: string, type: string) => {
            const v = payload[key]
            if (typeof v === 'number') ids.push(`${type}_${v}`)
          }
          num('source_id', 'memory')
          num('target_id', 'memory')
          num('source_entity_id', 'entity')
          num('target_entity_id', 'entity')
          num('entity_id', frame.entity_type)
          num('memory_id', 'memory')
          num('project_id', 'project')
          return ids
        }

        if (frame.action === 'deleted') {
          if (isLinkLike) {
            const [a, b] = endpointIds()
            if (a && b) removedLinks.add(linkPairKey(a, b))
          } else if (frame.entity_type === 'criterion' || frame.entity_type === 'task_dependency') {
            const taskId = payload.task_id
            if (typeof taskId === 'number' && presentIds.has(`task_${taskId}`)) {
              detailFetches.set(`task_${taskId}`, { type: 'task', id: taskId })
            }
          } else if (presentIds.has(directId)) {
            removedIds.add(directId)
            upserts.delete(directId)
            projectedCount -= 1
          }
          continue
        }

        if (frame.action === 'updated') {
          if (isLinkLike) continue
          if (frame.entity_type === 'criterion' || frame.entity_type === 'task_dependency') {
            const taskId = payload.task_id
            if (typeof taskId === 'number' && presentIds.has(`task_${taskId}`)) {
              detailFetches.set(`task_${taskId}`, { type: 'task', id: taskId })
            }
            continue
          }
          if (!presentIds.has(directId) || removedIds.has(directId)) continue
          const fromPayload = snapshotRecord(frame)
          if (fromPayload !== null) {
            const existing = mergedRef.current.find((node) => node.id === directId)
            upserts.set(directId, { ...fromPayload, depth: existing?.depth })
          } else if (isGraphNodeType(frame.entity_type)) {
            detailFetches.set(directId, { type: frame.entity_type, id: frame.entity_id })
          }
          continue
        }

        // created
        if (isLinkLike) {
          const [a, b] = endpointIds()
          const anchor =
            a !== undefined && presentIds.has(a)
              ? a
              : b !== undefined && presentIds.has(b)
                ? b
                : null
          if (anchor === null) continue
          try {
            const incoming = await getSubgraph({
              nodeId: anchor,
              depth: 1,
              maxNodes: 25,
              obsolete: scopeNow.obsolete ?? null,
            })
            for (const node of incoming.nodes) {
              if (!presentIds.has(node.id) && !removedIds.has(node.id) && typeAllowed(node.type)) {
                addedNodes.push(node)
                presentIds.add(node.id)
              }
            }
            for (const edge of incoming.edges) {
              if (
                !presentEdges.some((e) => e.id === edge.id) &&
                !addedEdges.some((e) => e.id === edge.id)
              ) {
                addedEdges.push(edge)
              }
            }
          } catch {
            // A failed link fetch leaves the drawn edge absent until refresh.
          }
          continue
        }
        if (frame.entity_type === 'criterion' || frame.entity_type === 'task_dependency') {
          const taskId = payload.task_id
          if (typeof taskId === 'number' && presentIds.has(`task_${taskId}`)) {
            detailFetches.set(`task_${taskId}`, { type: 'task', id: taskId })
          }
          continue
        }
        if (!isGraphNodeType(frame.entity_type)) continue
        if (!typeAllowed(frame.entity_type)) {
          leftOutDelta += 1
          continue
        }
        if (scopeNow.budgetCap !== null && projectedCount >= scopeNow.budgetCap) {
          leftOutDelta += 1
          continue
        }
        const fromPayload = snapshotRecord(frame)
        if (fromPayload !== null && !projectAllowed(fromPayload)) {
          leftOutDelta += 1
          continue
        }
        try {
          const remaining =
            scopeNow.budgetCap === null
              ? 200
              : Math.max(1, Math.min(200, scopeNow.budgetCap - projectedCount))
          const incoming = await getSubgraph({
            nodeId: directId,
            depth: 1,
            maxNodes: remaining,
            obsolete: scopeNow.obsolete ?? null,
          })
          // Reachability from what is already drawn (plus the scoped project).
          const seeds = new Set(presentIds)
          if (scopeNow.scopedProjectId !== null) seeds.add(`project_${scopeNow.scopedProjectId}`)
          const reached = new Set<string>()
          for (const seed of seeds) {
            if (incoming.nodes.some((node) => node.id === seed)) reached.add(seed)
          }
          for (const edge of incoming.edges) {
            if (seeds.has(edge.source)) reached.add(edge.target)
            if (seeds.has(edge.target)) reached.add(edge.source)
          }
          for (const node of incoming.nodes) {
            if (presentIds.has(node.id) || removedIds.has(node.id)) continue
            if (!typeAllowed(node.type)) continue
            const connected = reached.has(node.id)
            if (scopeNow.requireConnection && !connected) continue
            if (!projectAllowed(node) && !connected) continue
            if (scopeNow.budgetCap !== null && projectedCount >= scopeNow.budgetCap) {
              leftOutDelta += 1
              continue
            }
            addedNodes.push(node)
            presentIds.add(node.id)
            projectedCount += 1
          }
          for (const edge of incoming.edges) {
            const bothAdded = presentIds.has(edge.source) && presentIds.has(edge.target)
            if (
              bothAdded &&
              !presentEdges.some((e) => e.id === edge.id) &&
              !addedEdges.some((e) => e.id === edge.id)
            ) {
              addedEdges.push(edge)
            }
          }
        } catch {
          // Creation fetch failed: leave the record out until a refresh.
        }
      }

      for (const [nodeId, target] of detailFetches) {
        if (removedIds.has(nodeId)) continue
        const fetched = await fetchNodeDetail(target.type, target.id)
        if (fetched === null) {
          if (presentIds.has(nodeId)) {
            removedIds.add(nodeId)
            projectedCount -= 1
          }
          continue
        }
        const existing = mergedRef.current.find((node) => node.id === nodeId)
        upserts.set(nodeId, { ...fetched, depth: existing?.depth })
      }

      if (
        upserts.size === 0 &&
        removedIds.size === 0 &&
        addedNodes.length === 0 &&
        addedEdges.length === 0 &&
        removedEdgeIds.size === 0 &&
        removedLinks.size === 0 &&
        leftOutDelta === 0
      ) {
        return
      }
      setPatchState((previous) => {
        if (previous.baseKey !== baseKeyAtStart) return previous
        const nextUpserts = new Map(previous.upserts)
        for (const [id, record] of upserts) nextUpserts.set(id, record)
        const nextRemoved = new Set(previous.removedIds)
        for (const id of removedIds) {
          nextRemoved.add(id)
          nextUpserts.delete(id)
        }
        const nextAdded = [...previous.addedNodes]
        for (const node of addedNodes) {
          if (!nextAdded.some((n) => n.id === node.id)) nextAdded.push(node)
        }
        const nextAddedEdges = [...previous.addedEdges]
        for (const edge of addedEdges) {
          if (!nextAddedEdges.some((e) => e.id === edge.id)) nextAddedEdges.push(edge)
        }
        const nextRemovedEdges = new Set(previous.removedEdgeIds)
        for (const id of removedEdgeIds) nextRemovedEdges.add(id)
        const nextRemovedLinks = new Set(previous.removedLinks)
        for (const key of removedLinks) nextRemovedLinks.add(key)
        return {
          baseKey: baseKeyAtStart,
          upserts: nextUpserts,
          removedIds: nextRemoved,
          addedNodes: nextAdded,
          addedEdges: nextAddedEdges,
          removedEdgeIds: nextRemovedEdges,
          removedLinks: nextRemovedLinks,
        }
      })
      if (leftOutDelta > 0) setLeftOutCount((count) => count + leftOutDelta)
    },
    [baseNodeIdsKey, hiddenNodeTypes],
  )

  // Explicit user picks (collections browser rows) add a record to the
  // drawn view in place: depth-1 neighbourhood merged through the same
  // patch state activity uses, respecting hidden types, the project
  // scope and the budget cap. Returns false when the record itself is
  // out of scope, so the caller can say so instead of navigating away.
  const addGraphNodes = useCallback(
    (incomingNodes: GraphNodeRecord[], incomingEdges: SubgraphEdge[], targetId: string) => {
      const scopeNow = scopeRef.current
      const target = incomingNodes.find((node) => node.id === targetId)
      if (!target) return false
      // Already-present records are never scope-rejected: during a
      // focus transition the merged set may still be the previous
      // view's, and hopping to a node it contains must select, not
      // warn. Scope gates only genuinely new additions below.
      if (mergedRef.current.some((node) => node.id === targetId)) return true
      const hiddenTypes = new Set(hiddenNodeTypes)
      if (hiddenTypes.has(target.type)) return false
      // An explicit pick adds that one record even when its type is not
      // part of the bulk-loaded set; hidden types and scope still gate.
      const scoped = scopeNow.scopedProjectId
      if (scoped !== null && target.type !== 'project') {
        const projectIds = target.data.project_ids
        const known = Array.isArray(projectIds) || typeof target.data.project_id === 'number'
        const allowed = Array.isArray(projectIds)
          ? projectIds.includes(scoped)
          : target.data.project_id === scoped
        if (known && !allowed && target.id !== `project_${scoped}`) return false
      }
      if (scoped !== null && target.type === 'project' && target.id !== `project_${scoped}`) {
        return false
      }
      const presentIds = new Set(mergedRef.current.map((node) => node.id))
      if (presentIds.has(targetId)) return true
      if (scopeNow.budgetCap !== null && presentIds.size >= scopeNow.budgetCap) return false
      const toAdd = incomingNodes.filter(
        (node) => !presentIds.has(node.id) && !hiddenTypes.has(node.type),
      )
      const toAddIds = new Set(toAdd.map((node) => node.id))
      const toAddEdges = incomingEdges.filter(
        (edge) =>
          (presentIds.has(edge.source) || toAddIds.has(edge.source)) &&
          (presentIds.has(edge.target) || toAddIds.has(edge.target)),
      )
      setPatchState((previous) => {
        if (previous.baseKey !== baseNodeIdsKey) return previous
        const nextAdded = [...previous.addedNodes]
        for (const node of toAdd) {
          if (!nextAdded.some((n) => n.id === node.id)) nextAdded.push(node)
        }
        const nextAddedEdges = [...previous.addedEdges]
        for (const edge of toAddEdges) {
          if (!nextAddedEdges.some((e) => e.id === edge.id)) nextAddedEdges.push(edge)
        }
        const nextRemoved = new Set(previous.removedIds)
        for (const node of toAdd) nextRemoved.delete(node.id)
        return {
          ...previous,
          addedNodes: nextAdded,
          addedEdges: nextAddedEdges,
          removedIds: nextRemoved,
        }
      })
      return true
    },
    [baseNodeIdsKey, hiddenNodeTypes],
  )

  return { mergedNodes, mergedEdges, applyActivityBatch, addGraphNodes, leftOutCount }
}

export function ActivityStreamProvider({
  capabilities,
  externallyPaused = false,
  children,
}: {
  capabilities: CapabilityState
  // The rail's live-updates switch pauses the one socket without
  // unmounting anything: views, camera and selection survive the
  // toggle and the reconnect that follows it.
  externallyPaused?: boolean
  children: ReactNode
}) {
  const enabled = featureState(capabilities, 'activity') === 'enabled'
  const [paused, setPaused] = useState(false)
  const effectivePaused = paused || externallyPaused
  const [events, setEvents] = useState<ActivityStreamFrame[]>([])
  const [lastEvent, setLastEvent] = useState<ActivityStreamFrame | null>(null)
  const [retryNonce, setRetryNonce] = useState(0)
  const [subscribeNonce, setSubscribeNonce] = useState(0)
  const [gapNonce, setGapNonce] = useState(0)
  const [version, setVersion] = useState(0)
  const status = useActivityStream({
    enabled,
    paused: effectivePaused,
    retryNonce,
    onEvent: useCallback((event: ActivityStreamFrame) => {
      setEvents((previous) => [event, ...previous].slice(0, 100))
      setLastEvent(event)
      setVersion((value) => value + 1)
    }, []),
    onGap: useCallback(() => setGapNonce((value) => value + 1), []),
    onSubscribe: useCallback(() => setSubscribeNonce((value) => value + 1), []),
  })
  const togglePaused = useCallback(() => setPaused((value) => !value), [])
  const retry = useCallback(() => setRetryNonce((value) => value + 1), [])
  const value = useMemo<ActivityStreamValue>(
    () => ({
      events,
      lastEvent,
      status,
      paused: effectivePaused,
      togglePaused,
      retry,
      subscribeNonce,
      gapNonce,
      version,
    }),
    [
      events,
      lastEvent,
      status,
      effectivePaused,
      togglePaused,
      retry,
      subscribeNonce,
      gapNonce,
      version,
    ],
  )
  return <ActivityStreamContext.Provider value={value}>{children}</ActivityStreamContext.Provider>
}

export function useNodeDetail(
  selectedNode: GraphNodeRecord | null,
  refreshToken: number,
): { state: NodeDetailState; retry: () => void } {
  const [detailState, setDetailState] = useState<NodeDetailState>({ status: 'idle' })
  const [detailToken, setDetailToken] = useState(0)
  const nodeId = selectedNode?.id ?? null
  const nodeType = selectedNode?.type ?? null
  const numericId = nodeId === null ? null : nodeNumber(nodeId)
  // The last ready detail, keyed by node. A refresh of the same node (after
  // linking, say) keeps it on screen instead of dropping to the skeleton and
  // unmounting the write forms that hang off it, the same reason the memory
  // detail keeps its ready record while a refetch runs.
  const readyRef = useRef<{ key: string; detail: NodeDetail } | null>(null)

  // biome-ignore lint/correctness/useExhaustiveDependencies: refresh/detail tokens reload
  useEffect(() => {
    if (nodeId === null || nodeType === null || numericId === null) {
      setDetailState({ status: 'idle' })
      return
    }
    const controller = new AbortController()
    let active = true
    const key = `${nodeType}:${numericId}`
    setDetailState(() =>
      readyRef.current?.key === key
        ? { status: 'ready', detail: readyRef.current.detail }
        : { status: 'loading' },
    )
    getNodeDetail(nodeType, numericId, controller.signal)
      .then((detail) => {
        if (!active || controller.signal.aborted) return
        readyRef.current = { key, detail }
        setDetailState({ status: 'ready', detail })
      })
      .catch((error: unknown) => {
        if (!active || controller.signal.aborted || isAbortError(error)) return
        if (error instanceof ApiError && error.status === 404) {
          setDetailState({ status: 'missing' })
          return
        }
        setDetailState({ status: 'error', message: errorMessage(error) })
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [nodeId, nodeType, numericId, refreshToken, detailToken])

  return { state: detailState, retry: () => setDetailToken((value) => value + 1) }
}
