import { useEffect, useRef, useState } from 'react'
import {
  createSkill,
  deleteSkill,
  exportSkill,
  getSkill,
  importSkill,
  isMemoryConflictError,
  isWritesDisabledError,
  type PluginWarning,
  type SkillCreateInput,
  updateSkill,
} from '../api/client'
import type { SkillRecord } from '../api/types'
import { invalidIdTokens, listFieldChanged, splitList } from './MemoryFields'
import { useUnsavedWarning } from './ProjectWrite'
import { PluginWarnings, WriteError, writeFailureHint } from './WriteFeedback'

interface SkillValues {
  name: string
  description: string
  content: string
  license: string
  compatibility: string
  allowedTools: string
  metadata: string
  tags: string
  importance: string
  projectId: string
}

function valuesFromRecord(record: SkillRecord): SkillValues {
  return {
    name: record.name,
    description: record.description ?? '',
    content: record.content ?? '',
    license: record.license ?? '',
    compatibility: record.compatibility ?? '',
    allowedTools: (record.allowed_tools ?? []).join(', '),
    metadata: record.metadata ? JSON.stringify(record.metadata, null, 2) : '',
    tags: (record.tags ?? []).join(', '),
    importance: String(record.importance ?? 7),
    projectId:
      record.project_id === null || record.project_id === undefined
        ? ''
        : String(record.project_id),
  }
}

function emptyValues(): SkillValues {
  return {
    name: '',
    description: '',
    content: '',
    license: '',
    compatibility: '',
    allowedTools: '',
    metadata: '',
    tags: '',
    importance: '7',
    projectId: '',
  }
}

function parseMetadata(text: string): Record<string, unknown> | null | undefined {
  if (text.trim() === '') return undefined
  try {
    const parsed: unknown = JSON.parse(text)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    return parsed as Record<string, unknown>
  } catch {
    return null
  }
}

