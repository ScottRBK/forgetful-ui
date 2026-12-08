import { useState } from 'react'
import { updateMemory } from '../api/client'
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
  | { status: 'saved'; warnings: string[] }
  | { status: 'error'; message: string }

/**
 * Edit form for one memory. A rejected save leaves every field exactly as the
 * author typed it, because the server's answer is the only thing that changed.
 */
export function MemoryEditor({ memory, onSaved }: { memory: MemoryRecord; onSaved: () => void }) {
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState(memory.title)
  const [content, setContent] = useState(memory.content)
  const [context, setContext] = useState(memory.context ?? '')
  const [importance, setImportance] = useState(String(memory.importance))
  const [keywords, setKeywords] = useState((memory.keywords ?? []).join(', '))
  const [tags, setTags] = useState((memory.tags ?? []).join(', '))
  const [state, setState] = useState<SaveState>({ status: 'idle' })

  const saving = state.status === 'saving'

  async function save(): Promise<void> {
    setState({ status: 'saving' })
    try {
      const updated = await updateMemory(memory.id, {
        title: title.trim(),
        content: content.trim(),
        context: context.trim() === '' ? '' : context.trim(),
        importance: Number(importance),
        keywords: splitList(keywords),
        tags: splitList(tags),
      })
      setTitle(updated.title)
      setContent(updated.content)
      setContext(updated.context ?? '')
      setImportance(String(updated.importance))
      setKeywords((updated.keywords ?? []).join(', '))
      setTags((updated.tags ?? []).join(', '))
      setState({ status: 'saved', warnings: updated.plugin_warnings ?? [] })
      onSaved()
    } catch (error) {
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

      {state.status === 'error' && <WriteError message={state.message} />}
      {state.status === 'saved' && <PluginWarnings warnings={state.warnings} />}
    </form>
  )
}
