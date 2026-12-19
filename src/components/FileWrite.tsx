import { useEffect, useRef, useState } from 'react'
import {
  createFile,
  deleteFile,
  getFile,
  isMemoryConflictError,
  isWritesDisabledError,
  type PluginWarning,
  updateFile,
} from '../api/client'
import type { FileRecord } from '../api/types'
import { invalidIdTokens, listFieldChanged, splitList } from './MemoryFields'
import {
  ProvenanceFields,
  type ProvenanceValues,
  provenanceConfidenceProblem,
  provenanceValuesFromRecord,
  putProvenance,
} from './ProvenanceFields'
import { PluginWarnings, WriteError, writeFailureHint } from './WriteFeedback'

interface FileValues extends ProvenanceValues {
  filename: string
  description: string
  mimeType: string
  tags: string
  projectId: string
  data: string
}

function valuesFromRecord(record: FileRecord): FileValues {
  return {
    filename: record.filename,
    description: record.description ?? '',
    mimeType: record.mime_type ?? '',
    tags: (record.tags ?? []).join(', '),
    projectId:
      record.project_id === null || record.project_id === undefined
        ? ''
        : String(record.project_id),
    data: '',
    ...provenanceValuesFromRecord(record),
  }
}

function emptyValues(): FileValues {
  return {
    filename: '',
    description: '',
    mimeType: '',
    tags: '',
    projectId: '',
    data: '',
    ...provenanceValuesFromRecord({}),
  }
}

async function fileToBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

function projectIdProblem(values: FileValues): string | null {
  const invalid = invalidIdTokens(values.projectId)
  return invalid.length > 0
    ? `Project id ${invalid.map((t) => JSON.stringify(t)).join(', ')} is not a whole number.`
    : null
}

const labelClass = 'block text-[11px] font-medium text-ink-soft'

function FileFields({
  values,
  onChange,
  disabled,
  dataRequired,
  onFilePicked,
}: {
  values: FileValues
  onChange: (patch: Partial<FileValues>) => void
  disabled: boolean
  dataRequired: boolean
  onFilePicked?: (file: File) => void
}) {
  return (
    <div className="space-y-2">
      <label className={labelClass}>
        Filename
        <input
          className="field mt-1 w-full"
          value={values.filename}
          onChange={(event) => onChange({ filename: event.target.value })}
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
      <div className="flex flex-wrap gap-2">
        <label className={`min-w-32 flex-1 ${labelClass}`}>
          MIME type
          <input
            className="field mt-1 w-full"
            value={values.mimeType}
            onChange={(event) => onChange({ mimeType: event.target.value })}
            disabled={disabled}
            placeholder="text/plain"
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
      <label className={labelClass}>
        {dataRequired ? 'File content' : 'Replace content (optional)'}
        <input
          className="field mt-1 w-full"
          type="file"
          disabled={disabled}
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (!file) return
            if (onFilePicked) {
              onFilePicked(file)
              return
            }
            void fileToBase64(file).then((data) => onChange({ data }))
          }}
        />
      </label>
      <ProvenanceFields values={values} onChange={onChange} disabled={disabled} />
    </div>
  )
}

type FileSaveState =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'saved'; warnings: PluginWarning[] }
  | { status: 'error'; message: string; hint: string }
  | { status: 'conflict' }

