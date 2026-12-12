import { useState } from 'react'
import {
  isWritesDisabledError,
  type MemoryWriteInput,
  type PluginWarning,
  updateMemory,
} from '../api/client'
import type { MemoryRecord } from '../api/types'
import { PluginWarnings, WriteError } from './WriteFeedback'

function splitList(value: string): string[] {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

type SaveState =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'saved'; warnings: PluginWarning[] }
  | { status: 'error'; message: string }

/**
 * Edit form for one memory. Only changed fields are sent: the server's update
 * accepts a partial record and every field sent replaces what is stored, so a
 * title-only edit must not resend content an agent changed meanwhile, re-split
 * a keyword that legitimately contains a comma, or trim whitespace the author
 * meant. A rejected save leaves every field exactly as the author typed it,
 * because the server's answer is the only thing that changed.
 */
export function MemoryEditor({
  memory,
  onSaved,
  onWriteRefused,
}: {
  memory: MemoryRecord
  onSaved: () => void
  onWriteRefused: () => void
}) {
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState(memory.title)
  const [content, setContent] = useState(memory.content)
  const [context, setContext] = useState(memory.context ?? '')
  const [importance, setImportance] = useState(String(memory.importance))
  const [keywords, setKeywords] = useState((memory.keywords ?? []).join(', '))
  const [tags, setTags] = useState((memory.tags ?? []).join(', '))
  const [state, setState] = useState<SaveState>({ status: 'idle' })

  const saving = state.status === 'saving'

  function buildInput(): MemoryWriteInput {
    const input: MemoryWriteInput = {}
    if (title.trim() !== memory.title) input.title = title.trim()
    // Content is sent exactly as typed: trimming here would silently alter a
    // record the author did not touch on a title-only edit.
    if (content !== memory.content) input.content = content
    // The server requires min_length=1 on update, so an empty context is
    // omitted rather than sent: it means "leave the stored context alone".
    // Clearing a stored context is not expressible and stays stored.
    const nextContext = context.trim()
    const prevContext = (memory.context ?? '').trim()
    if (nextContext !== prevContext && nextContext !== '') input.context = nextContext
    if (Number(importance) !== memory.importance) input.importance = Number(importance)
    // Keywords and tags are compared as typed, not after splitting: joining a
    // stored ["research, notes"] renders as "research, notes", and splitting
    // that on every save would corrupt the value the author never touched.
    if (keywords !== (memory.keywords ?? []).join(', ')) input.keywords = splitList(keywords)
    if (tags !== (memory.tags ?? []).join(', ')) input.tags = splitList(tags)
    return input
  }

  async function save(): Promise<void> {
    setState({ status: 'saving' })
    try {
      const updated = await updateMemory(memory.id, buildInput())
      setTitle(updated.title)
      setContent(updated.content)
      setContext(updated.context ?? '')
      setImportance(String(updated.importance))
      setKeywords((updated.keywords ?? []).join(', '))
      setTags((updated.tags ?? []).join(', '))
      setState({ status: 'saved', warnings: updated.plugin_warnings ?? [] })
      onSaved()
    } catch (error) {
      if (isWritesDisabledError(error)) onWriteRefused()
      setState({
        status: 'error',
        message: error instanceof Error ? error.message : 'The save failed.',
      })
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        Edit memory
      </button>
    )
  }

  return (
    <form
      className="rounded border border-line p-3"
      aria-label="Edit memory"
      onSubmit={(event) => {
        event.preventDefault()
        if (!saving) void save()
      }}
    >
      <div className="space-y-2">
        <label className="block text-[11px] font-medium text-ink-soft">
          Title
          <input
            className="field mt-1 w-full"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            disabled={saving}
            required
          />
        </label>
        <label className="block text-[11px] font-medium text-ink-soft">
          Content
          <textarea
            className="field mt-1 min-h-24 w-full"
            value={content}
            onChange={(event) => setContent(event.target.value)}
            disabled={saving}
            required
          />
        </label>
        <label className="block text-[11px] font-medium text-ink-soft">
          Context
          <textarea
            className="field mt-1 min-h-16 w-full"
            value={context}
            onChange={(event) => setContext(event.target.value)}
            disabled={saving}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <label className="block text-[11px] font-medium text-ink-soft">
            Importance
            <select
              className="field mt-1"
              value={importance}
              onChange={(event) => setImportance(event.target.value)}
              disabled={saving}
            >
              {Array.from({ length: 10 }, (_, index) => String(index + 1)).map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          <label className="block min-w-40 flex-1 text-[11px] font-medium text-ink-soft">
            Keywords
            <input
              className="field mt-1 w-full"
              value={keywords}
              onChange={(event) => setKeywords(event.target.value)}
              disabled={saving}
            />
          </label>
          <label className="block min-w-40 flex-1 text-[11px] font-medium text-ink-soft">
            Tags
            <input
              className="field mt-1 w-full"
              value={tags}
              onChange={(event) => setTags(event.target.value)}
              disabled={saving}
            />
          </label>
        </div>
      </div>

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
        {state.status === 'saved' && (
          <span className="text-[11px] text-teal-ink" role="status">
            Saved.
          </span>
        )}
      </div>

      {state.status === 'error' && (
        <WriteError
          message={state.message}
          hint="Nothing was changed. Your edits are still in the form."
        />
      )}
      {state.status === 'saved' && <PluginWarnings warnings={state.warnings} />}
    </form>
  )
}
