import { describe, expect, it } from 'vitest'
import type { SubgraphResponse } from '../../src/api/types'
import { unionFocusSubgraphs } from '../../src/screens/graph/data'
import {
  applyFocusGesture,
  cancelPendingFocus,
  commitPendingFocus,
} from '../../src/screens/graph/focusQueue'

const memory = (id: number) => ({ type: 'memory' as const, id })

describe('multi-focus queue state machine', () => {
  it('a Shift-click (focus gesture) commits that single focus immediately', () => {
    expect(applyFocusGesture([], memory(101), 'focus')).toEqual({
      pending: [],
      commit: [memory(101)],
    })
    // ...even when a queue was building: focus replaces everything.
    expect(applyFocusGesture([memory(101)], memory(201), 'focus')).toEqual({
      pending: [],
      commit: [memory(201)],
    })
  })

  it('Ctrl-clicks (queue gesture) queue without committing, deduped in order', () => {
    const first = applyFocusGesture([], memory(101), 'queue')
    expect(first).toEqual({ pending: [memory(101)], commit: null })
    const second = applyFocusGesture(first.pending, memory(201), 'queue')
    expect(second).toEqual({ pending: [memory(101), memory(201)], commit: null })
    const dupe = applyFocusGesture(second.pending, memory(101), 'queue')
    expect(dupe).toEqual({ pending: [memory(101), memory(201)], commit: null })
  })

  it('releasing Ctrl commits the whole queued set, and an empty queue commits nothing', () => {
    expect(commitPendingFocus([memory(101), memory(201)])).toEqual({
      pending: [],
      commit: [memory(101), memory(201)],
    })
    expect(commitPendingFocus([])).toEqual({ pending: [], commit: null })
  })

  it('Escape while queueing cancels with no commit', () => {
    expect(cancelPendingFocus([memory(101), memory(201)])).toEqual({
      pending: [],
      commit: null,
    })
  })
})

function subgraph(
  centre: number,
  extraNodes: number[],
  edges: Array<[string, string, string]>,
): SubgraphResponse {
  const node = (id: number, depth: number) => ({
    id: `memory_${id}`,
    type: 'memory' as const,
    label: `Memory ${id}`,
    depth,
    data: { id, importance: 5 },
  })
  return {
    nodes: [node(centre, 0), ...extraNodes.map((id) => node(id, 1))],
    edges: edges.map(([id, source, target]) => ({
      id,
      source: `memory_${source}`,
      target: `memory_${target}`,
      type: 'memory_link',
    })),
    meta: {
      center_node_id: `memory_${centre}`,
      depth: 1,
      node_types: ['memory'],
      max_nodes: 100,
      edge_count: edges.length,
      truncated: false,
    },
  }
}

describe('focused-set union', () => {
  it('dedupes shared nodes and edges and keeps cross-neighbourhood edges', () => {
    // A: 101 + shared 102 + A-only 103, plus a cross edge to B-only
    // 202 and a broken edge to a node outside any neighbourhood.
    const a = subgraph(
      101,
      [102, 103],
      [
        ['e1', '101', '102'],
        ['e2', '102', '103'],
        ['e-cross', '103', '202'],
        ['e-broken', '101', '999'],
      ],
    )
    // B: 201 + shared 102 + B-only 202, cross edge repeated by id.
    const b = subgraph(
      201,
      [102, 202],
      [
        ['e3', '201', '102'],
        ['e4', '201', '202'],
        ['e-cross', '103', '202'],
      ],
    )
    const union = unionFocusSubgraphs([a, b])
    expect(union.nodes.map((node) => node.id)).toEqual([
      'memory_101',
      'memory_102',
      'memory_103',
      'memory_201',
      'memory_202',
    ])
    expect(union.edges.map((edge) => edge.id)).toEqual([
      'e1',
      'e2',
      'e-cross',
      'e-broken',
      'e3',
      'e4',
    ])
    expect(union.meta.center_node_id).toBe('memory_101')
    expect(union.meta.edge_count).toBe(6)
  })

  it('a single response unions to itself, broken edges kept for the downstream count', () => {
    const only = subgraph(
      101,
      [102],
      [
        ['e1', '101', '102'],
        ['e-broken', '101', '999'],
      ],
    )
    const union = unionFocusSubgraphs([only])
    expect(union.nodes.map((node) => node.id)).toEqual(['memory_101', 'memory_102'])
    expect(union.edges.map((edge) => edge.id)).toEqual(['e1', 'e-broken'])
    expect(union.meta.center_node_id).toBe('memory_101')
  })
})
