import { describe, expect, it } from 'vitest'
import { shouldDrawNodeLabel } from '../../src/components/GraphCanvas'

const memory = { type: 'memory' as const }
const project = { type: 'project' as const }

describe('node label painting', () => {
  it('draws memory labels when zoomed in or selected without hover', () => {
    expect(shouldDrawNodeLabel(memory, { selected: false, hovered: false, globalScale: 2 })).toBe(
      true,
    )
    expect(shouldDrawNodeLabel(memory, { selected: true, hovered: false, globalScale: 0.5 })).toBe(
      true,
    )
    expect(shouldDrawNodeLabel(memory, { selected: false, hovered: false, globalScale: 0.5 })).toBe(
      false,
    )
    expect(shouldDrawNodeLabel(project, { selected: false, hovered: false, globalScale: 0.5 })).toBe(
      true,
    )
  })

  it('hides the hovered node label so only its tooltip shows', () => {
    expect(shouldDrawNodeLabel(memory, { selected: false, hovered: true, globalScale: 2 })).toBe(
      false,
    )
    expect(shouldDrawNodeLabel(project, { selected: false, hovered: true, globalScale: 2 })).toBe(
      false,
    )
    // A selected node keeps its label even while hovered.
    expect(shouldDrawNodeLabel(memory, { selected: true, hovered: true, globalScale: 0.5 })).toBe(
      true,
    )
  })

  it('draws no labels at all when annotations are hidden (eclipsed board)', () => {
    expect(
      shouldDrawNodeLabel(project, {
        selected: true,
        hovered: false,
        globalScale: 2,
        annotationsHidden: true,
      }),
    ).toBe(false)
    expect(
      shouldDrawNodeLabel(memory, {
        selected: false,
        hovered: false,
        globalScale: 2,
        annotationsHidden: true,
      }),
    ).toBe(false)
  })
})
