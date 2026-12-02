import { useState } from 'react'
import { linkMemories, unlinkMemory } from '../api/client'
import type { MemoryRecord } from '../api/types'
import { PluginWarnings, WriteError } from './WriteFeedback'

function parseIds(value: string): number[] {
  const ids = new Set<number>()
  for (const part of value.split(/[\s,]+/)) {
    if (part.trim() === '') continue
    const parsed = Number(part)
    if (Number.isInteger(parsed) && parsed > 0) ids.add(parsed)
  }
  return Array.from(ids)
}

type LinkState =
  | { status: 'idle' }
  | { status: 'preview'; ids: number[] }
  | { status: 'linking' }
  | { status: 'linked'; warnings: string[] }
  | { status: 'error'; message: string }

/**
 * Links and unlinks memories. Adding more than one is a multi-record write, so
 * it is reviewed before it is sent; a single unlink is confirmed in place.
 */
export function MemoryLinks({
  memory,
  onChanged,
}: {
  memory: MemoryRecord
  onChanged: () => void
}) {
  const linked = memory.linked_memory_ids ?? []
  const [input, setInput] = useState('')
  const [state, setState] = useState<LinkState>({ status: 'idle' })
  const [removing, setRemoving] = useState<number | null>(null)
  const [removeError, setRemoveError] = useState<string | null>(null)

  const alreadyLinked = new Set(linked)

  function review(): void {
    const requested = parseIds(input).filter((id) => id !== memory.id && !alreadyLinked.has(id))
    setState({ status: 'preview', ids: requested })
  }

  async function link(ids: number[]): Promise<void> {
    setState({ status: 'linking' })
    try {
      const result = await linkMemories(memory.id, ids)
      setInput('')
      setState({ status: 'linked', warnings: result.plugin_warnings ?? [] })
      onChanged()
    } catch (error) {
      setState({
        status: 'error',
        message: error instanceof Error ? error.message : 'The link failed.',
      })
    }
  }

  async function unlink(targetId: number): Promise<void> {
    setRemoveError(null)
    try {
      await unlinkMemory(memory.id, targetId)
      setRemoving(null)
      onChanged()
    } catch (error) {
      setRemoveError(error instanceof Error ? error.message : 'The unlink failed.')
    }
  }

  return (
    <div className="rounded border border-line p-3">
      <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted">
        Linked memories
      </p>

      {linked.length === 0 ? (
        <p className="mt-1 text-[11px] text-muted">No links yet.</p>
      ) : (
        <ul className="mt-1 space-y-1">
          {linked.map((id) => (
            <li key={id} className="flex items-center gap-2 text-[11px] text-ink-soft">
              <span>Memory #{id}</span>
              {removing === id ? (
                <>
                  <button
                    type="button"
                    className="btn-compact border border-danger-soft text-danger-ink"
                    onClick={() => void unlink(id)}
                  >
                    Confirm remove
                  </button>
                  <button type="button" className="btn-compact" onClick={() => setRemoving(null)}>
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

      {removeError !== null && <WriteError message={removeError} />}

      <form
        className="mt-3 flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          review()
        }}
      >
        <label className="text-[11px] font-medium text-ink-soft">
          Link memory ids
          <input
            className="field mt-1 w-48"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            disabled={state.status === 'linking'}
            placeholder="12, 34"
          />
        </label>
        <button type="submit" className="btn-compact" disabled={state.status === 'linking'}>
          Review
        </button>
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
              <p className="mt-1 text-[11px] text-muted">{state.ids.join(', ')}</p>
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
          Links saved.
        </p>
      )}
      {state.status === 'linked' && <PluginWarnings warnings={state.warnings} />}
      {state.status === 'error' && <WriteError message={state.message} />}
    </div>
  )
}
