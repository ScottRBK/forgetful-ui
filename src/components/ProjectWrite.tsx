import { useEffect, useRef, useState } from 'react'
import {
  createProject,
  deleteProject,
  getProject,
  isMemoryConflictError,
  isWritesDisabledError,
  type PluginWarning,
  updateProject,
} from '../api/client'
import type { ProjectRecord } from '../api/types'
import { PluginWarnings, WriteError, writeFailureHint } from './WriteFeedback'

// The status values the projects list filter already offers; the record
// carries status as a plain string, so the form offers the same set.
const PROJECT_STATUSES = ['active', 'archived', 'completed'] as const

// The server requires project_type on create and validates it against
// exactly this enum (a missing or bad value is a 400 naming the set).
const PROJECT_TYPES = [
  'personal',
  'work',
  'learning',
  'development',
  'infrastructure',
  'template',
  'product',
  'marketing',
  'finance',
  'documentation',
  'development-environment',
  'third-party-library',
  'open-source',
] as const

interface ProjectValues {
  name: string
  description: string
  notes: string
  projectType: string
  status: string
  repoName: string
}

function valuesFromRecord(record: ProjectRecord): ProjectValues {
  return {
    name: record.name,
    description: record.description ?? '',
    notes: record.notes ?? '',
    projectType: record.project_type ?? '',
    status: record.status ?? '',
    repoName: record.repo_name ?? '',
  }
}

function emptyValues(): ProjectValues {
  return {
    name: '',
    description: '',
    notes: '',
    projectType: '',
    status: '',
    repoName: '',
  }
}

function buildCreateBody(values: ProjectValues): Parameters<typeof createProject>[0] {
  const body: Parameters<typeof createProject>[0] = { name: values.name.trim() }
  if (values.description.trim() !== '') body.description = values.description.trim()
  if (values.notes.trim() !== '') body.notes = values.notes.trim()
  if (values.projectType.trim() !== '') body.project_type = values.projectType.trim()
  if (values.status !== '') body.status = values.status
  if (values.repoName.trim() !== '') body.repo_name = values.repoName.trim()
  return body
}

function changedBody(values: ProjectValues, base: ProjectRecord): Record<string, unknown> {
  const input: Record<string, unknown> = {}
  if (values.name.trim() !== base.name.trim()) input.name = values.name.trim()
  if (values.description.trim() !== (base.description ?? '').trim()) {
    input.description = values.description.trim()
  }
  if (values.notes.trim() !== (base.notes ?? '').trim()) input.notes = values.notes.trim()
  if (values.projectType.trim() !== (base.project_type ?? '').trim()) {
    input.project_type = values.projectType.trim()
  }
  if (values.status !== (base.status ?? '')) input.status = values.status
  if (values.repoName.trim() !== (base.repo_name ?? '').trim()) {
    input.repo_name = values.repoName.trim()
  }
  return input
}

/**
 * Warn before the browser unloads or the hash route changes while a form
 * holds unsaved edits. A cancelled hash navigation restores the previous
 * hash instead of leaving the screen half-routed.
 */
export function useUnsavedWarning(dirty: boolean): void {
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty
  const lastHashRef = useRef(window.location.hash)
  const allowingRef = useRef(false)
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent): void => {
      if (!dirtyRef.current) return
      event.preventDefault()
      event.returnValue = ''
    }
    const onHashChange = (): void => {
      const current = window.location.hash
      if (allowingRef.current) {
        allowingRef.current = false
        lastHashRef.current = current
        return
      }
      if (!dirtyRef.current) {
        lastHashRef.current = current
        return
      }
      if (window.confirm('You have unsaved changes. Leave without saving?')) {
        lastHashRef.current = current
        return
      }
      allowingRef.current = true
      window.history.replaceState(null, '', lastHashRef.current || '#/graph?browser=projects')
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    window.addEventListener('hashchange', onHashChange)
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload)
      window.removeEventListener('hashchange', onHashChange)
    }
  }, [])
}

const labelClass = 'block text-[11px] font-medium text-ink-soft'

