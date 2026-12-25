import { useState } from 'react'
import {
  createMemory,
  isWritesDisabledError,
  type MemoryCreateResult,
  type PluginWarning,
} from '../api/client'
import {
  buildMemoryCreateBody,
  confidenceProblem,
  emptyMemoryFieldValues,
  invalidIdValues,
  MemoryFields,
  type MemoryFieldValues,
} from './MemoryFields'
import { PluginWarnings, WriteError, writeFailureHint } from './WriteFeedback'

type CreateState =
  | { status: 'idle' }
  | { status: 'creating' }
  | { status: 'created'; result: MemoryCreateResult; warnings: PluginWarning[] }
  | { status: 'error'; message: string; hint: string }

/**
 * New-memory form. It posts the whole create body through the shared field
 * list, so provenance and association ids reach the server exactly as typed
 * instead of being dropped by a create-shaped shortcut. On success the caller
 * navigates to the new memory; the warnings ride along in its notice.
 */
export function MemoryCreate({
  onCreated,
  onWriteRefused,
}: {
  onCreated: (result: MemoryCreateResult) => void
  onWriteRefused: () => void
}) {
  const [values, setValues] = useState<MemoryFieldValues>(() => emptyMemoryFieldValues())
  const [state, setState] = useState<CreateState>({ status: 'idle' })
  const creating = state.status === 'creating'

  function patch(next: Partial<MemoryFieldValues>): void {
    setValues((current) => ({ ...current, ...next }))
  }

  async function create(): Promise<void> {
    const confidenceIssue = confidenceProblem(values, null)
    if (confidenceIssue !== null) {
      setState({
        status: 'error',
        message: confidenceIssue,
        hint: 'Nothing was created. Your entries are still in the form.',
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
        hint: 'Fix them or remove them; nothing was created.',
      })
      return
    }
    setState({ status: 'creating' })
    try {
      const result = await createMemory(buildMemoryCreateBody(values))
      setState({ status: 'created', result, warnings: result.plugin_warnings ?? [] })
      onCreated(result)
    } catch (error) {
      if (isWritesDisabledError(error)) onWriteRefused()
      setState({
        status: 'error',
        message: error instanceof Error ? error.message : 'The create failed.',
        hint: writeFailureHint(
          error,
          'Nothing was created. Your entries are still in the form.',
          'We could not confirm whether this was created; it may have been created before ' +
            'the response was lost. Your entries are still in the form, so check the ' +
            'list before creating it again.',
        ),
      })
    }
  }

  return (
    <form
      className="rounded border border-line p-3"
      aria-label="New memory"
      onSubmit={(event) => {
        event.preventDefault()
        if (!creating) void create()
      }}
    >
      <MemoryFields values={values} onChange={patch} disabled={creating} />
      <div className="mt-3 flex items-center gap-2">
        <button type="submit" className="btn-secondary" disabled={creating}>
          {creating ? 'Creating…' : 'Create memory'}
        </button>
        {state.status === 'created' && (
          <span className="text-[11px] text-teal-ink" role="status">
            Created memory #{state.result.id}.
          </span>
        )}
      </div>
      {state.status === 'error' && <WriteError message={state.message} hint={state.hint} />}
      {state.status === 'created' && <PluginWarnings warnings={state.warnings} />}
    </form>
  )
}
