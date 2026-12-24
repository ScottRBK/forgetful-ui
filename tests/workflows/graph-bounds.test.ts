import { describe, expect, it } from 'vitest'
import { boundsExceedView, fitZoomForBounds, graphBounds } from '../../src/components/graphLayout'

describe('graphBounds', () => {
  it('returns null when nothing is placed', () => {
    expect(graphBounds([])).toBeNull()
    expect(graphBounds([{ x: 1 }, { y: 2 }, {}])).toBeNull()
  })

  it('spans only positioned nodes', () => {
    expect(graphBounds([{ x: -5, y: 10 }, { x: 30, y: -2 }, { x: 7 }])).toEqual({
      minX: -5,
      minY: -2,
      maxX: 30,
      maxY: 10,
    })
  })
})

describe('boundsExceedView', () => {
  const view = { minX: 0, minY: 0, maxX: 100, maxY: 80 }
  it('is false when bounds sit inside the padded view', () => {
    expect(boundsExceedView({ minX: 20, minY: 20, maxX: 80, maxY: 60 }, view, 10)).toBe(false)
  })
  it('is true when any side spills past the padding', () => {
    expect(boundsExceedView({ minX: 5, minY: 20, maxX: 80, maxY: 60 }, view, 10)).toBe(true)
    expect(boundsExceedView({ minX: 20, minY: 20, maxX: 95, maxY: 60 }, view, 10)).toBe(true)
    expect(boundsExceedView({ minX: 20, minY: 20, maxX: 80, maxY: 75 }, view, 10)).toBe(true)
  })
})

describe('fitZoomForBounds', () => {
  it('fits the tighter axis with padding and clamps', () => {
    const bounds = { minX: 0, minY: 0, maxX: 1000, maxY: 500 }
    // (1000-144)/1000 = 0.856 vs (800-144)/500 = 1.312 -> width-bound
    expect(fitZoomForBounds(bounds, 1000, 800, 72)).toBeCloseTo(0.856)
    expect(fitZoomForBounds({ minX: 0, minY: 0, maxX: 1, maxY: 1 }, 1000, 800)).toBe(4)
    expect(fitZoomForBounds({ minX: 0, minY: 0, maxX: 100000, maxY: 10 }, 1000, 800)).toBe(0.05)
  })
})
