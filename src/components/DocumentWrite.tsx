import { useEffect, useRef, useState } from 'react'
import {
  createDocument,
  type DocumentCreateInput,
  type DocumentWriteInput,
  type DocumentWriteResult,
  deleteDocument,
  getDocument,
  isMemoryConflictError,
  isWritesDisabledError,
  type PluginWarning,
  updateDocument,
} from '../api/client'
import type { DocumentRecord } from '../api/types'
import { useWriteMode } from '../hooks/useWriteMode'
import { invalidIdTokens, listFieldChanged, splitList } from './MemoryFields'
import {
  ProvenanceFields,
  type ProvenanceValues,
  provenanceConfidenceProblem,
  provenanceValuesFromRecord,
  putProvenance,
} from './ProvenanceFields'
import { PluginWarnings, WriteError, writeFailureHint } from './WriteFeedback'

interface DocumentValues extends ProvenanceValues {
  title: string
  description: string
  content: string
  documentType: string
  filename: string
  tags: string
  projectId: string
}

function valuesFromRecord(record: DocumentRecord): DocumentValues {
  return {
    title: record.title,
    description: record.description ?? '',
    content: record.content ?? '',
    documentType: record.document_type ?? '',
    filename: record.filename ?? '',
    tags: (record.tags ?? []).join(', '),
    projectId:
      record.project_id === null || record.project_id === undefined
        ? ''
        : String(record.project_id),
    ...provenanceValuesFromRecord(record),
  }
}

function emptyValues(): DocumentValues {
  return {
    title: '',
    description: '',
    content: '',
    documentType: '',
    filename: '',
    tags: '',
    projectId: '',
    ...provenanceValuesFromRecord({}),
  }
}

function projectIdProblem(values: DocumentValues): string | null {
  const invalid = invalidIdTokens(values.projectId)
  return invalid.length > 0
    ? `Project id ${invalid.map((t) => JSON.stringify(t)).join(', ')} is not a whole number.`
    : null
}

function buildCreateBody(values: DocumentValues): DocumentCreateInput {
  const body: DocumentCreateInput = {
    title: values.title.trim(),
    description: values.description.trim(),
    content: values.content,
    tags: splitList(values.tags),
  }
  if (values.documentType.trim() !== '') body.document_type = values.documentType.trim()
  if (values.filename.trim() !== '') body.filename = values.filename.trim()
  const projectId = values.projectId.trim()
  if (projectId !== '') body.project_id = Number(projectId)
  putProvenance(body as unknown as Record<string, unknown>, values, {})
  return body
}

