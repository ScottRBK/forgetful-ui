import type { GraphFocus } from '../../router'

/**
 * The multi-focus queueing state machine, pure so the gesture rules
 * are testable without a canvas:
 *
 * - Shift+click (the focus gesture): commit that single focus at
 *   once, replacing any focused set and clearing any pending queue.
 * - Ctrl+click (the queue gesture): queue the node as a pending
 *   focus (deduped, in arrival order) and commit nothing yet.
 * - Ctrl released: commit the whole queued set together.
 * - Escape while queueing: cancel the queue with no commit.
 *
 * Plain single clicks never reach this machine: they open detail
 * (see GraphCanvas, which routes Shift/Ctrl clicks here and plain
 * clicks to selection).
 */
export interface FocusQueueAction {
  pending: GraphFocus[]
  /** The set to navigate to, or null when nothing commits yet. */
  commit: GraphFocus[] | null
}

function sameFocus(a: GraphFocus, b: GraphFocus): boolean {
  return a.type === b.type && a.id === b.id
}

export type FocusGesture = 'focus' | 'queue'

export function applyFocusGesture(
  pending: readonly GraphFocus[],
  focus: GraphFocus,
  gesture: FocusGesture,
): FocusQueueAction {
  if (gesture === 'focus') {
    return { pending: [], commit: [focus] }
  }
  if (pending.some((queued) => sameFocus(queued, focus))) {
    return { pending: [...pending], commit: null }
  }
  return { pending: [...pending, focus], commit: null }
}

export function commitPendingFocus(pending: readonly GraphFocus[]): FocusQueueAction {
  return pending.length > 0 ? { pending: [], commit: [...pending] } : { pending: [], commit: null }
}

export function cancelPendingFocus(pending: readonly GraphFocus[]): FocusQueueAction {
  void pending
  return { pending: [], commit: null }
}
