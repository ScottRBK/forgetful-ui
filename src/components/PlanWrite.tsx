import { useEffect, useRef, useState } from 'react'
import {
  createPlan,
  deletePlan,
  getPlan,
  isMemoryConflictError,
  isWritesDisabledError,
  type PluginWarning,
  updatePlan,
} from '../api/client'
import type { PlanRecord } from '../api/types'
import { invalidIdTokens } from './MemoryFields'
import {
  ProvenanceFields,
  type ProvenanceValues,
  provenanceConfidenceProblem,
  provenanceValuesFromRecord,
  putProvenance,
} from './ProvenanceFields'
import { PluginWarnings, WriteError, writeFailureHint } from './WriteFeedback'

const PLAN_STATUSES = ['draft', 'active', 'completed', 'archived'] as const

interface PlanValues extends ProvenanceValues {
  title: string
  projectId: string
  goal: string
  context: string
  status: string
}

function valuesFromRecord(record: PlanRecord): PlanValues {
  return {
    title: record.title,
    projectId: String(record.project_id),
    goal: record.goal ?? '',
    context: record.context ?? '',
    status: record.status ?? 'draft',
    ...provenanceValuesFromRecord(record),
  }
}

function emptyValues(): PlanValues {
  return {
    title: '',
    projectId: '',
    goal: '',
    context: '',
    status: 'draft',
    ...provenanceValuesFromRecord({}),
  }
}

function projectIdProblem(values: PlanValues): string | null {
  const invalid = invalidIdTokens(values.projectId)
  return invalid.length > 0
    ? `Project id ${invalid.map((t) => JSON.stringify(t)).join(', ')} is not a whole number.`
    : null
}

const labelClass = 'block text-[11px] font-medium text-ink-soft'

function PlanFields({
  values,
  onChange,
  disabled,
  creating,
}: {
  values: PlanValues
  onChange: (patch: Partial<PlanValues>) => void
  disabled: boolean
  creating: boolean
}) {
  return (
    <div className="space-y-3">
      <label className={labelClass}>
        Title
        <input
          className="field form-field mt-1"
          value={values.title}
          onChange={(event) => onChange({ title: event.target.value })}
          disabled={disabled}
          required
        />
      </label>
      {creating && (
        <label className={labelClass}>
          Project id
          <input
            className="field form-field mt-1 w-24"
            value={values.projectId}
            onChange={(event) => onChange({ projectId: event.target.value })}
            disabled={disabled}
            placeholder="7"
            required
          />
        </label>
      )}
      <label className={labelClass}>
        Goal
        <input
          className="field form-field mt-1"
          value={values.goal}
          onChange={(event) => onChange({ goal: event.target.value })}
          disabled={disabled}
        />
      </label>
      <label className={labelClass}>
        Context
        <textarea
          className="field form-field mt-1 min-h-16"
          value={values.context}
          onChange={(event) => onChange({ context: event.target.value })}
          disabled={disabled}
        />
      </label>
      <label className={labelClass}>
        Status
        <select
          className="field form-field mt-1 w-32"
          value={values.status}
          onChange={(event) => onChange({ status: event.target.value })}
          disabled={disabled}
        >
          {PLAN_STATUSES.map((status) => (
            <option key={status} value={status}>
              {status}
            </option>
          ))}
        </select>
      </label>
      <ProvenanceFields values={values} onChange={onChange} disabled={disabled} />
    </div>
  )
}

type PlanSaveState =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'saved'; warnings: PluginWarning[] }
  | { status: 'error'; message: string; hint: string }
  | { status: 'conflict' }

function changedBody(values: PlanValues, base: PlanRecord): Record<string, unknown> {
  const input: Record<string, unknown> = {}
  if (values.title.trim() !== base.title.trim()) input.title = values.title.trim()
  if (values.goal.trim() !== (base.goal ?? '').trim()) input.goal = values.goal.trim()
  if (values.context.trim() !== (base.context ?? '').trim()) {
    input.context = values.context.trim()
  }
  if (values.status !== (base.status ?? 'draft')) input.status = values.status
  putProvenance(input, values, base)
  return input
}

