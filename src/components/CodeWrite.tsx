import { useEffect, useRef, useState } from 'react'
import {
  type CodeArtifactCreateInput,
  type CodeArtifactWriteInput,
  type CodeArtifactWriteResult,
  createCodeArtifact,
  deleteCodeArtifact,
  getCodeArtifact,
  isMemoryConflictError,
  isWritesDisabledError,
  type PluginWarning,
  updateCodeArtifact,
} from '../api/client'
import type { CodeArtifactRecord } from '../api/types'
import { invalidIdTokens, listFieldChanged, splitList } from './MemoryFields'
import {
  ProvenanceFields,
  type ProvenanceValues,
  provenanceConfidenceProblem,
  provenanceValuesFromRecord,
  putProvenance,
} from './ProvenanceFields'
import { PluginWarnings, WriteError, writeFailureHint } from './WriteFeedback'

interface CodeValues extends ProvenanceValues {
  title: string
  description: string
  code: string
  language: string
  tags: string
  projectId: string
}

function valuesFromRecord(record: CodeArtifactRecord): CodeValues {
  return {
    title: record.title,
    description: record.description ?? '',
    code: record.code ?? '',
    language: record.language ?? '',
    tags: (record.tags ?? []).join(', '),
    projectId:
      record.project_id === null || record.project_id === undefined
        ? ''
        : String(record.project_id),
    ...provenanceValuesFromRecord(record),
  }
}

function emptyValues(): CodeValues {
  return {
    title: '',
    description: '',
    code: '',
    language: '',
    tags: '',
    projectId: '',
    ...provenanceValuesFromRecord({}),
  }
}

function projectIdProblem(values: CodeValues): string | null {
  const invalid = invalidIdTokens(values.projectId)
  return invalid.length > 0
    ? `Project id ${invalid.map((t) => JSON.stringify(t)).join(', ')} is not a whole number.`
    : null
}

function buildCreateBody(values: CodeValues): CodeArtifactCreateInput {
  const body: CodeArtifactCreateInput = {
    title: values.title.trim(),
    description: values.description.trim(),
    code: values.code,
    language: values.language.trim(),
    tags: splitList(values.tags),
  }
  const projectId = values.projectId.trim()
  if (projectId !== '') body.project_id = Number(projectId)
  putProvenance(body as unknown as Record<string, unknown>, values, {})
  return body
}

function buildUpdateBody(
  values: CodeValues,
  base: CodeArtifactRecord,
  touched: ReadonlySet<string>,
): CodeArtifactWriteInput {
  const input: CodeArtifactWriteInput = {}
  if (values.title.trim() !== base.title.trim()) input.title = values.title.trim()
  if (values.description.trim() !== (base.description ?? '').trim()) {
    input.description = values.description.trim()
  }
  if (values.code !== (base.code ?? '')) input.code = values.code
  if (values.language.trim() !== (base.language ?? '').trim()) {
    input.language = values.language.trim()
  }
  if (listFieldChanged(values.tags, base.tags ?? [], touched.has('tags'))) {
    input.tags = splitList(values.tags)
  }
  const projectId = values.projectId.trim()
  const baseProjectId =
    base.project_id === null || base.project_id === undefined ? null : Number(base.project_id)
  if (projectId !== '' && Number(projectId) !== baseProjectId) {
    input.project_id = Number(projectId)
  }
  putProvenance(input as unknown as Record<string, unknown>, values, base)
  return input
}

const labelClass = 'block text-[11px] font-medium text-ink-soft'

function CodeFields({
  values,
  onChange,
  disabled,
}: {
  values: CodeValues
  onChange: (patch: Partial<CodeValues>) => void
  disabled: boolean
}) {
  return (
    <div className="space-y-2">
      <label className={labelClass}>
        Title
        <input
          className="field mt-1 w-full"
          value={values.title}
          onChange={(event) => onChange({ title: event.target.value })}
          disabled={disabled}
          required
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
        Code
        <textarea
          className="field mt-1 min-h-32 w-full"
          value={values.code}
          onChange={(event) => onChange({ code: event.target.value })}
          disabled={disabled}
          required
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <label className={`min-w-32 flex-1 ${labelClass}`}>
          Language
          <input
            className="field mt-1 w-full"
            value={values.language}
            onChange={(event) => onChange({ language: event.target.value })}
            disabled={disabled}
            placeholder="python"
            required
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
      <ProvenanceFields values={values} onChange={onChange} disabled={disabled} />
    </div>
  )
}

type CodeSaveState =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'saved'; warnings: PluginWarning[] }
  | { status: 'error'; message: string; hint: string }
  | { status: 'conflict' }

