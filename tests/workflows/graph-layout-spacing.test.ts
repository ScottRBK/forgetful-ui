import { describe, expect, it } from 'vitest'
import {
  computeLayoutPositions,
  type LayoutLinkInput,
  type LayoutNodeInput,
} from '../../src/components/graphLayout'

function corpus() {
  const nodes: LayoutNodeInput[] = []
  const links: LayoutLinkInput[] = []
  const projects = 6
  const perProject = 30
  for (let p = 0; p < projects; p += 1) {
    const angle = (p / projects) * Math.PI * 2
    nodes.push({
      id: `project_${p + 1}`,
      projectId: `project_${p + 1}`,
      x: Math.cos(angle) * 40,
      y: Math.sin(angle) * 40,
    })
    for (let i = 0; i < perProject; i += 1) {
      const id = `memory_${p * perProject + i + 1}`
      const jitter = ((i * 37) % 31) - 15
      nodes.push({
        id,
        projectId: `project_${p + 1}`,
        x: Math.cos(angle) * 40 + jitter,
        y: Math.sin(angle) * 40 + ((i * 53) % 31) - 15,
      })
      links.push({ source: id, target: `project_${p + 1}` })
      if (p * perProject + i > 0) links.push({ source: id, target: `memory_${p * perProject + i}` })
    }
  }
  return { nodes, links }
}

function metrics() {
  const { nodes, links } = corpus()
  const pos = computeLayoutPositions(nodes, links)
  const projectOf = (id: string): number =>
    id.startsWith('project_')
      ? Number(id.split('_')[1])
      : Math.floor((Number(id.split('_')[1]) - 1) / 30) + 1
  let minInter = Infinity
  let overlapPairs = 0
  let crossPairs = 0
  let minIntra = Infinity
  const pts = nodes.map((n) => ({ id: n.id, p: projectOf(n.id), ...pos.get(n.id)! }))
  for (let i = 0; i < pts.length; i += 1) {
    for (let j = i + 1; j < pts.length; j += 1) {
      const a = pts[i]!
      const b = pts[j]!
      const d = Math.hypot(a.x - b.x, a.y - b.y)
      if (a.p === b.p) {
        if (d < minIntra) minIntra = d
      } else {
        crossPairs += 1
        if (d < minInter) minInter = d
        if (d < 22) overlapPairs += 1
      }
    }
  }
  const xs = pts.map((x) => x.x)
  const ys = pts.map((x) => x.y)
  const diag = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
  return { minInter, overlapPairs, crossPairs, minIntra, diag }
}

describe('project cluster spacing (measured)', () => {
  it('prints spacing metrics', () => {
    const m = metrics()
    expect(m.overlapPairs).toBe(0)
    expect(m.minInter).toBeGreaterThan(200)
    expect(m.diag).toBeLessThan(4000)
    expect(m.minInter).toBeGreaterThan(0)
  })
})
