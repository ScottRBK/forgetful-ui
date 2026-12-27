import { describe, expect, it } from 'vitest'
import {
  computeLayoutPositions,
  crossLinkCounts,
  debunchDesiredSeparation,
  debunchPushes,
  frozenDragDelta,
  frozenDragPullFactors,
  frozenDragPullPositions,
  type LayoutLinkInput,
  type LayoutNodeInput,
  refinePlacementMode,
} from '../../src/components/graphLayout'

describe('de-bunching by cross-link coupling', () => {
  const projectOf = new Map([
    ['a1', 'project_a'],
    ['a2', 'project_a'],
    ['b1', 'project_b'],
    ['b2', 'project_b'],
    ['c1', 'project_c'],
  ])
  const links: LayoutLinkInput[] = [
    { source: 'a1', target: 'b1' },
    { source: 'a2', target: 'b2' },
    { source: 'a1', target: 'c1' },
    { source: 'a1', target: 'a2' },
  ]

  it('counts only cross-project links, keyed by sorted pair', () => {
    const counts = crossLinkCounts(links, projectOf)
    expect(counts.get('project_a|project_b')).toBe(2)
    expect(counts.get('project_a|project_c')).toBe(1)
    expect(counts.size).toBe(2)
  })

  it('desired separation grows with shared cross-links', () => {
    expect(debunchDesiredSeparation(6, 18, 9, 9)).toBeGreaterThan(
      debunchDesiredSeparation(1, 18, 9, 9),
    )
    expect(debunchDesiredSeparation(1, 18, 9, 9)).toBeGreaterThan(
      debunchDesiredSeparation(0, 18, 9, 9),
    )
  })

  it('pushes tightly-coupled projects apart harder than loosely-coupled ones', () => {
    const scenario = (cross: number) => {
      const nodes: LayoutNodeInput[] = [
        { id: 'a1', projectId: 'project_a', x: 0, y: 0 },
        { id: 'b1', projectId: 'project_b', x: 120, y: 0 },
      ]
      const pairLinks: LayoutLinkInput[] = Array.from({ length: cross }, () => ({
        source: 'a1',
        target: 'b1',
      }))
      const pushes = debunchPushes(nodes, pairLinks, 1)
      const push = pushes.get('b1')
      if (!push) throw new Error('expected a push for b1')
      return Math.hypot(push.vx, push.vy)
    }
    expect(scenario(6)).toBeGreaterThan(scenario(1))
    expect(scenario(1)).toBeGreaterThan(0)
    // Identical centroids (no direction of their own) still separate
    // along the deterministic fallback direction.
    const coincident = debunchPushes(
      [
        { id: 'a1', projectId: 'project_a', x: 0, y: 0 },
        { id: 'b1', projectId: 'project_b', x: 0, y: 0 },
      ],
      [{ source: 'a1', target: 'b1' }],
      1,
    )
    expect(
      Math.hypot(coincident.get('b1')?.vx ?? 0, coincident.get('b1')?.vy ?? 0),
    ).toBeGreaterThan(0)
  })
})

