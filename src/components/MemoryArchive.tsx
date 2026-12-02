import { useEffect, useState } from 'react'
import { markMemoryObsolete, restoreMemory } from '../api/client'
import type { MemoryRecord } from '../api/types'
import { PluginWarnings, WriteError } from './WriteFeedback'

type ArchiveState =
  | { status: 'idle' }
  | { status: 'confirm' }
  | { status: 'archiving' }
  | { status: 'archived'; warnings: string[] }
  | { status: 'error'; message: string }

type RestoreState =
  | { status: 'idle' }
  | { status: 'restoring' }
  | { status: 'restored'; warnings: string[] }
  | { status: 'error'; message: string }

/**
 * Marks a memory obsolete with a reason and an optional superseding memory, and
 * restores an archived memory. Both actions change one record, so both refresh
 * it afterwards rather than guessing what the server did.
 */
export function MemoryArchive({
  memory,
  onChanged,
}: {
  memory: MemoryRecord
  onChanged: () => void
}) {
  const [state, setState] = useState<ArchiveState>({ status: 'idle' })
  const [restoreState, setRestoreState] = useState<RestoreState>({ status: 'idle' })
  const [reason, setReason] = useState('')
  const [supersededBy, setSupersededBy] = useState('')

  // The refreshed record is the source of truth for whether this memory is
  // archived, so a confirmation or success state from the other side of the
  // transition must not survive it.
  useEffect(() => {
    if (!memory.is_obsolete) setState({ status: 'idle' })
  }, [memory.is_obsolete])

  async function archive(): Promise<void> {
    const superseded = supersededBy.trim()
    const supersededId = superseded === '' ? null : Number(superseded)
    setState({ status: 'archiving' })
    try {
      const result = await markMemoryObsolete(memory.id, {
        reason: reason.trim(),
        superseded_by:
          supersededId !== null && Number.isInteger(supersededId) && supersededId > 0
            ? supersededId
            : null,
      })
      setState({ status: 'archived', warnings: result.plugin_warnings ?? [] })
      onChanged()
    } catch (error) {
      setState({
        status: 'error',
        message: error instanceof Error ? error.message : 'The archive failed.',
      })
    }
  }

  async function restore(): Promise<void> {
    setRestoreState({ status: 'restoring' })
    try {
      const result = await restoreMemory(memory.id)
      setRestoreState({ status: 'restored', warnings: result.plugin_warnings ?? [] })
      onChanged()
    } catch (error) {
      setRestoreState({
        status: 'error',
        message: error instanceof Error ? error.message : 'The restore failed.',
      })
    }
  }

  if (memory.is_obsolete) {
    const restoring = restoreState.status === 'restoring'
    return (
      <div className="rounded border border-line p-3">
        <p className="text-[11px] leading-relaxed text-ink-soft">
          This memory is archived. Restoring it clears the obsolete flag and puts it back into lists
          and graphs.
        </p>
        <div className="mt-2 flex items-center gap-2">
          <button
            type="button"
            className="btn-compact"
            disabled={restoring}
            onClick={() => void restore()}
          >
            {restoring ? 'Restoring…' : 'Restore memory'}
          </button>
          {restoreState.status === 'restored' && (
            <span className="text-[11px] text-teal-ink" role="status">
              Restored.
            </span>
          )}
        </div>
        {state.status === 'archived' && <PluginWarnings warnings={state.warnings} />}
        {restoreState.status === 'error' && <WriteError message={restoreState.message} />}
        {restoreState.status === 'restored' && <PluginWarnings warnings={restoreState.warnings} />}
      </div>
    )
  }

  if (state.status === 'idle') {
    return (
      <button
        type="button"
        className="btn-compact border border-danger-soft text-danger-ink"
        onClick={() => setState({ status: 'confirm' })}
      >
        Mark obsolete
      </button>
    )
  }

  if (state.status === 'archived') {
    return (
      <div className="rounded border border-line p-3" role="status">
        <p className="text-[11px] text-teal-ink">
          Memory #{memory.id} is marked obsolete. Restore it here while write mode is on.
        </p>
        <PluginWarnings warnings={state.warnings} />
      </div>
    )
  }

  const busy = state.status === 'archiving'
  const canConfirm = reason.trim().length > 0 && !busy

  return (
    <form
      className="rounded border border-danger-soft p-3"
      aria-label="Mark memory obsolete"
      onSubmit={(event) => {
        event.preventDefault()
        if (canConfirm) void archive()
      }}
    >
      <p className="text-[12px] font-medium text-danger-ink">Mark memory #{memory.id} obsolete?</p>
      <p className="mt-1 text-[11px] leading-relaxed text-ink-soft">
        The memory stays in the database and drops out of lists and graphs. Restore it from this
        panel when you need it back.
      </p>
      <label className="mt-2 block text-[11px] font-medium text-ink-soft">
        Reason
        <textarea
          className="field mt-1 min-h-16 w-full"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          disabled={busy}
          required
        />
      </label>
      <label className="mt-2 block text-[11px] font-medium text-ink-soft">
        Superseded by memory id (optional)
        <input
          className="field mt-1 w-32"
          value={supersededBy}
          onChange={(event) => setSupersededBy(event.target.value)}
          disabled={busy}
          inputMode="numeric"
        />
      </label>
      <div className="mt-3 flex items-center gap-2">
        <button
          type="submit"
          className="btn-compact border border-danger-soft bg-danger-soft text-danger-ink"
          disabled={!canConfirm}
        >
          {busy ? 'Archiving…' : 'Mark obsolete'}
        </button>
        <button
          type="button"
          className="btn-compact"
          disabled={busy}
          onClick={() => setState({ status: 'idle' })}
        >
          Cancel
        </button>
      </div>

      {state.status === 'error' && <WriteError message={state.message} />}
    </form>
  )
}
