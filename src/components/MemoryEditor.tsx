import { useEffect, useRef, useState } from 'react'
import {
  getMemory,
  isMemoryConflictError,
  isWritesDisabledError,
  type PluginWarning,
  updateMemory,
} from '../api/client'
import type { MemoryRecord } from '../api/types'
import {
  buildMemoryUpdateBody,
  commaEntryConflicts,
  confidenceProblem,
  invalidIdValues,
  MemoryFields,
  type MemoryFieldValues,
  memoryFieldValuesFromRecord,
} from './MemoryFields'
import { PluginWarnings, WriteError, writeFailureHint } from './WriteFeedback'

type SaveState =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'saved'; warnings: PluginWarning[] }
  | { status: 'error'; message: string; hint: string }
  | { status: 'conflict' }

/**
 * Edit form for one memory. Only changed fields are sent (see
 * buildMemoryUpdateBody). A rejected save leaves every field exactly as the
 * author typed it.
 */
export function MemoryEditor({
  memory,
  onSaved,
  onEdited,
  onWriteRefused,
}: {
  memory: MemoryRecord
  onSaved: (updated: MemoryRecord) => void
  onEdited?: () => void
  onWriteRefused: () => void
}) {
  const [open, setOpen] = useState(false)
  const [base, setBase] = useState<MemoryRecord>(memory)
  const [values, setValues] = useState<MemoryFieldValues>(() => memoryFieldValuesFromRecord(memory))
  const [state, setState] = useState<SaveState>({ status: 'idle' })
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set())

  const saving = state.status === 'saving'
  const valuesRef = useRef(values)
  valuesRef.current = values
  const baseRef = useRef(base)
  baseRef.current = base
  const touchedRef = useRef(touched)
  touchedRef.current = touched

  // Clean means "the save body would carry nothing": the same semantic
  // comparison the builder makes, so a whitespace-only touch does not pin
  // the editor to a superseded baseline. The baseline record is kept
  // exactly as the server sent it, updated_at included (microseconds and
  // all, never parsed as a Date), so the save-time guard compares strings.
  function isClean(): boolean {
    const body = buildMemoryUpdateBody(valuesRef.current, baseRef.current, touchedRef.current)
    return Object.keys(body).length === 0
  }

  function syncFromRecord(record: MemoryRecord): void {
    setBase(record)
    setValues(memoryFieldValuesFromRecord(record))
    setTouched(new Set())
  }

  // A refreshed record replaces the baseline only while the form holds no
  // unsaved edits. With unsaved edits the baseline deliberately stays
  // stale, so the save surfaces the conflict instead of quietly writing
  // superseded text over the newer record.
  useEffect(() => {
    const body = buildMemoryUpdateBody(valuesRef.current, baseRef.current, touchedRef.current)
    const clean = Object.keys(body).length === 0
    if (clean) {
      setBase(memory)
      setValues(memoryFieldValuesFromRecord(memory))
      setTouched(new Set())
      setState((current) => (current.status === 'conflict' ? { status: 'idle' } : current))
    }
  }, [memory])

  function openEditor(): void {
    if (isClean()) syncFromRecord(memory)
    setOpen(true)
  }

  function patch(next: Partial<MemoryFieldValues>): void {
    onEdited?.()
    setValues((current) => ({ ...current, ...next }))
    setTouched((current) => new Set([...current, ...Object.keys(next)]))
  }

  function applySaved(updated: MemoryRecord, warnings: PluginWarning[]): void {
    syncFromRecord(updated)
    setState({ status: 'saved', warnings })
    onSaved(updated)
  }

  async function reloadLatest(): Promise<void> {
    setState({ status: 'saving' })
    try {
      const fresh = await getMemory(memory.id)
      syncFromRecord(fresh)
      setState({ status: 'idle' })
    } catch (error) {
      setState({
        status: 'error',
        message: error instanceof Error ? error.message : 'The reload failed.',
        hint: 'Your edits are still in the form.',
      })
    }
  }

  async function save(): Promise<void> {
    const commaConflicts = commaEntryConflicts(values, base, touched)
    if (commaConflicts.length > 0) {
      const named = commaConflicts
        .map(({ label, entry }) => `${label} contains ${JSON.stringify(entry)}`)
        .join('; ')
      setState({
        status: 'error',
        message: `Nothing was saved: ${named}, which includes a comma. Editing that field would split the entry into fragments, so leave it unchanged to save other edits, or remove the entry entirely first.`,
        hint: 'Your edits are still in the form.',
      })
      return
    }
    const confidenceIssue = confidenceProblem(values, base.confidence)
    if (confidenceIssue !== null) {
      setState({
        status: 'error',
        message: confidenceIssue,
        hint: 'Nothing was saved. Your edits are still in the form.',
      })
      return
    }
    const invalid = invalidIdValues(values)
    if (invalid.length > 0) {
      const named = invalid
        .map(({ label, token }) => `${label}: ${JSON.stringify(token)}`)
        .join('; ')
      setState({
        status: 'error',
        message: `These association ids are not whole numbers: ${named}.`,
        hint: 'Fix them or remove them; nothing was saved.',
      })
      return
    }
    setState({ status: 'saving' })
    try {
      // Re-read once before saving and guard in the browser with
      // updated_at, compared as the exact string the server sent (never
      // parsed as a Date, which would drop the microseconds). If the
      // record moved since the baseline was read, surface the conflict
      // and send no update; the draft stays in the form.
      const fresh = await getMemory(memory.id)
      if (fresh.updated_at !== base.updated_at) {
        setState({ status: 'conflict' })
        return
      }
      const updated = await updateMemory(memory.id, buildMemoryUpdateBody(values, base, touched))
      applySaved(updated, updated.plugin_warnings ?? [])
    } catch (error) {
      if (isMemoryConflictError(error)) {
        // Keep the draft exactly as typed; offer an explicit reload below.
        setState({ status: 'conflict' })
        return
      }
      if (isWritesDisabledError(error)) onWriteRefused()
      setState({
        status: 'error',
        message: error instanceof Error ? error.message : 'The save failed.',
        hint: writeFailureHint(
          error,
          'Nothing was changed. Your edits are still in the form.',
          'We could not confirm whether this was saved; it may have been saved before ' +
            'the response was lost. Your edits are still in the form, so check the ' +
            'memory before saving again.',
        ),
      })
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn-secondary" onClick={openEditor}>
        Edit memory
      </button>
    )
  }

  return (
    <form
      className="rounded-md border border-line bg-panel p-3"
      aria-label="Edit memory"
      onSubmit={(event) => {
        event.preventDefault()
        if (!saving) void save()
      }}
    >
      <MemoryFields values={values} onChange={patch} disabled={saving} />

      <div className="mt-3 flex items-center gap-2">
        <button type="submit" className="btn-secondary" disabled={saving}>
          {saving ? 'Saving…' : 'Save changes'}
        </button>
        <button
          type="button"
          className="btn-compact"
          disabled={saving}
          onClick={() => setOpen(false)}
        >
          Close
        </button>
      </div>

      {state.status === 'conflict' && (
        <div className="mt-3 rounded-md border border-warn-ink/25 bg-warn-soft p-3" role="alert">
          <p className="text-[12px] text-warn-ink">
            Someone else changed this memory since you opened it. Your text is still here, reload to
            see the current version.
          </p>
          <button type="button" className="btn-compact mt-2" onClick={() => void reloadLatest()}>
            Discard my edits and reload latest
          </button>
        </div>
      )}

      {state.status === 'error' && <WriteError message={state.message} hint={state.hint} />}
      {state.status === 'saved' && <PluginWarnings warnings={state.warnings} />}
    </form>
  )
}