describe('frozen-drag gravitational pull', () => {
  const chain: LayoutLinkInput[] = [
    { source: 'n1', target: 'n2' },
    { source: 'n2', target: 'n3' },
    { source: 'n3', target: 'n4' },
    { source: 'n4', target: 'n5' },
    { source: 'n5', target: 'n6' },
  ]

  it('reaches neighbours up to 3 links away, falling off with depth', () => {
    const factors = frozenDragPullFactors('n1', chain)
    expect(factors.get('n2')).toBe(0.7)
    expect(factors.get('n3')).toBe(0.45)
    expect(factors.get('n4')).toBe(0.3)
    expect(factors.has('n5')).toBe(false)
    expect(factors.has('n6')).toBe(false)
    expect(factors.has('n1')).toBe(false)
  })

  it('neighbour displacement tracks the drag vector (not a constant offset) and falls off with depth', () => {
    const base = new Map(
      ['n1', 'n2', 'n3', 'n4', 'n5'].map((id, i) => [id, { x: i * 100, y: i * 40 }]),
    )
    const factors = frozenDragPullFactors('n1', chain)
    // Drag east+south, then partway back west+north: pulled
    // neighbours follow the cumulative vector from the drag base,
    // reversing with it — never a fixed offset.
    const east = frozenDragPullPositions(
      base,
      factors,
      frozenDragDelta({ x: 150, y: 60 }, { x: 0, y: 0 }),
    )
    const backWest = frozenDragPullPositions(
      base,
      factors,
      frozenDragDelta({ x: 110, y: 30 }, { x: 0, y: 0 }),
    )
    const disp = (m: Map<string, { x: number; y: number }>, id: string) => {
      const to = m.get(id) as { x: number; y: number }
      const from = base.get(id) as { x: number; y: number }
      return { x: to.x - from.x, y: to.y - from.y }
    }
    for (const [id, delta] of [
      ['n2', { x: 150, y: 60 }],
      ['n3', { x: 150, y: 60 }],
    ] as const) {
      const d = disp(east, id)
      // Same direction as the drag (positive dot product).
      expect(d.x * delta.x + d.y * delta.y).toBeGreaterThan(0)
    }
    const d1 = disp(east, 'n2')
    const d2 = disp(east, 'n3')
    const d3 = disp(east, 'n4')
    const mag = (d: { x: number; y: number }) => Math.hypot(d.x, d.y)
    expect(mag(d1)).toBeGreaterThan(mag(d2))
    expect(mag(d2)).toBeGreaterThan(mag(d3))
    // Dragging back west moves neighbours back west of the
    // east-dragged spot, by the delta difference per depth.
    expect(disp(backWest, 'n2').x).toBeLessThan(d1.x)
    expect(disp(backWest, 'n2')).toEqual({ x: 77, y: 21 })
    // A purely westward drag displaces westward (negative x) —
    // regression shape: never a constant southwest jump.
    const west = frozenDragPullPositions(
      base,
      factors,
      frozenDragDelta({ x: -80, y: 0 }, { x: 0, y: 0 }),
    )
    expect(disp(west, 'n2').x).toBe(-56)
    expect(disp(west, 'n2').y).toBe(0)
  })

  it('displaces pulled neighbours by the drag delta scaled per depth', () => {
    const positions = new Map(
      ['n1', 'n2', 'n3', 'n4', 'n5'].map((id, i) => [id, { x: i * 100, y: 0 }]),
    )
    const pulled = frozenDragPullPositions(positions, frozenDragPullFactors('n1', chain), {
      x: 100,
      y: 50,
    })
    expect(pulled.get('n2')).toEqual({ x: 170, y: 35 })
    expect(pulled.get('n3')).toEqual({ x: 245, y: 22.5 })
    expect(pulled.get('n4')).toEqual({ x: 330, y: 15 })
    expect(pulled.has('n5')).toBe(false)
  })
})

describe('refine placement while frozen', () => {
  it('frozen arrivals land pinned without moving settled nodes', () => {
    expect(
      refinePlacementMode({
        loading: false,
        settlePending: false,
        frozen: true,
        hasActiveGlide: false,
      }),
    ).toBe('arrivals-pinned')
    // Frozen wins over the loading/settle glide paths too.
    expect(
      refinePlacementMode({
        loading: true,
        settlePending: true,
        frozen: true,
        hasActiveGlide: true,
      }),
    ).toBe('arrivals-pinned')
  })

  it('live loads glide and live appends land directly', () => {
    expect(
      refinePlacementMode({
        loading: true,
        settlePending: false,
        frozen: false,
        hasActiveGlide: false,
      }),
    ).toBe('glide')
    expect(
      refinePlacementMode({
        loading: false,
        settlePending: true,
        frozen: false,
        hasActiveGlide: false,
      }),
    ).toBe('glide')
    expect(
      refinePlacementMode({
        loading: false,
        settlePending: false,
        frozen: false,
        hasActiveGlide: true,
      }),
    ).toBe('glide')
    expect(
      refinePlacementMode({
        loading: false,
        settlePending: false,
        frozen: false,
        hasActiveGlide: false,
      }),
    ).toBe('direct')
  })
})

