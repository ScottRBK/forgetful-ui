import { describe, expect, it } from 'vitest'
import { planBrowserControls } from '../../src/components/BrowserControlsBar'

const controls = [
  { id: 'project', width: 150 },
  { id: 'obsolete', width: 150 },
]

describe('planBrowserControls', () => {
  it('keeps every control inline when the row fits them all', () => {
    const plan = planBrowserControls({ availableWidth: 600, controls })
    expect(plan.inlineCount).toBe(2)
    expect(plan.foldedIds).toEqual([])
    expect(plan.searchOwnRow).toBe(false)
  })

  it('wraps search to its own row, then folds lowest-priority controls first', () => {
    // One row cannot fit everything, so search takes the first
    // row; the secondary row fits the first control plus the
    // toggle reserve at this width, and the rest folds.
    const plan = planBrowserControls({ availableWidth: 280, controls })
    expect(plan.inlineCount).toBe(1)
    expect(plan.foldedIds).toEqual(['obsolete'])
    expect(plan.searchOwnRow).toBe(true)
  })

  it('wraps instead of folding when the secondary row fits everything', () => {
    const plan = planBrowserControls({ availableWidth: 400, controls })
    expect(plan.inlineCount).toBe(2)
    expect(plan.foldedIds).toEqual([])
    expect(plan.searchOwnRow).toBe(true)
  })

  it('folds everything when even the toggle reserve does not fit below', () => {
    const plan = planBrowserControls({ availableWidth: 240, controls })
    expect(plan.inlineCount).toBe(0)
    expect(plan.foldedIds).toEqual(['project', 'obsolete'])
  })

  it('drops search to its own row below the narrow threshold', () => {
    const narrow = planBrowserControls({ availableWidth: 240, controls })
    expect(narrow.searchOwnRow).toBe(true)
    expect(narrow.inlineCount).toBe(0)
    const wrapped = planBrowserControls({ availableWidth: 320, controls })
    expect(wrapped.searchOwnRow).toBe(true)
    const wide = planBrowserControls({ availableWidth: 600, controls })
    expect(wide.searchOwnRow).toBe(false)
  })

  it('an active-filter summary reserve folds sooner than no summary', () => {
    const withSummary = planBrowserControls({
      availableWidth: 280,
      controls,
      summaryWidth: 100,
    })
    const without = planBrowserControls({ availableWidth: 280, controls })
    expect(withSummary.inlineCount).toBeLessThan(without.inlineCount)
  })

  it('an unmeasured container (width 0) keeps everything inline', () => {
    const plan = planBrowserControls({ availableWidth: 0, controls })
    expect(plan.inlineCount).toBe(2)
    expect(plan.foldedIds).toEqual([])
    expect(plan.searchOwnRow).toBe(false)
  })

  it('browsers with many controls fold sooner than browsers with few', () => {
    const many = ['a', 'b', 'c', 'd'].map((id) => ({ id, width: 150 }))
    const few = [{ id: 'a', width: 150 }]
    const atWidth = 560
    expect(planBrowserControls({ availableWidth: atWidth, controls: few }).inlineCount).toBe(1)
    expect(
      planBrowserControls({ availableWidth: atWidth, controls: many }).inlineCount,
    ).toBeLessThan(many.length)
  })

  it('no-search bars (plans) lay out on controls, badge and toggle alone', () => {
    const plan = planBrowserControls({
      availableWidth: 320,
      controls: [
        { id: 'project', width: 170 },
        { id: 'status', width: 150 },
      ],
      hasSearch: false,
    })
    expect(plan.searchOwnRow).toBe(false)
    expect(plan.inlineCount).toBe(1)
    expect(plan.foldedIds).toEqual(['status'])
  })
})
