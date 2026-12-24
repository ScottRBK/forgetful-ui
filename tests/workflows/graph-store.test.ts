import { describe, expect, it } from 'vitest'
import type { GraphNodeRecord, SubgraphEdge } from '../../src/api/types'
import { createGraphStore, syncGraphStore } from '../../src/components/graphStore'

function node(id: number, label = `Memory ${id}`): GraphNodeRecord {
  return {
    id: `memory_${id}`,
    type: 'memory',
    label,
    data: { id, importance: 5 },
  }
}

function edge(id: string, source: string, target: string, type = 'memory_link'): SubgraphEdge {
  return { id, source, target, type, data: null }
}

describe('graph store sync', () => {
  it('keeps identity and coordinates when ids repeat across pages', () => {
    const store = createGraphStore()
    syncGraphStore(store, [node(1), node(2)], [edge('e12', 'memory_1', 'memory_2')])
    const first = store.nodeById.get('memory_2')
    if (!first) throw new Error('memory_2 missing after first sync')
    first.x = 42
    first.y = -7
    const result = syncGraphStore(
      store,
      [node(1), node(2, 'Memory 2 renamed'), node(3)],
      [edge('e12', 'memory_1', 'memory_2'), edge('e23', 'memory_2', 'memory_3')],
    )
    expect(result.skippedEdges).toBe(0)
    expect(store.nodes.map((n) => n.id)).toEqual(['memory_1', 'memory_2', 'memory_3'])
    const second = store.nodeById.get('memory_2')
    expect(second).toBe(first)
    expect(second?.x).toBe(42)
    expect(second?.y).toBe(-7)
    expect(second?.label).toBe('Memory 2 renamed')
  })

  it('skips edges whose endpoints are outside the node set and counts them', () => {
    const store = createGraphStore()
    const first = syncGraphStore(
      store,
      [node(1)],
      [edge('e12', 'memory_1', 'memory_2'), edge('e13', 'memory_1', 'memory_3')],
    )
    expect(first.skippedEdges).toBe(2)
    expect(store.links).toHaveLength(0)

    const second = syncGraphStore(
      store,
      [node(1), node(2)],
      [edge('e12', 'memory_1', 'memory_2'), edge('e13', 'memory_1', 'memory_3')],
    )
    // memory_3 still absent: only e13 stays skipped.
    expect(second.skippedEdges).toBe(1)
    expect(store.links.map((link) => link.id)).toEqual(['e12'])
    const link = store.links[0]
    expect(link?.source).toBe(store.nodeById.get('memory_1'))
    expect(link?.target).toBe(store.nodeById.get('memory_2'))
  })

  it('removes nodes and their links when they leave the delivered set', () => {
    const store = createGraphStore()
    syncGraphStore(store, [node(1), node(2)], [edge('e12', 'memory_1', 'memory_2')])
    syncGraphStore(store, [node(1)], [])
    expect(store.nodes.map((n) => n.id)).toEqual(['memory_1'])
    expect(store.links).toHaveLength(0)
    expect(store.nodeById.has('memory_2')).toBe(false)
  })
})
