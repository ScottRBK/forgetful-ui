import { useEffect, useState } from 'react'
import {
  isWritesDisabledError,
  markMemoryObsolete,
  type PluginWarning,
  restoreMemory,
} from '../api/client'
import type { MemoryRecord } from '../api/types'
import { PluginWarnings, WriteError, writeFailureHint } from './WriteFeedback'

type ArchiveState =
  | { status: 'idle' }
  | { status: 'confirm' }
  | { status: 'archiving' }
  | { status: 'archived'; warnings: PluginWarning[] }
  | { status: 'error'; message: string; hint: string }

type RestoreState =
  | { status: 'idle' }
  | { status: 'restoring' }
  | { status: 'error'; message: string; hint: string }

function parseSupersededBy(value: string): { valid: boolean; id: number | null } {
  const raw = value.trim()
  if (raw === '') return { valid: true, id: null }
  // Only an empty field means "no replacement". Anything else must be a plain
  // memory id: Number('12x') is NaN and must not silently become null, which
  // would archive without the replacement the author typed.
  if (!/^\d+$/.test(raw)) return { valid: false, id: null }
  const id = Number(raw)
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2147483647) return { valid: false, id: null }
  return { valid: true, id }
}

/**
 * Marks a memory obsolete with a reason and an optional superseding memory, and
 * restores an archived memory. Both actions change one record, so both refresh
 * it afterwards rather than guessing what the server did.
 */
export function MemoryArchive({
  memory,
  onChanged,
  onWriteRefused,
  onRestored,
}: {
  memory: MemoryRecord
  onChanged: () => void
  onWriteRefused: () => void
  onRestored?: (warnings: PluginWarning[]) => void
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
    const { id: supersededId } = parseSupersededBy(supersededBy)
    setState({ status: 'archiving' })
    try {
      const result = await markMemoryObsolete(memory.id, {
        reason: reason.trim(),
        superseded_by: supersededId,
      })
      setState({ status: 'archived', warnings: result.plugin_warnings ?? [] })
      onChanged()
    } catch (error) {
      if (isWritesDisabledError(error)) onWriteRefused()
      setState({
        status: 'error',
        message: error instanceof Error ? error.message : 'The archive failed.',
        hint: writeFailureHint(
          error,
          'The memory was not archived. Your reason is still in the form.',
          'We could not confirm whether the memory was archived; it may have been ' +
            'archived before the response was lost. Your reason is still in the form, ' +
            'so check the memory before trying again.',
        ),
      })
    }
  }

  async function restore(): Promise<void> {
    setRestoreState({ status: 'restoring' })
    try {
      const result = await restoreMemory(memory.id)
      // The result goes to the parent: the refetch below flips this record
      // to not-obsolete, unmounting this archived panel, and a confirmation
      // kept only here would disappear with it.
      setRestoreState({ status: 'idle' })
      onRestored?.(result.plugin_warnings ?? [])
      onChanged()
    } catch (error) {
      if (isWritesDisabledError(error)) onWriteRefused()
      setRestoreState({
        status: 'error',
        message: error instanceof Error ? error.message : 'The restore failed.',
        hint: writeFailureHint(
          error,
          'The memory is still archived.',
          'We could not confirm whether the memory was restored; it may have been ' +
            'restored before the response was lost. Check the memory before trying again.',
        ),
      })
    }
  }

  if (memory.is_obsolete) {
    const restoring = restoreState.status === 'restoring'
    return (
      <div className="rounded-md border border-line bg-panel p-3">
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
        </div>
        {state.status === 'archived' && <PluginWarnings warnings={state.warnings} />}
        {restoreState.status === 'error' && (
          <WriteError message={restoreState.message} hint={restoreState.hint} />
        )}
      </div>
    )
  }

  if (state.status === 'idle') {
    return (
      <button
        type="button"
        className="btn-compact border-danger-ink/25 text-danger-ink"
        onClick={() => setState({ status: 'confirm' })}
      >
        Mark obsolete
      </button>
    )
  }

  if (state.status === 'archived') {
    return (
      <div className="rounded-md border border-line bg-panel p-3" role="status">
        <p className="text-[11px] text-teal-ink">
          Memory #{memory.id} is archived and can be restored.
        </p>
        <PluginWarnings warnings={state.warnings} />
      </div>
    )
  }

  const busy = state.status === 'archiving'
  const superseded = parseSupersededBy(supersededBy)
  const canConfirm = reason.trim().length > 0 && superseded.valid && !busy

  return (
    <form
      className="rounded-md border border-danger-soft bg-danger-soft/60 p-3"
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
      <label className="mt-3 block text-[11px] font-medium text-ink-soft">
        Reason
        <textarea
          className="field form-field mt-1 min-h-16"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          disabled={busy}
          required
        />
      </label>
      <label className="mt-3 block text-[11px] font-medium text-ink-soft">
        Superseded by memory id (optional)
        <input
          className="field form-field mt-1 w-24"
          value={supersededBy}
          onChange={(event) => setSupersededBy(event.target.value)}
          disabled={busy}
          inputMode="numeric"
        />
      </label>
      {!superseded.valid && (
        <p className="mt-1 text-[11px] text-danger-ink" role="alert">
          Superseded by must be a memory id, such as 12. Leave it empty for no replacement.
        </p>
      )}
      <div className="mt-3 flex items-center gap-2">
        <button
          type="submit"
          className="btn-compact border-danger-ink/25 text-danger-ink"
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

      {state.status === 'error' && <WriteError message={state.message} hint={state.hint} />}
    </form>
  )
}