function ProjectFields({
  values,
  onChange,
  disabled,
}: {
  values: ProjectValues
  onChange: (patch: Partial<ProjectValues>) => void
  disabled: boolean
}) {
  return (
    <div className="space-y-3">
      <label className={labelClass}>
        Name
        <input
          className="field form-field mt-1"
          value={values.name}
          onChange={(event) => onChange({ name: event.target.value })}
          disabled={disabled}
          required
        />
      </label>
      <label className={labelClass}>
        Description
        <textarea
          className="field form-field mt-1 min-h-16"
          value={values.description}
          onChange={(event) => onChange({ description: event.target.value })}
          disabled={disabled}
        />
      </label>
      <label className={labelClass}>
        Notes
        <textarea
          className="field form-field mt-1 min-h-16"
          value={values.notes}
          onChange={(event) => onChange({ notes: event.target.value })}
          disabled={disabled}
        />
      </label>
      <div className="space-y-3">
        <label className={labelClass}>
          Project type
          <select
            className="field form-field mt-1 max-w-56"
            value={values.projectType}
            onChange={(event) => onChange({ projectType: event.target.value })}
            disabled={disabled}
          >
            <option value="">—</option>
            {values.projectType !== '' &&
              !(PROJECT_TYPES as readonly string[]).includes(values.projectType) && (
                <option value={values.projectType}>{values.projectType}</option>
              )}
            {PROJECT_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          Status
          <select
            className="field form-field mt-1 max-w-32"
            value={values.status}
            onChange={(event) => onChange({ status: event.target.value })}
            disabled={disabled}
          >
            <option value="">—</option>
            {PROJECT_STATUSES.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className={labelClass}>
        Repository name
        <input
          className="field form-field mt-1"
          value={values.repoName}
          onChange={(event) => onChange({ repoName: event.target.value })}
          disabled={disabled}
          placeholder="owner/repo"
        />
      </label>
    </div>
  )
}

type ProjectSaveState =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'saved'; warnings: PluginWarning[] }
  | { status: 'error'; message: string; hint: string }
  | { status: 'conflict' }

export function ProjectEditor({
  project,
  onSaved,
  onWriteRefused,
}: {
  project: ProjectRecord
  onSaved: () => void
  onWriteRefused: () => void
}) {
  const [open, setOpen] = useState(false)
  const [base, setBase] = useState<ProjectRecord>(project)
  const [values, setValues] = useState<ProjectValues>(() => valuesFromRecord(project))
  const [state, setState] = useState<ProjectSaveState>({ status: 'idle' })
  const valuesRef = useRef(values)
  valuesRef.current = values
  const baseRef = useRef(base)
  baseRef.current = base

  useEffect(() => {
    if (Object.keys(changedBody(valuesRef.current, baseRef.current)).length === 0) {
      setBase(project)
      setValues(valuesFromRecord(project))
    }
  }, [project])

  const saving = state.status === 'saving'
  const dirty = Object.keys(changedBody(values, base)).length > 0
  useUnsavedWarning(dirty)

  function patch(next: Partial<ProjectValues>): void {
    setValues((current) => ({ ...current, ...next }))
  }

  async function reloadLatest(): Promise<void> {
    setState({ status: 'saving' })
    try {
      const fresh = await getProject(project.id)
      setBase(fresh)
      setValues(valuesFromRecord(fresh))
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
    setState({ status: 'saving' })
    try {
      // Re-read once before saving and guard in the browser with
      // updated_at, compared as the exact string the server sent (never
      // parsed as a Date). If the record moved since the baseline was
      // read, surface the conflict and send no update.
      const fresh = await getProject(project.id)
      if (fresh.updated_at !== base.updated_at) {
        setState({ status: 'conflict' })
        return
      }
      const updated = await updateProject(
        project.id,
        changedBody(values, base) as Parameters<typeof updateProject>[1],
      )
      setBase(updated)
      setValues(valuesFromRecord(updated))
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
            'project before saving again.',
        ),
      })
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        Edit project
      </button>
    )
  }

  return (
    <form
      className="rounded-md border border-line bg-panel p-3"
      aria-label="Edit project"
      onSubmit={(event) => {
        event.preventDefault()
        if (!saving) void save()
      }}
    >
      <ProjectFields values={values} onChange={patch} disabled={saving} />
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
        <div className="mt-3 rounded-md border border-warn-ink/25 bg-warn-soft p-3" role="alert">
          <p className="text-[12px] text-warn-ink">
            Someone else changed this project since you opened it. Your text is still here, reload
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

type ProjectDeleteState =
  | { status: 'idle' }
  | { status: 'confirming' }
  | { status: 'deleting' }
  | { status: 'error'; message: string; hint: string }

export function ProjectDelete({
  project,
  onDeleted,
  onWriteRefused,
}: {
  project: ProjectRecord
  onDeleted: () => void
  onWriteRefused: () => void
}) {
  const [state, setState] = useState<ProjectDeleteState>({ status: 'idle' })

  async function remove(): Promise<void> {
    setState({ status: 'deleting' })
    try {
      await deleteProject(project.id)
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
        Delete project
      </button>
    )
  }

  return (
    <div className="rounded-md border border-danger-soft bg-danger-soft/60 p-3">
      <p className="text-[12px] text-danger-ink">
        Delete project “{project.name}” permanently? This cannot be undone.
      </p>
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
          Keep project
        </button>
      </div>
      {state.status === 'error' && <WriteError message={state.message} hint={state.hint} />}
    </div>
  )
}

type ProjectCreateState =
  | { status: 'idle' }
  | { status: 'creating' }
  | { status: 'error'; message: string; hint: string }

export function ProjectCreateForm({
  onCreated,
  onWriteRefused,
}: {
  onCreated: (result: { id: number }) => void
  onWriteRefused: () => void
}) {
  const [values, setValues] = useState<ProjectValues>(() => emptyValues())
  const [state, setState] = useState<ProjectCreateState>({ status: 'idle' })
  const creating = state.status === 'creating'
  const dirty =
    values.name !== '' ||
    values.description !== '' ||
    values.notes !== '' ||
    values.projectType !== '' ||
    values.status !== '' ||
    values.repoName !== ''
  useUnsavedWarning(dirty)

  function patch(next: Partial<ProjectValues>): void {
    setValues((current) => ({ ...current, ...next }))
  }

  async function create(): Promise<void> {
    if (values.projectType.trim() === '') {
      setState({
        status: 'error',
        message: 'Project type is required: choose a project type for this project.',
        hint: 'Nothing was created. Your entries are still in the form.',
      })
      return
    }
    setState({ status: 'creating' })
    try {
      const result = await createProject(buildCreateBody(values))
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
      className="rounded-md border border-line bg-panel p-3"
      aria-label="New project"
      onSubmit={(event) => {
        event.preventDefault()
        if (!creating) void create()
      }}
    >
      <ProjectFields values={values} onChange={patch} disabled={creating} />
      <div className="mt-3 flex items-center gap-2">
        <button type="submit" className="btn-secondary" disabled={creating}>
          {creating ? 'Creating…' : 'Create project'}
        </button>
      </div>
      {state.status === 'error' && <WriteError message={state.message} hint={state.hint} />}
    </form>
  )
}