function tangledFixture() {
  const nodes: LayoutNodeInput[] = []
  const links: LayoutLinkInput[] = []
  // Two projects, all seeded interweaved around the origin.
  for (const [project, base] of [
    [7, 100],
    [8, 200],
  ] as const) {
    nodes.push({ id: `project_${project}`, projectId: `project_${project}`, x: 0, y: 0 })
    for (let i = 0; i < 8; i += 1) {
      const id = base + i
      nodes.push({
        id: `memory_${id}`,
        projectId: `project_${project}`,
        x: ((i * 37) % 31) - 15,
        y: ((i * 53) % 31) - 15,
      })
      links.push({ source: `memory_${id}`, target: `project_${project}` })
      links.push({ source: `memory_${id}`, target: `memory_${id - 1}` })
    }
  }
  // Cross-project links tangling the two clusters together.
  links.push({ source: 'memory_100', target: 'memory_200' })
  links.push({ source: 'memory_103', target: 'memory_205' })
  return { nodes, links }
}

function orientation(
  a: { x: number; y: number },
  b: { x: number; y: number },
  c: { x: number; y: number },
): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
}

/** Proper segment crossings between links sharing no endpoint. */
function countEdgeCrossings(
  pos: Map<string, { x: number; y: number }>,
  links: LayoutLinkInput[],
): number {
  const drawable = links.filter((l) => pos.has(l.source) && pos.has(l.target))
  let crossings = 0
  for (let i = 0; i < drawable.length; i += 1) {
    for (let j = i + 1; j < drawable.length; j += 1) {
      const a = drawable[i] as LayoutLinkInput
      const b = drawable[j] as LayoutLinkInput
      if (new Set([a.source, a.target]).size < 2) continue
      if ([a.source, a.target].includes(b.source) || [a.source, a.target].includes(b.target)) {
        continue
      }
      const p1 = pos.get(a.source) as { x: number; y: number }
      const p2 = pos.get(a.target) as { x: number; y: number }
      const p3 = pos.get(b.source) as { x: number; y: number }
      const p4 = pos.get(b.target) as { x: number; y: number }
      const d1 = orientation(p3, p4, p1)
      const d2 = orientation(p3, p4, p2)
      const d3 = orientation(p1, p2, p3)
      const d4 = orientation(p1, p2, p4)
      if (d1 > 0 !== d2 > 0 && d3 > 0 !== d4 > 0 && d1 !== 0 && d2 !== 0 && d3 !== 0 && d4 !== 0) {
        crossings += 1
      }
    }
  }
  return crossings
}

function centroidDistance(
  pos: Map<string, { x: number; y: number }>,
  ids: string[],
): { x: number; y: number } {
  const sx = ids.reduce((sum, id) => sum + (pos.get(id)?.x ?? 0), 0)
  const sy = ids.reduce((sum, id) => sum + (pos.get(id)?.y ?? 0), 0)
  return { x: sx / ids.length, y: sy / ids.length }
}

describe('spread force on a seeded tangled fixture', () => {
  it('separates per-project centroids far beyond the default layout', () => {
    const { nodes, links } = tangledFixture()
    const project7 = nodes.filter((n) => n.projectId === 'project_7').map((n) => n.id)
    const project8 = nodes.filter((n) => n.projectId === 'project_8').map((n) => n.id)
    const plain = computeLayoutPositions(nodes, links, 140)
    const spread = computeLayoutPositions(nodes, links, 140, { spread: true })
    const plainCentres = {
      a: centroidDistance(plain, project7),
      b: centroidDistance(plain, project8),
    }
    const spreadCentres = {
      a: centroidDistance(spread, project7),
      b: centroidDistance(spread, project8),
    }
    const plainDistance = Math.hypot(
      plainCentres.a.x - plainCentres.b.x,
      plainCentres.a.y - plainCentres.b.y,
    )
    const spreadDistance = Math.hypot(
      spreadCentres.a.x - spreadCentres.b.x,
      spreadCentres.a.y - spreadCentres.b.y,
    )
    expect(spreadDistance).toBeGreaterThan(plainDistance + 200)
    expect(spreadDistance).toBeGreaterThan(350)
    // Each project stays compact around its own centroid.
    for (const [ids, centre] of [
      [project7, spreadCentres.a],
      [project8, spreadCentres.b],
    ] as const) {
      const maxRadius = Math.max(
        ...ids.map((id) => {
          const p = spread.get(id)
          return p ? Math.hypot(p.x - centre.x, p.y - centre.y) : 0
        }),
      )
      expect(maxRadius).toBeLessThan(spreadDistance)
    }
    // De-bunching metric: fanned-out projects cross fewer edges than
    // the tangled plain layout of the same fixture.
    expect(countEdgeCrossings(spread, links)).toBeLessThan(countEdgeCrossings(plain, links))
  })
})