export function FileEditor({
  file,
  onSaved,
  onEdited,
  onWriteRefused,
}: {
  file: FileRecord
  onSaved: (updated: FileRecord) => void
  onEdited?: () => void
  onWriteRefused: () => void
}) {
  const [open, setOpen] = useState(false)
  const [base, setBase] = useState<FileRecord>(file)
  const [values, setValues] = useState<FileValues>(() => valuesFromRecord(file))
  const [state, setState] = useState<FileSaveState>({ status: 'idle' })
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
      setBase(file)
      setValues(valuesFromRecord(file))
      setTouched(new Set())
    }
  }, [file])

  const saving = state.status === 'saving'

  function patch(next: Partial<FileValues>): void {
    onEdited?.()
    setValues((current) => ({ ...current, ...next }))
    setTouched((current) => new Set([...current, ...Object.keys(next)]))
  }

  async function reloadLatest(): Promise<void> {
    setState({ status: 'saving' })
    try {
      const fresh = await getFile(file.id)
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
      const fresh = await getFile(file.id)
      if (fresh.updated_at !== base.updated_at) {
        setState({ status: 'conflict' })
        return
      }
      const updated = await updateFile(
        file.id,
        buildUpdateBody(values, base, touched) as unknown as Parameters<typeof updateFile>[1],
      )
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
            'file before saving again.',
        ),
      })
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        Edit file
      </button>
    )
  }

  return (
    <form
      className="rounded border border-line p-3"
      aria-label="Edit file"
      onSubmit={(event) => {
        event.preventDefault()
        if (!saving) void save()
      }}
    >
      <FileFields values={values} onChange={patch} disabled={saving} dataRequired={false} />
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
            Someone else changed this file since you opened it. Your text is still here, reload to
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

function buildUpdateBody(
  values: FileValues,
  base: FileRecord,
  touched: ReadonlySet<string>,
): Record<string, unknown> {
  const input: Record<string, unknown> = {}
  if (values.filename.trim() !== base.filename.trim()) input.filename = values.filename.trim()
  if (values.description.trim() !== (base.description ?? '').trim()) {
    input.description = values.description.trim()
  }
  if (values.mimeType.trim() !== (base.mime_type ?? '').trim()) {
    input.mime_type = values.mimeType.trim()
  }
  if (values.data !== '') input.data = values.data
  if (listFieldChanged(values.tags, base.tags ?? [], touched.has('tags'))) {
    input.tags = splitList(values.tags)
  }
  const projectId = values.projectId.trim()
  const baseProjectId =
    base.project_id === null || base.project_id === undefined ? null : Number(base.project_id)
  if (projectId !== '' && Number(projectId) !== baseProjectId) {
    input.project_id = Number(projectId)
  }
  putProvenance(input, values, base)
  return input
}

type FileDeleteState =
  | { status: 'idle' }
  | { status: 'confirming' }
  | { status: 'deleting' }
  | { status: 'error'; message: string; hint: string }

export function FileDelete({
  file,
  onDeleted,
  onWriteRefused,
}: {
  file: FileRecord
  onDeleted: () => void
  onWriteRefused: () => void
}) {
  const [state, setState] = useState<FileDeleteState>({ status: 'idle' })

  async function remove(): Promise<void> {
    setState({ status: 'deleting' })
    try {
      await deleteFile(file.id)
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
        Delete file
      </button>
    )
  }

  return (
    <div className="rounded border border-danger-soft p-3">
      <p className="text-[12px] text-danger-ink">
        Delete this file permanently? This cannot be undone.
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
          Keep file
        </button>
      </div>
      {state.status === 'error' && <WriteError message={state.message} hint={state.hint} />}
    </div>
  )
}

type FileCreateState =
  | { status: 'idle' }
  | { status: 'creating' }
  | { status: 'error'; message: string; hint: string }

export function FileCreateForm({
  onCreated,
  onWriteRefused,
}: {
  onCreated: (result: { id: number }) => void
  onWriteRefused: () => void
}) {
  const [values, setValues] = useState<FileValues>(() => emptyValues())
  const [state, setState] = useState<FileCreateState>({ status: 'idle' })
  const mimeTypeExplicitRef = useRef(false)
  const creating = state.status === 'creating'

  function patch(next: Partial<FileValues>): void {
    // A MIME type the user typed themselves is never overwritten by a pick.
    if (next.mimeType !== undefined) mimeTypeExplicitRef.current = true
    setValues((current) => ({ ...current, ...next }))
  }

  function patchFilePicked(file: File): void {
    void fileToBase64(file).then((data) => {
      setValues((current) => {
        const merged = { ...current, data }
        if (merged.filename.trim() === '') merged.filename = file.name
        // The browser-reported type is the only derived mime type. An
        // empty report leaves the field exactly as it is: no guessing.
        if (!mimeTypeExplicitRef.current && file.type !== '') {
          merged.mimeType = file.type
        }
        return merged
      })
    })
  }

  async function create(): Promise<void> {
    if (values.data === '') {
      setState({
        status: 'error',
        message: 'File content is required: choose a file to upload first.',
        hint: 'Nothing was created. Your entries are still in the form.',
      })
      return
    }
    if (values.mimeType.trim() === '') {
      setState({
        status: 'error',
        message:
          'MIME type is required: enter a mime type for this file, or pick a file your browser can identify.',
        hint: 'Nothing was created. Your entries are still in the form.',
      })
      return
    }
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
      const body: Record<string, unknown> = {
        filename: values.filename.trim(),
        description: values.description.trim(),
        data: values.data,
        mime_type: values.mimeType.trim(),
        tags: splitList(values.tags),
      }
      const projectId = values.projectId.trim()
      if (projectId !== '') body.project_id = Number(projectId)
      putProvenance(body, values, {})
      const result = await createFile(body as unknown as Parameters<typeof createFile>[0])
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
      aria-label="New file"
      onSubmit={(event) => {
        event.preventDefault()
        if (!creating) void create()
      }}
    >
      <FileFields
        values={values}
        onChange={patch}
        disabled={creating}
        dataRequired
        onFilePicked={patchFilePicked}
      />
      <div className="mt-3 flex items-center gap-2">
        <button type="submit" className="btn-secondary" disabled={creating}>
          {creating ? 'Creating…' : 'Create file'}
        </button>
      </div>
      {state.status === 'error' && <WriteError message={state.message} hint={state.hint} />}
    </form>
  )
}