function buildUpdateBody(
  values: DocumentValues,
  base: DocumentRecord,
  touched: ReadonlySet<string>,
): DocumentWriteInput {
  const input: DocumentWriteInput = {}
  if (values.title.trim() !== base.title.trim()) input.title = values.title.trim()
  if (values.description.trim() !== (base.description ?? '').trim()) {
    input.description = values.description.trim()
  }
  if (values.content !== (base.content ?? '')) input.content = values.content
  if (values.documentType.trim() !== (base.document_type ?? '').trim()) {
    input.document_type = values.documentType.trim()
  }
  if (values.filename.trim() !== (base.filename ?? '').trim()) {
    input.filename = values.filename.trim()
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

function DocumentFields({
  values,
  onChange,
  disabled,
}: {
  values: DocumentValues
  onChange: (patch: Partial<DocumentValues>) => void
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
          Document type
          <input
            className="field mt-1 w-full"
            value={values.documentType}
            onChange={(event) => onChange({ documentType: event.target.value })}
            disabled={disabled}
            placeholder="markdown"
          />
        </label>
        <label className={`min-w-40 flex-1 ${labelClass}`}>
          Filename
          <input
            className="field mt-1 w-full"
            value={values.filename}
            onChange={(event) => onChange({ filename: event.target.value })}
            disabled={disabled}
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

type DocSaveState =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'saved'; warnings: PluginWarning[] }
  | { status: 'error'; message: string; hint: string }
  | { status: 'conflict' }

export function DocumentEditor({
  document,
  onSaved,
  onEdited,
  onWriteRefused,
}: {
  document: DocumentRecord
  onSaved: (updated: DocumentRecord) => void
  onEdited?: () => void
  onWriteRefused: () => void
}) {
  const [open, setOpen] = useState(false)
  const [base, setBase] = useState<DocumentRecord>(document)
  const [values, setValues] = useState<DocumentValues>(() => valuesFromRecord(document))
  const [state, setState] = useState<DocSaveState>({ status: 'idle' })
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
      setBase(document)
      setValues(valuesFromRecord(document))
      setTouched(new Set())
    }
  }, [document])

  const saving = state.status === 'saving'

  function patch(next: Partial<DocumentValues>): void {
    onEdited?.()
    setValues((current) => ({ ...current, ...next }))
    setTouched((current) => new Set([...current, ...Object.keys(next)]))
  }

  async function reloadLatest(): Promise<void> {
    setState({ status: 'saving' })
    try {
      const fresh = await getDocument(document.id)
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
      const fresh = await getDocument(document.id)
      if (fresh.updated_at !== base.updated_at) {
        setState({ status: 'conflict' })
        return
      }
      const updated = await updateDocument(document.id, buildUpdateBody(values, base, touched))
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
            'document before saving again.',
        ),
      })
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        Edit document
      </button>
    )
  }

  return (
    <form
      className="rounded border border-line p-3"
      aria-label="Edit document"
      onSubmit={(event) => {
        event.preventDefault()
        if (!saving) void save()
      }}
    >
      <DocumentFields values={values} onChange={patch} disabled={saving} />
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
            Someone else changed this document since you opened it. Your text is still here, reload
            to see the current version.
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

type DocDeleteState =
  | { status: 'idle' }
  | { status: 'confirming' }
  | { status: 'deleting' }
  | { status: 'error'; message: string; hint: string }

export function DocumentDelete({
  document,
  onDeleted,
  onWriteRefused,
}: {
  document: DocumentRecord
  onDeleted: () => void
  onWriteRefused: () => void
}) {
  const [state, setState] = useState<DocDeleteState>({ status: 'idle' })

  async function remove(): Promise<void> {
    setState({ status: 'deleting' })
    try {
      await deleteDocument(document.id)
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
        Delete document
      </button>
    )
  }

  return (
    <div className="rounded border border-danger-soft p-3">
      <p className="text-[12px] text-danger-ink">
        Delete this document permanently? This cannot be undone.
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
          Keep document
        </button>
      </div>
      {state.status === 'error' && <WriteError message={state.message} hint={state.hint} />}
    </div>
  )
}

type DocCreateState =
  | { status: 'idle' }
  | { status: 'creating' }
  | { status: 'error'; message: string; hint: string }

export function DocumentCreateForm({
  onCreated,
  onWriteRefused,
}: {
  onCreated: (result: DocumentWriteResult) => void
  onWriteRefused: () => void
}) {
  const [values, setValues] = useState<DocumentValues>(() => emptyValues())
  const [state, setState] = useState<DocCreateState>({ status: 'idle' })
  const creating = state.status === 'creating'

  function patch(next: Partial<DocumentValues>): void {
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
      const result = await createDocument(buildCreateBody(values))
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
      aria-label="New document"
      onSubmit={(event) => {
        event.preventDefault()
        if (!creating) void create()
      }}
    >
      <DocumentFields values={values} onChange={patch} disabled={creating} />
      <div className="mt-3 flex items-center gap-2">
        <button type="submit" className="btn-secondary" disabled={creating}>
          {creating ? 'Creating…' : 'Create document'}
        </button>
      </div>
      {state.status === 'error' && <WriteError message={state.message} hint={state.hint} />}
    </form>
  )
}

export function useDocumentWriteGate(writesAdvertised: boolean): boolean {
  return useWriteMode(writesAdvertised)
}