export function PlanEditor({
  plan,
  onSaved,
  onWriteRefused,
}: {
  plan: PlanRecord
  onSaved: () => void
  onWriteRefused: () => void
}) {
  const [open, setOpen] = useState(false)
  const [base, setBase] = useState<PlanRecord>(plan)
  const [values, setValues] = useState<PlanValues>(() => valuesFromRecord(plan))
  const [state, setState] = useState<PlanSaveState>({ status: 'idle' })
  const valuesRef = useRef(values)
  valuesRef.current = values
  const baseRef = useRef(base)
  baseRef.current = base

  useEffect(() => {
    if (Object.keys(changedBody(valuesRef.current, baseRef.current)).length === 0) {
      setBase(plan)
      setValues(valuesFromRecord(plan))
    }
  }, [plan])

  const saving = state.status === 'saving'

  function patch(next: Partial<PlanValues>): void {
    setValues((current) => ({ ...current, ...next }))
  }

  async function reloadLatest(): Promise<void> {
    setState({ status: 'saving' })
    try {
      const fresh = await getPlan(plan.id)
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
    const confidenceIssue = provenanceConfidenceProblem(values.confidence, base.confidence)
    if (confidenceIssue !== null) {
      setState({
        status: 'error',
        message: confidenceIssue,
        hint: 'Nothing was saved. Your edits are still in the form.',
      })
      return
    }
    setState({ status: 'saving' })
    try {
      // Re-read once before saving: the browser guards with updated_at,
      // kept exactly as the server sent it (never parsed as a Date).
      const fresh = await getPlan(plan.id)
      if (fresh.updated_at !== base.updated_at) {
        setState({ status: 'conflict' })
        return
      }
      const updated = await updatePlan(
        plan.id,
        changedBody(values, base) as Parameters<typeof updatePlan>[1],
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
            'plan before saving again.',
        ),
      })
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        Edit plan
      </button>
    )
  }

  return (
    <form
      className="rounded-md border border-line bg-panel p-3"
      aria-label="Edit plan"
      onSubmit={(event) => {
        event.preventDefault()
        if (!saving) void save()
      }}
    >
      <PlanFields values={values} onChange={patch} disabled={saving} creating={false} />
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
            Someone else changed this plan since you opened it. Your text is still here, reload to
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

type PlanDeleteState =
  | { status: 'idle' }
  | { status: 'confirming' }
  | { status: 'deleting' }
  | { status: 'error'; message: string; hint: string }

export function PlanDelete({
  plan,
  onDeleted,
  onWriteRefused,
}: {
  plan: PlanRecord
  onDeleted: () => void
  onWriteRefused: () => void
}) {
  const [state, setState] = useState<PlanDeleteState>({ status: 'idle' })

  async function remove(): Promise<void> {
    setState({ status: 'deleting' })
    try {
      await deletePlan(plan.id)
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
        Delete plan
      </button>
    )
  }

  return (
    <div className="rounded-md border border-danger-soft bg-danger-soft/60 p-3">
      <p className="text-[12px] text-danger-ink">
        Delete this plan permanently? Its tasks are deleted too. This cannot be undone.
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
          Keep plan
        </button>
      </div>
      {state.status === 'error' && <WriteError message={state.message} hint={state.hint} />}
    </div>
  )
}

type PlanCreateState =
  | { status: 'idle' }
  | { status: 'creating' }
  | { status: 'error'; message: string; hint: string }

export function PlanCreateForm({
  onCreated,
  onWriteRefused,
}: {
  onCreated: (result: { id: number }) => void
  onWriteRefused: () => void
}) {
  const [values, setValues] = useState<PlanValues>(() => emptyValues())
  const [state, setState] = useState<PlanCreateState>({ status: 'idle' })
  const creating = state.status === 'creating'

  function patch(next: Partial<PlanValues>): void {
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
      const body: Record<string, unknown> = {
        title: values.title.trim(),
        project_id: Number(values.projectId.trim()),
      }
      if (values.goal.trim() !== '') body.goal = values.goal.trim()
      if (values.context.trim() !== '') body.context = values.context.trim()
      body.status = values.status
      putProvenance(body, values, {})
      const result = await createPlan(body as unknown as Parameters<typeof createPlan>[0])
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
      aria-label="New plan"
      onSubmit={(event) => {
        event.preventDefault()
        if (!creating) void create()
      }}
    >
      <PlanFields values={values} onChange={patch} disabled={creating} creating />
      <div className="mt-3 flex items-center gap-2">
        <button type="submit" className="btn-secondary" disabled={creating}>
          {creating ? 'Creating…' : 'Create plan'}
        </button>
      </div>
      {state.status === 'error' && <WriteError message={state.message} hint={state.hint} />}
    </form>
  )
}
