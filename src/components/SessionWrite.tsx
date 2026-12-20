import { useEffect, useState } from 'react'
import {
  deleteSession,
  getSession,
  isMemoryConflictError,
  isWritesDisabledError,
  updateSession,
} from '../api/client'
import type { SessionDetailRecord } from '../api/types'
import { WriteError, writeFailureHint } from './WriteFeedback'

function titleOf(session: SessionDetailRecord): string {
  return typeof session.info.title === 'string' ? session.info.title : ''
}

type TitleSaveState =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'saved' }
  | { status: 'error'; message: string; hint: string }
  | { status: 'conflict' }

export function SessionTitleEditor({
  session,
  onSaved,
  onWriteRefused,
}: {
  session: SessionDetailRecord
  onSaved: () => void
  onWriteRefused: () => void
}) {
  const [open, setOpen] = useState(false)
  const [base, setBase] = useState<SessionDetailRecord>(session)
  const [title, setTitle] = useState(() => titleOf(session))
  const [state, setState] = useState<TitleSaveState>({ status: 'idle' })

  useEffect(() => {
    if (title === titleOf(base)) {
      setBase(session)
      setTitle(titleOf(session))
    }
  }, [session, base, title])

  const saving = state.status === 'saving'

  async function reloadLatest(): Promise<void> {
    setState({ status: 'saving' })
    try {
      const fresh = await getSession(session.id)
      setBase(fresh)
      setTitle(titleOf(fresh))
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
    if (title.trim() === '') {
      setState({
        status: 'error',
        message: 'Session title cannot be empty.',
        hint: 'Nothing was saved. Your edits are still in the form.',
      })
      return
    }
    setState({ status: 'saving' })
    try {
      // Re-read once before saving and guard in the browser with
      // updated_at, compared as the exact string the server sent (never
      // parsed as a Date).
      const fresh = await getSession(session.id)
      if (fresh.updated_at !== base.updated_at) {
        setState({ status: 'conflict' })
        return
      }
      // The update model is strict and replaces info wholesale, so send
      // back the whole info object as read with only the title changed.
      const updated = await updateSession(session.id, {
        info: { ...base.info, title: title.trim() },
        project_ids: [...base.project_ids],
      })
      setBase(updated)
      setTitle(titleOf(updated))
      setState({ status: 'saved' })
      onSaved()
    } catch (error) {
      if (isMemoryConflictError(error)) {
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
            'session before saving again.',
        ),
      })
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        Edit session title
      </button>
    )
  }

  return (
    <form
      className="rounded-md border border-line bg-panel p-3"
      aria-label="Edit session title"
      onSubmit={(event) => {
        event.preventDefault()
        if (!saving) void save()
      }}
    >
      <label className="block text-[11px] font-medium text-ink-soft">
        Session title
        <input
          className="field form-field mt-1"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          disabled={saving}
          required
        />
      </label>
      <div className="mt-3 flex items-center gap-2">
        <button type="submit" className="btn-secondary" disabled={saving}>
          {saving ? 'Saving…' : 'Save title'}
        </button>
        <button
          type="button"
          className="btn-compact"
          disabled={saving}
          onClick={() => setOpen(false)}
        >
          Close
        </button>
        {state.status === 'saved' && (
          <span className="text-[11px] text-teal-ink" role="status">
            Saved.
          </span>
        )}
      </div>
      {state.status === 'conflict' && (
        <div className="mt-3 rounded-md border border-warn-ink/25 bg-warn-soft p-3" role="alert">
          <p className="text-[12px] text-warn-ink">
            Someone else changed this session since you opened it. Your text is still here, reload
            to see the current version.
          </p>
          <button type="button" className="btn-compact mt-2" onClick={() => void reloadLatest()}>
            Discard my edits and reload latest
          </button>
        </div>
      )}
      {state.status === 'error' && <WriteError message={state.message} hint={state.hint} />}
    </form>
  )
}

type SessionDeleteState =
  | { status: 'idle' }
  | { status: 'confirming' }
  | { status: 'deleting' }
  | { status: 'error'; message: string; hint: string }

export function SessionDelete({
  session,
  onDeleted,
  onWriteRefused,
}: {
  session: SessionDetailRecord
  onDeleted: () => void
  onWriteRefused: () => void
}) {
  const [state, setState] = useState<SessionDeleteState>({ status: 'idle' })
  const title = titleOf(session)
  const label =
    title !== ''
      ? `Delete session “${title}” permanently?`
      : `Delete session #${session.id} (${session.source.agent_name}) permanently?`

  async function remove(): Promise<void> {
    setState({ status: 'deleting' })
    try {
      await deleteSession(session.id)
      onDeleted()
    } catch (error) {
      if (isWritesDisabledError(error)) onWriteRefused()
      setState({
        status: 'error',
        message: error instanceof Error ? error.message : 'The delete failed.',
        hint: writeFailureHint(
          error,
          'Nothing was deleted.',
          'We could not confirm whether this was deleted; it may have been deleted ' +
            'before the response was lost. Check the list before trying again.',
        ),
      })
    }
  }

  if (state.status === 'idle') {
    return (
      <button
        type="button"
        className="btn-compact border-danger-ink/25 text-danger-ink"
        onClick={() => setState({ status: 'confirming' })}
      >
        Delete session
      </button>
    )
  }

  return (
    <div className="rounded-md border border-danger-soft bg-danger-soft/60 p-3">
      <p className="text-[12px] text-danger-ink">{label} This cannot be undone.</p>
      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          className="btn-compact border-danger-ink/25 text-danger-ink"
          disabled={state.status === 'deleting'}
          onClick={() => void remove()}
        >
          {state.status === 'deleting' ? 'Deleting…' : 'Delete permanently'}
        </button>
        <button
          type="button"
          className="btn-compact"
          disabled={state.status === 'deleting'}
          onClick={() => setState({ status: 'idle' })}
        >
          Keep session
        </button>
      </div>
      {state.status === 'error' && <WriteError message={state.message} hint={state.hint} />}
    </div>
  )
}