export function CodeEditor({
  artifact,
  onSaved,
  onEdited,
  onWriteRefused,
}: {
  artifact: CodeArtifactRecord
  onSaved: (updated: CodeArtifactRecord) => void
  onEdited?: () => void
  onWriteRefused: () => void
}) {
  const [open, setOpen] = useState(false)
  const [base, setBase] = useState<CodeArtifactRecord>(artifact)
  const [values, setValues] = useState<CodeValues>(() => valuesFromRecord(artifact))
  const [state, setState] = useState<CodeSaveState>({ status: 'idle' })
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set())
  const valuesRef = useRef(values)
  valuesRef.current = values
  const baseRef = useRef(base)
  baseRef.current = base
  const touchedRef = useRef(touched)
  touchedRef.current = touched

  useEffect(() => {
    const body = buildUpdateBody(valuesRef.current, baseRef.current, touchedRef.current)
    if (Object.keys(body).length === 0) {
      setBase(artifact)
      setValues(valuesFromRecord(artifact))
      setTouched(new Set())
    }
  }, [artifact])

  const saving = state.status === 'saving'

  function patch(next: Partial<CodeValues>): void {
    onEdited?.()
    setValues((current) => ({ ...current, ...next }))
    setTouched((current) => new Set([...current, ...Object.keys(next)]))
  }

  async function reloadLatest(): Promise<void> {
    setState({ status: 'saving' })
    try {
      const fresh = await getCodeArtifact(artifact.id)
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
    const commaEntry = (base.tags ?? []).find((tag) => tag.includes(','))
    if (
      commaEntry !== undefined &&
      touched.has('tags') &&
      listFieldChanged(values.tags, base.tags ?? [], true)
    ) {
      setState({
        status: 'error',
        message: `Nothing was saved: Tags contains ${JSON.stringify(commaEntry)}, which includes a comma. Editing that field would split the entry into fragments, so leave it unchanged to save other edits, or remove the entry entirely first.`,
        hint: 'Your edits are still in the form.',
      })
      return
    }
    const confidenceIssue = provenanceConfidenceProblem(values.confidence, base.confidence)
    if (confidenceIssue !== null) {
      setState({
        status: 'error',
        message: confidenceIssue,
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
      // Re-read once before saving: the browser guards with updated_at,
      // kept exactly as the server sent it (never parsed as a Date).
      const fresh = await getCodeArtifact(artifact.id)
      if (fresh.updated_at !== base.updated_at) {
        setState({ status: 'conflict' })
        return
      }
      const updated = await updateCodeArtifact(artifact.id, buildUpdateBody(values, base, touched))
      setBase(updated)
      setValues(valuesFromRecord(updated))
      setTouched(new Set())
      setState({ status: 'saved', warnings: updated.plugin_warnings ?? [] })
      onSaved(updated)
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
            'artifact before saving again.',
        ),
      })
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        Edit code artifact
      </button>
    )
  }

  return (
    <form
      className="rounded border border-line p-3"
      aria-label="Edit code artifact"
      onSubmit={(event) => {
        event.preventDefault()
        if (!saving) void save()
      }}
    >
      <CodeFields values={values} onChange={patch} disabled={saving} />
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
        <div className="mt-3 rounded border border-warn-ink/25 bg-warn-soft p-3" role="alert">
          <p className="text-[12px] text-warn-ink">
            Someone else changed this code artifact since you opened it. Your text is still here,
            reload to see the current version.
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

type CodeDeleteState =
  | { status: 'idle' }
  | { status: 'confirming' }
  | { status: 'deleting' }
  | { status: 'error'; message: string; hint: string }

export function CodeDelete({
  artifact,
  onDeleted,
  onWriteRefused,
}: {
  artifact: CodeArtifactRecord
  onDeleted: () => void
  onWriteRefused: () => void
}) {
  const [state, setState] = useState<CodeDeleteState>({ status: 'idle' })

  async function remove(): Promise<void> {
    setState({ status: 'deleting' })
    try {
      await deleteCodeArtifact(artifact.id)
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
        Delete code artifact
      </button>
    )
  }

  return (
    <div className="rounded border border-danger-soft p-3">
      <p className="text-[12px] text-danger-ink">
        Delete this artifact permanently? This cannot be undone.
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
          Keep artifact
        </button>
      </div>
      {state.status === 'error' && <WriteError message={state.message} hint={state.hint} />}
    </div>
  )
}

type CodeCreateState =
  | { status: 'idle' }
  | { status: 'creating' }
  | { status: 'error'; message: string; hint: string }

export function CodeCreateForm({
  onCreated,
  onWriteRefused,
}: {
  onCreated: (result: CodeArtifactWriteResult) => void
  onWriteRefused: () => void
}) {
  const [values, setValues] = useState<CodeValues>(() => emptyValues())
  const [state, setState] = useState<CodeCreateState>({ status: 'idle' })
  const creating = state.status === 'creating'

  function patch(next: Partial<CodeValues>): void {
    setValues((current) => ({ ...current, ...next }))
  }

  async function create(): Promise<void> {
    const confidenceIssue = provenanceConfidenceProblem(values.confidence, null)
    if (confidenceIssue !== null) {
      setState({
        status: 'error',
        message: confidenceIssue,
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
      const result = await createCodeArtifact(buildCreateBody(values))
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
      aria-label="New code artifact"
      onSubmit={(event) => {
        event.preventDefault()
        if (!creating) void create()
      }}
    >
      <CodeFields values={values} onChange={patch} disabled={creating} />
      <div className="mt-3 flex items-center gap-2">
        <button type="submit" className="btn-secondary" disabled={creating}>
          {creating ? 'Creating…' : 'Create code artifact'}
        </button>
      </div>
      {state.status === 'error' && <WriteError message={state.message} hint={state.hint} />}
    </form>
  )
}
