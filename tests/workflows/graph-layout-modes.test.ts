import { describe, expect, it } from 'vitest'
import {
  computeLayoutPositions,
  type LayoutLinkInput,
  type LayoutNodeInput,
  refinePlacementMode,
  spreadAnchorsForProjects,
} from '../../src/components/graphLayout'

describe('spread anchors', () => {
  it('places one deterministic anchor per project on a growing ring', () => {
    const anchors = spreadAnchorsForProjects(['project_8', 'project_7'], 36)
    expect([...anchors.keys()]).toEqual(['project_7', 'project_8'])
    const a = anchors.get('project_7')
    const b = anchors.get('project_8')
    if (!a || !b) throw new Error('expected both anchors')
    const distance = Math.hypot(a.x - b.x, a.y - b.y)
    expect(distance).toBeGreaterThan(400)
    // Same inputs, same anchors (sorted, not arrival order).
    const again = spreadAnchorsForProjects(['project_7', 'project_8', 'project_7'], 36)
    expect(again.get('project_7')).toEqual(a)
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
  })
})
