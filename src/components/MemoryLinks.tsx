import { useEffect, useState } from 'react'
import {
  isWritesDisabledError,
  linkMemories,
  type PluginWarning,
  unlinkMemory,
} from '../api/client'
import type { MemoryRecord } from '../api/types'
import { useIdTitles } from '../hooks/useIdTitles'
import { invalidIdTokens, parseIds } from './MemoryFields'
import { PluginWarnings, WriteError, writeFailureHint } from './WriteFeedback'

type LinkState =
  | { status: 'idle' }
  | { status: 'preview'; ids: number[] }
  | { status: 'linking' }
  | { status: 'linked'; linked: number[]; skipped: number[]; warnings: PluginWarning[] }
  | { status: 'error'; message: string; hint: string }

/**
 * Links and unlinks memories. Adding more than one is a multi-record write, so
 * it is reviewed before it is sent; a single unlink is confirmed in place.
 * The server skips missing or already-linked targets and answers 200 with the
 * ids it actually created, so the result names both sides: linked and skipped.
 */
export function MemoryLinks({
  memory,
  onChanged,
  onWriteRefused,
}: {
  memory: MemoryRecord
  onChanged: () => void
  onWriteRefused: () => void
}) {
  const linked = memory.linked_memory_ids ?? []
  const linkedTitles = useIdTitles('memory', linked)
  const [input, setInput] = useState('')
  const [state, setState] = useState<LinkState>({ status: 'idle' })
  const [removing, setRemoving] = useState<number | null>(null)
  const [unlinking, setUnlinking] = useState<number | null>(null)
  const [removeError, setRemoveError] = useState<{ message: string; hint: string } | null>(null)
  const [unlinkWarnings, setUnlinkWarnings] = useState<PluginWarning[]>([])

  const alreadyLinked = new Set(linked)
  const previewIds = state.status === 'preview' ? state.ids : []
  const previewTitles = useIdTitles('memory', previewIds)

  function linkSummary(ids: number[], missed: number[]): string {
    const done = ids.length > 0 ? `Linked ${ids.join(', ')}.` : 'Nothing new was linked.'
    return missed.length > 0
      ? `${done} Skipped ${missed.join(', ')}: already linked or missing.`
      : done
  }

  function review(): void {
    const invalid = invalidIdTokens(input)
    if (invalid.length > 0) {
      setState({
        status: 'error',
        message: `These link ids are not whole numbers: ${invalid.map((t) => JSON.stringify(t)).join(', ')}.`,
        hint: 'Fix them or remove them; nothing was linked.',
      })
      return
    }
    const requested = parseIds(input).filter((id) => id !== memory.id && !alreadyLinked.has(id))
    setState({ status: 'preview', ids: requested })
  }

  // A preview made against a record that has since moved (someone linked the
  // same memory meanwhile) must not keep offering the stale ids.
  const linkedKey = linked.join(',')
  // biome-ignore lint/correctness/useExhaustiveDependencies: linkedKey is the trigger, not a value read in the body
  useEffect(() => {
    setState((current) => (current.status === 'preview' ? { status: 'idle' } : current))
  }, [linkedKey])

  function handleInput(value: string): void {
    setInput(value)
    // The preview snapshots the input at review time; typing after a review
    // must not keep offering the stale ids.
    setState((current) => (current.status === 'preview' ? { status: 'idle' } : current))
  }

  async function link(ids: number[]): Promise<void> {
    setState({ status: 'linking' })
    try {
      const result = await linkMemories(memory.id, ids)
      setInput('')
      const created = new Set(result.linked_ids ?? [])
      setState({
        status: 'linked',
        linked: ids.filter((id) => created.has(id)),
        skipped: ids.filter((id) => !created.has(id)),
        warnings: result.plugin_warnings ?? [],
      })
      onChanged()
    } catch (error) {
      if (isWritesDisabledError(error)) onWriteRefused()
      setState({
        status: 'error',
        message: error instanceof Error ? error.message : 'The link failed.',
        hint: writeFailureHint(
          error,
          'Nothing was linked. Your ids are still in the input.',
          'We could not confirm whether any links were created; some may have been ' +
            'created before the response was lost. Your ids are still in the input, so ' +
            'check the linked memories before trying again.',
        ),
      })
    }
  }

  async function unlink(targetId: number): Promise<void> {
    if (unlinking !== null) return
    setRemoveError(null)
    setUnlinkWarnings([])
    setUnlinking(targetId)
    try {
      const result = await unlinkMemory(memory.id, targetId)
      setUnlinkWarnings(result.plugin_warnings ?? [])
      setRemoving(null)
      onChanged()
    } catch (error) {
      if (isWritesDisabledError(error)) onWriteRefused()
      setRemoveError({
        message: error instanceof Error ? error.message : 'The unlink failed.',
        hint: writeFailureHint(
          error,
          'The link is still there. Try again.',
          'We could not confirm whether the link was removed; it may have been ' +
            'removed before the response was lost. Check the linked memories before ' +
            'trying again.',
        ),
      })
    } finally {
      setUnlinking(null)
    }
  }

  return (
    <div className="rounded-md border border-line bg-panel p-3">
      <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
        Linked memories
      </p>

      {linked.length === 0 ? (
        <p className="mt-1 text-[11px] text-muted">No links yet.</p>
      ) : (
        <ul className="mt-1 space-y-1">
          {linked.map((id) => (
            <li key={id} className="flex items-center gap-2 text-[11px] text-ink-soft">
              {linkedTitles.has(id) ? (
                <span>
                  {linkedTitles.get(id)} <span className="text-[10px] text-muted">#{id}</span>
                </span>
              ) : (
                <span>Memory #{id}</span>
              )}
              {removing === id ? (
                <>
                  <button
                    type="button"
                    className="btn-compact border-danger-ink/25 text-danger-ink"
                    disabled={unlinking === id}
                    onClick={() => void unlink(id)}
                  >
                    {unlinking === id ? 'Removing…' : 'Confirm remove'}
                  </button>
                  <button
                    type="button"
                    className="btn-compact"
                    disabled={unlinking === id}
                    onClick={() => setRemoving(null)}
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button type="button" className="btn-compact" onClick={() => setRemoving(id)}>
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {removeError !== null && <WriteError message={removeError.message} hint={removeError.hint} />}
      <PluginWarnings warnings={unlinkWarnings} />

      <form
        className="mt-3 space-y-3"
        onSubmit={(event) => {
          event.preventDefault()
          review()
        }}
      >
        <label className="block text-[11px] font-medium text-ink-soft">
          Link memory ids
          <input
            className="field form-field mt-1 w-48"
            value={input}
            onChange={(event) => handleInput(event.target.value)}
            disabled={state.status === 'linking'}
            placeholder="12, 34"
          />
        </label>
        <div>
          <button type="submit" className="btn-compact" disabled={state.status === 'linking'}>
            Review
          </button>
        </div>
      </form>

      {state.status === 'preview' && (
        <section
          className="mt-2 rounded border border-line bg-canvas/60 p-2"
          aria-label="Review links"
        >
          {state.ids.length === 0 ? (
            <p className="text-[11px] text-muted">
              Nothing to add. Ids already linked, or this memory's own id, are skipped.
            </p>
          ) : (
            <>
              <p className="text-[11px] text-ink-soft">
                This adds {state.ids.length} {state.ids.length === 1 ? 'link' : 'links'}:
              </p>
              <p className="mt-1 text-[11px] text-muted">
                {state.ids.map((id) => (
                  <span key={id}>
                    {previewTitles.has(id) ? (
                      <>
                        {previewTitles.get(id)}{' '}
                        <span className="text-[10px] text-muted">#{id}</span>
                      </>
                    ) : (
                      `#${id}`
                    )}
                    {id !== state.ids[state.ids.length - 1] ? ', ' : ''}
                  </span>
                ))}
              </p>
              <div className="mt-2 flex items-center gap-2">
                <button type="button" className="btn-compact" onClick={() => void link(state.ids)}>
                  Add {state.ids.length === 1 ? 'link' : `${state.ids.length} links`}
                </button>
                <button
                  type="button"
                  className="btn-compact"
                  onClick={() => setState({ status: 'idle' })}
                >
                  Cancel
                </button>
              </div>
            </>
          )}
        </section>
      )}

      {state.status === 'linked' && (
        <p className="mt-2 text-[11px] text-teal-ink" role="status">
          {linkSummary(state.linked, state.skipped)}
        </p>
      )}
      {state.status === 'linked' && <PluginWarnings warnings={state.warnings} />}
      {state.status === 'error' && <WriteError message={state.message} hint={state.hint} />}
    </div>
  )
}