function metadataProblem(text: string): string | null {
  if (text.trim() === '') return null
  return parseMetadata(text) === null
    ? 'Metadata must be a JSON object (for example {"author":"me"}).'
    : null
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a.localeCompare(b),
  )
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(',')}}`
}

function projectIdProblem(values: SkillValues): string | null {
  const invalid = invalidIdTokens(values.projectId)
  return invalid.length > 0
    ? `Project id ${invalid.map((t) => JSON.stringify(t)).join(', ')} is not a whole number.`
    : null
}

function buildCreateBody(values: SkillValues): SkillCreateInput {
  const body: SkillCreateInput = {
    name: values.name.trim(),
    description: values.description.trim(),
    // Content goes exactly as typed: leading/trailing whitespace and
    // newlines are part of the skill instructions, never trimmed.
    content: values.content,
    tags: splitList(values.tags),
  }
  if (values.license.trim() !== '') body.license = values.license.trim()
  if (values.compatibility.trim() !== '') body.compatibility = values.compatibility.trim()
  const allowedTools = splitList(values.allowedTools)
  if (allowedTools.length > 0) body.allowed_tools = allowedTools
  const metadata = parseMetadata(values.metadata)
  if (metadata !== undefined && metadata !== null) body.metadata = metadata
  const importance = Number(values.importance)
  if (Number.isInteger(importance) && importance >= 1 && importance <= 10) {
    body.importance = importance
  }
  const projectId = values.projectId.trim()
  if (projectId !== '') body.project_id = Number(projectId)
  return body
}

function changedBody(
  values: SkillValues,
  base: SkillRecord,
  touched: ReadonlySet<string>,
): Record<string, unknown> {
  const input: Record<string, unknown> = {}
  if (values.name.trim() !== base.name.trim()) input.name = values.name.trim()
  if (values.description.trim() !== (base.description ?? '').trim()) {
    input.description = values.description.trim()
  }
  // Exact comparison, exact send: content is never trimmed or reformatted.
  if (values.content !== (base.content ?? '')) input.content = values.content
  if (values.license.trim() !== (base.license ?? '').trim()) {
    input.license = values.license.trim()
  }
  if (values.compatibility.trim() !== (base.compatibility ?? '').trim()) {
    input.compatibility = values.compatibility.trim()
  }
  if (
    listFieldChanged(values.allowedTools, base.allowed_tools ?? [], touched.has('allowedTools'))
  ) {
    input.allowed_tools = splitList(values.allowedTools)
  }
  const metadata = parseMetadata(values.metadata)
  if (
    metadata !== undefined &&
    metadata !== null &&
    canonicalJson(metadata) !== canonicalJson(base.metadata ?? null)
  ) {
    input.metadata = metadata
  }
  if (listFieldChanged(values.tags, base.tags ?? [], touched.has('tags'))) {
    input.tags = splitList(values.tags)
  }
  if (Number(values.importance) !== (base.importance ?? 7)) {
    input.importance = Number(values.importance)
  }
  const projectId = values.projectId.trim()
  const baseProjectId =
    base.project_id === null || base.project_id === undefined ? null : Number(base.project_id)
  if (projectId !== '' && Number(projectId) !== baseProjectId) {
    input.project_id = Number(projectId)
  }
  return input
}

const labelClass = 'block text-[11px] font-medium text-ink-soft'

function SkillFields({
  values,
  onChange,
  disabled,
}: {
  values: SkillValues
  onChange: (patch: Partial<SkillValues>) => void
  disabled: boolean
}) {
  return (
    <div className="space-y-2">
      <label className={labelClass}>
        Name
        <input
          className="field mt-1 w-full"
          value={values.name}
          onChange={(event) => onChange({ name: event.target.value })}
          disabled={disabled}
          required
          placeholder="kebab-case-name"
        />
      </label>
      <label className={labelClass}>
        Description
        <textarea
          className="field mt-1 min-h-16 w-full"
          value={values.description}
          onChange={(event) => onChange({ description: event.target.value })}
          disabled={disabled}
          required
        />
      </label>
      <label className={labelClass}>
        Content
        <textarea
          className="field mt-1 min-h-32 w-full"
          value={values.content}
          onChange={(event) => onChange({ content: event.target.value })}
          disabled={disabled}
          required
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <label className={`min-w-32 flex-1 ${labelClass}`}>
          License
          <input
            className="field mt-1 w-full"
            value={values.license}
            onChange={(event) => onChange({ license: event.target.value })}
            disabled={disabled}
            placeholder="MIT"
          />
        </label>
        <label className={`min-w-40 flex-1 ${labelClass}`}>
          Compatibility
          <input
            className="field mt-1 w-full"
            value={values.compatibility}
            onChange={(event) => onChange({ compatibility: event.target.value })}
            disabled={disabled}
            placeholder="Requires Python 3.14+"
          />
        </label>
        <label className={`min-w-32 flex-1 ${labelClass}`}>
          Importance
          <select
            className="field mt-1 w-full"
            value={values.importance}
            onChange={(event) => onChange({ importance: event.target.value })}
            disabled={disabled}
          >
            {Array.from({ length: 10 }, (_, index) => String(index + 1)).map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label className={`min-w-32 flex-1 ${labelClass}`}>
          Project id
          <input
            className="field mt-1 w-full"
            value={values.projectId}
            onChange={(event) => onChange({ projectId: event.target.value })}
            disabled={disabled}
            placeholder="7"
          />
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <label className={`min-w-40 flex-1 ${labelClass}`}>
          Allowed tools
          <input
            className="field mt-1 w-full"
            value={values.allowedTools}
            onChange={(event) => onChange({ allowedTools: event.target.value })}
            disabled={disabled}
            placeholder="Read, Bash"
          />
        </label>
        <label className={`min-w-40 flex-1 ${labelClass}`}>
          Tags
          <input
            className="field mt-1 w-full"
            value={values.tags}
            onChange={(event) => onChange({ tags: event.target.value })}
            disabled={disabled}
          />
        </label>
      </div>
      <label className={labelClass}>
        Metadata
        <textarea
          className="field mt-1 min-h-16 w-full font-mono"
          value={values.metadata}
          onChange={(event) => onChange({ metadata: event.target.value })}
          disabled={disabled}
          placeholder='{"author":"me"}'
        />
      </label>
    </div>
  )
}

type SkillSaveState =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'saved'; warnings: PluginWarning[] }
  | { status: 'error'; message: string; hint: string }
  | { status: 'conflict' }

export function SkillEditor({
  skill,
  onSaved,
  onWriteRefused,
}: {
  skill: SkillRecord
  onSaved: () => void
  onWriteRefused: () => void
}) {
  const [open, setOpen] = useState(false)
  const [base, setBase] = useState<SkillRecord>(skill)
  const [values, setValues] = useState<SkillValues>(() => valuesFromRecord(skill))
  const [state, setState] = useState<SkillSaveState>({ status: 'idle' })
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set())
  const valuesRef = useRef(values)
  valuesRef.current = values
  const baseRef = useRef(base)
  baseRef.current = base
  const touchedRef = useRef(touched)
  touchedRef.current = touched

  useEffect(() => {
    const body = changedBody(valuesRef.current, baseRef.current, touchedRef.current)
    if (Object.keys(body).length === 0 && metadataProblem(valuesRef.current.metadata) === null) {
      setBase(skill)
      setValues(valuesFromRecord(skill))
      setTouched(new Set())
    }
  }, [skill])

  const saving = state.status === 'saving'
  const dirty =
    Object.keys(changedBody(values, base, touched)).length > 0 ||
    metadataProblem(values.metadata) !== null
  useUnsavedWarning(dirty)

  function patch(next: Partial<SkillValues>): void {
    setValues((current) => ({ ...current, ...next }))
    setTouched((current) => new Set([...current, ...Object.keys(next)]))
  }

  async function reloadLatest(): Promise<void> {
    setState({ status: 'saving' })
    try {
      const fresh = await getSkill(skill.id)
      setBase(fresh)
      setValues(valuesFromRecord(fresh))
      setTouched(new Set())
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
    const metadataIssue = metadataProblem(values.metadata)
    if (metadataIssue !== null) {
      setState({
        status: 'error',
        message: metadataIssue,
        hint: 'Nothing was saved. Your edits are still in the form.',
      })
      return
    }
    const projectProblem = projectIdProblem(values)
    if (projectProblem !== null) {
      setState({
        status: 'error',
        message: projectProblem,
        hint: 'Nothing was saved. Your edits are still in the form.',
      })
      return
    }
    setState({ status: 'saving' })
    try {
      // Re-read once before saving and guard in the browser with
      // updated_at, compared as the exact string the server sent (never
      // parsed as a Date).
      const fresh = await getSkill(skill.id)
      if (fresh.updated_at !== base.updated_at) {
        setState({ status: 'conflict' })
        return
      }
      const updated = await updateSkill(
        skill.id,
        changedBody(values, base, touched) as Parameters<typeof updateSkill>[1],
      )
      setBase(updated)
      setValues(valuesFromRecord(updated))
      setTouched(new Set())
      setState({ status: 'saved', warnings: updated.plugin_warnings ?? [] })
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
            'skill before saving again.',
        ),
      })
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        Edit skill
      </button>
    )
  }

  return (
    <form
      className="rounded border border-line p-3"
      aria-label="Edit skill"
      onSubmit={(event) => {
        event.preventDefault()
        if (!saving) void save()
      }}
    >
      <SkillFields values={values} onChange={patch} disabled={saving} />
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
      {state.status === 'conflict' && (
        <div className="mt-3 rounded border border-warn-ink/25 bg-warn-soft p-3" role="alert">
          <p className="text-[12px] text-warn-ink">
            Someone else changed this skill since you opened it. Your text is still here, reload to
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

type SkillDeleteState =
  | { status: 'idle' }
  | { status: 'confirming' }
  | { status: 'deleting' }
  | { status: 'error'; message: string; hint: string }

export function SkillDelete({
  skill,
  onDeleted,
  onWriteRefused,
}: {
  skill: SkillRecord
  onDeleted: () => void
  onWriteRefused: () => void
}) {
  const [state, setState] = useState<SkillDeleteState>({ status: 'idle' })

  async function remove(): Promise<void> {
    setState({ status: 'deleting' })
    try {
      await deleteSkill(skill.id)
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
        className="btn-compact border border-danger-soft text-danger-ink"
        onClick={() => setState({ status: 'confirming' })}
      >
        Delete skill
      </button>
    )
  }

  return (
    <div className="rounded border border-danger-soft p-3">
      <p className="text-[12px] text-danger-ink">
        Delete skill “{skill.name}” permanently? This cannot be undone.
      </p>
      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          className="btn-compact border border-danger-soft text-danger-ink"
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
          Keep skill
        </button>
      </div>
      {state.status === 'error' && <WriteError message={state.message} hint={state.hint} />}
    </div>
  )
}

type SkillCreateState =
  | { status: 'idle' }
  | { status: 'creating' }
  | { status: 'error'; message: string; hint: string }

export function SkillCreateForm({
  onCreated,
  onWriteRefused,
}: {
  onCreated: (result: { id: number }) => void
  onWriteRefused: () => void
}) {
  const [values, setValues] = useState<SkillValues>(() => emptyValues())
  const [state, setState] = useState<SkillCreateState>({ status: 'idle' })
  const creating = state.status === 'creating'
  const dirty =
    values.name !== '' ||
    values.description !== '' ||
    values.content !== '' ||
    values.license !== '' ||
    values.compatibility !== '' ||
    values.allowedTools !== '' ||
    values.metadata !== '' ||
    values.tags !== '' ||
    values.importance !== '7' ||
    values.projectId !== ''
  useUnsavedWarning(dirty)

  function patch(next: Partial<SkillValues>): void {
    setValues((current) => ({ ...current, ...next }))
  }

  async function create(): Promise<void> {
    const metadataIssue = metadataProblem(values.metadata)
    if (metadataIssue !== null) {
      setState({
        status: 'error',
        message: metadataIssue,
        hint: 'Nothing was created. Your entries are still in the form.',
      })
      return
    }
    const projectProblem = projectIdProblem(values)
    if (projectProblem !== null) {
      setState({
        status: 'error',
        message: projectProblem,
        hint: 'Nothing was created. Your entries are still in the form.',
      })
      return
    }
    setState({ status: 'creating' })
    try {
      const result = await createSkill(buildCreateBody(values))
      onCreated(result)
    } catch (error) {
      if (isWritesDisabledError(error)) onWriteRefused()
      setState({
        status: 'error',
        message: error instanceof Error ? error.message : 'The create failed.',
        hint: writeFailureHint(
          error,
          'Nothing was created. Your entries are still in the form.',
          'We could not confirm whether this was created; it may have been created ' +
            'before the response was lost. Your entries are still in the form, so ' +
            'check the list before creating it again.',
        ),
      })
    }
  }

  return (
    <form
      className="rounded border border-line p-3"
      aria-label="New skill"
      onSubmit={(event) => {
        event.preventDefault()
        if (!creating) void create()
      }}
    >
      <SkillFields values={values} onChange={patch} disabled={creating} />
      <div className="mt-3 flex items-center gap-2">
        <button type="submit" className="btn-secondary" disabled={creating}>
          {creating ? 'Creating…' : 'Create skill'}
        </button>
      </div>
      {state.status === 'error' && <WriteError message={state.message} hint={state.hint} />}
    </form>
  )
}

/**
 * Merge the form's optional fields into the SKILL.md frontmatter. The
 * import route reads only skill_md/project_id/importance from the JSON
 * body and takes every other field from the frontmatter, so these values
 * have to land there to count. With every optional field empty the input
 * is returned byte-identical, exactly as pasted or picked.
 */
function mergeImportFrontmatter(
  markdown: string,
  fields: {
    license: string
    compatibility: string
    allowedTools: string
    metadata: string
    tags: string
  },
): string {
  const entries: [string, string][] = []
  if (fields.license.trim() !== '') entries.push(['license', JSON.stringify(fields.license.trim())])
  if (fields.compatibility.trim() !== '') {
    entries.push(['compatibility', JSON.stringify(fields.compatibility.trim())])
  }
  const allowedTools = splitList(fields.allowedTools)
  if (allowedTools.length > 0) entries.push(['allowed-tools', JSON.stringify(allowedTools)])
  const tags = splitList(fields.tags)
  if (tags.length > 0) entries.push(['tags', JSON.stringify(tags)])
  const metadata = parseMetadata(fields.metadata)
  if (metadata !== undefined && metadata !== null)
    entries.push(['metadata', JSON.stringify(metadata)])
  if (entries.length === 0) return markdown

  const lines = markdown.split('\n')
  const open = lines.findIndex((line) => line.trim() === '---')
  if (open === -1) return markdown
  const close = lines.findIndex((line, index) => index > open && line.trim() === '---')
  if (close === -1) return markdown

  const frontmatter = lines.slice(open + 1, close)
  for (const [key, value] of entries) {
    const existing = frontmatter.findIndex((line) => line.startsWith(`${key}:`))
    const rendered = `${key}: ${value}`
    if (existing >= 0) frontmatter[existing] = rendered
    else frontmatter.push(rendered)
  }
  return [...lines.slice(0, open + 1), ...frontmatter, ...lines.slice(close)].join('\n')
}

type SkillImportState =
  | { status: 'idle' }
  | { status: 'importing' }
  | { status: 'imported'; name: string; warnings: PluginWarning[] }
  | { status: 'error'; message: string; hint: string }

export function SkillImportForm({
  onImported,
  onWriteRefused,
}: {
  onImported: () => void
  onWriteRefused: () => void
}) {
  const [markdown, setMarkdown] = useState('')
  const [license, setLicense] = useState('')
  const [compatibility, setCompatibility] = useState('')
  const [allowedTools, setAllowedTools] = useState('')
  const [metadata, setMetadata] = useState('')
  const [tags, setTags] = useState('')
  const [projectId, setProjectId] = useState('')
  const [importance, setImportance] = useState('7')
  const [state, setState] = useState<SkillImportState>({ status: 'idle' })
  const importing = state.status === 'importing'
  useUnsavedWarning(
    markdown !== '' ||
      license !== '' ||
      compatibility !== '' ||
      allowedTools !== '' ||
      metadata !== '' ||
      tags !== '' ||
      projectId !== '' ||
      importance !== '7',
  )

  async function pickFile(file: File): Promise<void> {
    const lowerName = file.name.toLowerCase()
    const isMarkdown =
      lowerName.endsWith('.md') || lowerName.endsWith('.markdown') || file.type === 'text/markdown'
    if (!isMarkdown) {
      setState({
        status: 'error',
        message: 'Skill markdown file must be a markdown file: choose a .md file to import.',
        hint: 'Nothing was imported. Your entries are still in the form.',
      })
      return
    }
    try {
      // A pick is deliberate: the chosen file's contents replace the field.
      // Text already typed is only ever replaced this way, never silently.
      const text =
        typeof file.text === 'function'
          ? await file.text()
          : await new Promise<string>((resolve, reject) => {
              const reader = new FileReader()
              reader.onload = () => resolve(String(reader.result ?? ''))
              reader.onerror = () => reject(reader.error ?? new Error('Could not read file.'))
              reader.readAsText(file)
            })
      setMarkdown(text)
      setState({ status: 'idle' })
    } catch {
      setState({
        status: 'error',
        message: 'Could not read the picked Skill markdown file.',
        hint: 'Nothing was imported. Your entries are still in the form.',
      })
    }
  }

  async function submit(): Promise<void> {
    if (markdown.trim() === '') {
      setState({
        status: 'error',
        message: 'Skill markdown is required: paste a SKILL.md document to import.',
        hint: 'Nothing was imported. Your entries are still in the form.',
      })
      return
    }
    const metadataIssue = metadataProblem(metadata)
    if (metadataIssue !== null) {
      setState({
        status: 'error',
        message: metadataIssue,
        hint: 'Nothing was imported. Your entries are still in the form.',
      })
      return
    }
    const invalid = invalidIdTokens(projectId)
    if (invalid.length > 0) {
      setState({
        status: 'error',
        message: `Project id ${invalid.map((t) => JSON.stringify(t)).join(', ')} is not a whole number.`,
        hint: 'Nothing was imported. Your entries are still in the form.',
      })
      return
    }
    setState({ status: 'importing' })
    try {
      const input: Parameters<typeof importSkill>[0] = {
        skill_md: mergeImportFrontmatter(markdown, {
          license,
          compatibility,
          allowedTools,
          metadata,
          tags,
        }),
      }
      if (projectId.trim() !== '') input.project_id = Number(projectId.trim())
      const parsedImportance = Number(importance)
      if (Number.isInteger(parsedImportance)) input.importance = parsedImportance
      const result = await importSkill(input)
      setState({
        status: 'imported',
        name: result.name,
        warnings: result.plugin_warnings ?? [],
      })
      onImported()
    } catch (error) {
      if (isWritesDisabledError(error)) onWriteRefused()
      setState({
        status: 'error',
        message: error instanceof Error ? error.message : 'The import failed.',
        hint: writeFailureHint(
          error,
          'Nothing was imported. Your entries are still in the form.',
          'We could not confirm whether this was imported; it may have been imported ' +
            'before the response was lost. Check the list before importing it again.',
        ),
      })
    }
  }

  return (
    <form
      className="rounded border border-line p-3"
      aria-label="Import skill"
      onSubmit={(event) => {
        event.preventDefault()
        if (!importing) void submit()
      }}
    >
      <label className={`${labelClass} mt-2 block`}>
        Skill markdown file
        <input
          className="field mt-1 w-full"
          type="file"
          disabled={importing}
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void pickFile(file)
          }}
        />
      </label>
      <label className={`${labelClass} mt-2 block`}>
        Skill markdown
        <textarea
          className="field mt-1 min-h-32 w-full font-mono"
          value={markdown}
          onChange={(event) => setMarkdown(event.target.value)}
          disabled={importing}
          placeholder="Paste SKILL.md contents"
        />
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        <label className={`min-w-32 flex-1 ${labelClass}`}>
          License
          <input
            className="field mt-1 w-full"
            value={license}
            onChange={(event) => setLicense(event.target.value)}
            disabled={importing}
            placeholder="MIT"
          />
        </label>
        <label className={`min-w-40 flex-1 ${labelClass}`}>
          Compatibility
          <input
            className="field mt-1 w-full"
            value={compatibility}
            onChange={(event) => setCompatibility(event.target.value)}
            disabled={importing}
            placeholder="Requires Python 3.14+"
          />
        </label>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <label className={`min-w-40 flex-1 ${labelClass}`}>
          Allowed tools
          <input
            className="field mt-1 w-full"
            value={allowedTools}
            onChange={(event) => setAllowedTools(event.target.value)}
            disabled={importing}
            placeholder="Read, Bash"
          />
        </label>
        <label className={`min-w-40 flex-1 ${labelClass}`}>
          Tags
          <input
            className="field mt-1 w-full"
            value={tags}
            onChange={(event) => setTags(event.target.value)}
            disabled={importing}
          />
        </label>
      </div>
      <label className={`${labelClass} mt-2 block`}>
        Metadata
        <textarea
          className="field mt-1 min-h-16 w-full font-mono"
          value={metadata}
          onChange={(event) => setMetadata(event.target.value)}
          disabled={importing}
          placeholder='{"author":"me"}'
        />
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        <label className={`min-w-32 flex-1 ${labelClass}`}>
          Project id
          <input
            className="field mt-1 w-full"
            value={projectId}
            onChange={(event) => setProjectId(event.target.value)}
            disabled={importing}
            placeholder="7"
          />
        </label>
        <label className={`min-w-32 flex-1 ${labelClass}`}>
          Importance
          <select
            className="field mt-1 w-full"
            value={importance}
            onChange={(event) => setImportance(event.target.value)}
            disabled={importing}
          >
            {Array.from({ length: 10 }, (_, index) => String(index + 1)).map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="mt-3">
        <button type="submit" className="btn-secondary" disabled={importing}>
          {importing ? 'Importing…' : 'Import skill'}
        </button>
      </div>
      {state.status === 'imported' && (
        <div className="mt-3" role="status">
          <p className="text-[11px] text-teal-ink">Imported {state.name}.</p>
          <PluginWarnings warnings={state.warnings} />
        </div>
      )}
      {state.status === 'error' && <WriteError message={state.message} hint={state.hint} />}
    </form>
  )
}

export function SkillExportButton({ skill }: { skill: SkillRecord }) {
  const [state, setState] = useState<
    { status: 'idle' } | { status: 'exporting' } | { status: 'error'; message: string }
  >({ status: 'idle' })

  async function download(): Promise<void> {
    setState({ status: 'exporting' })
    try {
      const result = await exportSkill(skill.id)
      const url = URL.createObjectURL(new Blob([result.skill_md], { type: 'text/markdown' }))
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = 'SKILL.md'
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
      setState({ status: 'idle' })
    } catch (error) {
      setState({
        status: 'error',
        message: error instanceof Error ? error.message : 'The export failed.',
      })
    }
  }

  return (
    <span>
      <button
        type="button"
        className="btn-secondary"
        disabled={state.status === 'exporting'}
        onClick={() => void download()}
      >
        {state.status === 'exporting' ? 'Exporting…' : 'Export skill'}
      </button>
      {state.status === 'error' && <WriteError message={state.message} />}
    </span>
  )
}
