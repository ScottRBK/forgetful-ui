import { useEffect, useRef, useState } from 'react'
import {
  addTaskDependency,
  claimTask,
  createTask,
  deleteTask,
  getTask,
  isMemoryConflictError,
  isWritesDisabledError,
  type PluginWarning,
  removeTaskDependency,
  TaskConflictError,
  type TaskCreateInput,
  type TaskWriteInput,
  type TaskWriteResult,
  transitionTask,
  updateTask,
} from '../api/client'
import type { TaskDetailRecord } from '../api/types'
import { useIdTitles } from '../hooks/useIdTitles'
import { invalidIdTokens, splitList } from './MemoryFields'
import {
  ProvenanceFields,
  type ProvenanceValues,
  provenanceConfidenceProblem,
  provenanceValuesFromRecord,
  putProvenance,
} from './ProvenanceFields'
import { PluginWarnings, WriteError, writeFailureHint } from './WriteFeedback'

const TASK_PRIORITIES = ['P0', 'P1', 'P2', 'P3'] as const
const TASK_STATES = ['todo', 'doing', 'waiting', 'done', 'cancelled'] as const

interface TaskValues extends ProvenanceValues {
  title: string
  description: string
  priority: string
  assignedAgent: string
  criteria: string
  dependencyIds: string
}

function valuesFromRecord(record: TaskDetailRecord): TaskValues {
  return {
    title: record.title,
    description: record.description ?? '',
    priority: record.priority ?? 'P2',
    assignedAgent: record.assigned_agent ?? '',
    criteria: '',
    dependencyIds: (record.dependency_ids ?? []).join(', '),
    ...provenanceValuesFromRecord(record),
  }
}

function emptyValues(): TaskValues {
  return {
    title: '',
    description: '',
    priority: 'P2',
    assignedAgent: '',
    criteria: '',
    dependencyIds: '',
    ...provenanceValuesFromRecord({}),
  }
}

function dependencyProblem(values: TaskValues): string | null {
  const invalid = invalidIdTokens(values.dependencyIds)
  return invalid.length > 0
    ? `Dependency ids ${invalid.map((t) => JSON.stringify(t)).join(', ')} are not whole numbers.`
    : null
}

const labelClass = 'block text-[11px] font-medium text-ink-soft'

function TaskFields({
  values,
  onChange,
  disabled,
  creating,
}: {
  values: TaskValues
  onChange: (patch: Partial<TaskValues>) => void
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
        Priority
        <select
          className="field form-field mt-1 w-20"
          value={values.priority}
          onChange={(event) => onChange({ priority: event.target.value })}
          disabled={disabled}
        >
          {TASK_PRIORITIES.map((priority) => (
            <option key={priority} value={priority}>
              {priority}
            </option>
          ))}
        </select>
      </label>
      {creating && (
        <>
          <label className={labelClass}>
            Assigned agent
            <input
              className="field form-field mt-1"
              value={values.assignedAgent}
              onChange={(event) => onChange({ assignedAgent: event.target.value })}
              disabled={disabled}
            />
          </label>
          <label className={labelClass}>
            Criteria (one per line)
            <textarea
              className="field form-field mt-1 min-h-16"
              value={values.criteria}
              onChange={(event) => onChange({ criteria: event.target.value })}
              disabled={disabled}
            />
          </label>
          <label className={labelClass}>
            Dependency ids
            <input
              className="field form-field mt-1 max-w-xs"
              value={values.dependencyIds}
              onChange={(event) => onChange({ dependencyIds: event.target.value })}
              disabled={disabled}
              placeholder="12, 34"
            />
          </label>
        </>
      )}
      <ProvenanceFields values={values} onChange={onChange} disabled={disabled} />
    </div>
  )
}

function buildCreateBody(values: TaskValues, planId: number): TaskCreateInput {
  const body: TaskCreateInput = {
    title: values.title.trim(),
    plan_id: planId,
  }
  if (values.description.trim() !== '') body.description = values.description.trim()
  body.priority = values.priority
  if (values.assignedAgent.trim() !== '') body.assigned_agent = values.assignedAgent.trim()
  const criteria = values.criteria
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .map((description) => ({ description }))
  if (criteria.length > 0) body.criteria = criteria
  const dependencyIds = splitList(values.dependencyIds)
    .map((part) => Number(part))
    .filter((id) => Number.isInteger(id) && id > 0)
  if (dependencyIds.length > 0) body.dependency_ids = dependencyIds
  putProvenance(body as unknown as Record<string, unknown>, values, {})
  return body
}

function buildUpdateBody(values: TaskValues, base: TaskDetailRecord): TaskWriteInput {
  const input: TaskWriteInput = {}
  if (values.title.trim() !== base.title.trim()) input.title = values.title.trim()
  if (values.description.trim() !== (base.description ?? '').trim()) {
    input.description = values.description.trim()
  }
  if (values.priority !== (base.priority ?? 'P2')) input.priority = values.priority
  putProvenance(input as unknown as Record<string, unknown>, values, base)
  return input
}

type TaskSaveState =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'saved'; warnings: PluginWarning[] }
  | { status: 'error'; message: string; hint: string }
  | { status: 'conflict' }

export function TaskEditor({
  task,
  onSaved,
  onEdited,
  onWriteRefused,
}: {
  task: TaskDetailRecord
  onSaved: (updated: TaskDetailRecord) => void
  onEdited?: () => void
  onWriteRefused: () => void
}) {
  const [open, setOpen] = useState(false)
  const [base, setBase] = useState<TaskDetailRecord>(task)
  const [values, setValues] = useState<TaskValues>(() => valuesFromRecord(task))
  const [state, setState] = useState<TaskSaveState>({ status: 'idle' })
  const valuesRef = useRef(values)
  valuesRef.current = values
  const baseRef = useRef(base)
  baseRef.current = base

  useEffect(() => {
    const body = buildUpdateBody(valuesRef.current, baseRef.current)
    if (Object.keys(body).length === 0) {
      setBase(task)
      setValues(valuesFromRecord(task))
    }
  }, [task])

  const saving = state.status === 'saving'

  function patch(next: Partial<TaskValues>): void {
    onEdited?.()
    setValues((current) => ({ ...current, ...next }))
  }

  async function reloadLatest(): Promise<void> {
    setState({ status: 'saving' })
    try {
      const fresh = await getTask(task.id)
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
      // Re-read once before saving and guard in the browser with
      // updated_at, compared as the exact string the server sent (never
      // parsed as a Date). No version is sent on a plain content update:
      // the version counter guards state transitions only. If the record
      // moved since the baseline was read, surface the conflict and send
      // no update; the draft stays in the form.
      const fresh = await getTask(task.id)
      if (fresh.updated_at !== base.updated_at) {
        setState({ status: 'conflict' })
        return
      }
      const updated = await updateTask(task.id, buildUpdateBody(values, base))
      setBase(updated)
      setValues(valuesFromRecord(updated))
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
            'task before saving again.',
        ),
      })
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        Edit task
      </button>
    )
  }

  return (
    <form
      className="rounded-md border border-line bg-panel p-3"
      aria-label="Edit task"
      onSubmit={(event) => {
        event.preventDefault()
        if (!saving) void save()
      }}
    >
      <TaskFields values={values} onChange={patch} disabled={saving} creating={false} />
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
        <div className="mt-3 rounded-md border border-warn-ink/25 bg-warn-soft p-3" role="alert">
          <p className="text-[12px] text-warn-ink">
            Someone else changed this task since you opened it. Your text is still here, reload to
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

type ClaimState =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'saved'; warnings: PluginWarning[] }
  | { status: 'conflict' }
  | { status: 'error'; message: string; hint: string }

export function TaskClaim({
  task,
  onChanged,
  onSaved,
  onWriteRefused,
}: {
  task: TaskDetailRecord
  onChanged: () => void
  onSaved?: (updated: TaskDetailRecord) => void
  onWriteRefused: () => void
}) {
  const [agentId, setAgentId] = useState(task.assigned_agent ?? '')
  const [state, setState] = useState<ClaimState>({ status: 'idle' })
  const saving = state.status === 'saving'

  useEffect(() => {
    setAgentId(task.assigned_agent ?? '')
  }, [task.assigned_agent])

  async function claim(): Promise<void> {
    if (typeof task.version !== 'number') {
      setState({
        status: 'error',
        message: 'This task carries no version token, so it cannot be claimed safely.',
        hint: 'Reload the task and try again.',
      })
      return
    }
    if (agentId.trim() === '') {
      setState({
        status: 'error',
        message: 'Agent id is required: enter the agent claiming this task.',
        hint: 'Nothing was claimed. Your entry is still in the form.',
      })
      return
    }
    setState({ status: 'saving' })
    try {
      const updated = await claimTask(task.id, agentId.trim(), task.version)
      setState({ status: 'saved', warnings: updated.plugin_warnings ?? [] })
      onSaved?.(updated)
      onChanged()
    } catch (error) {
      if (error instanceof TaskConflictError) {
        setState({ status: 'conflict' })
        return
      }
      if (isWritesDisabledError(error)) onWriteRefused()
      setState({
        status: 'error',
        message: error instanceof Error ? error.message : 'The claim failed.',
        hint: writeFailureHint(
          error,
          'The task was not claimed.',
          'We could not confirm whether this was saved; it may have been saved before ' +
            'the response was lost. Reload before trying again.',
        ),
      })
    }
  }

  return (
    <div className="rounded-md border border-line bg-panel p-3">
      <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Claim task</p>
      <div className="mt-3 space-y-3">
        <label className="block text-[11px] font-medium text-ink-soft">
          Agent id
          <input
            className="field form-field mt-1"
            value={agentId}
            onChange={(event) => setAgentId(event.target.value)}
            disabled={saving}
            placeholder="agent-7"
          />
        </label>
        <div>
          <button
            type="button"
            className="btn-secondary"
            disabled={saving}
            onClick={() => void claim()}
          >
            {saving ? 'Claiming…' : 'Claim task'}
          </button>
        </div>
      </div>
      {state.status === 'conflict' && (
        <div className="mt-3 rounded-md border border-warn-ink/25 bg-warn-soft p-3" role="alert">
          <p className="text-[12px] text-warn-ink">
            Someone else changed this task since you opened it. Your text is still here, reload to
            see the current version.
          </p>
          <button type="button" className="btn-compact mt-2" onClick={onChanged}>
            Discard my edits and reload latest
          </button>
        </div>
      )}
      {state.status === 'error' && <WriteError message={state.message} hint={state.hint} />}
      {state.status === 'saved' && <PluginWarnings warnings={state.warnings} />}
    </div>
  )
}

type TransitionState =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'saved'; warnings: PluginWarning[] }
  | { status: 'conflict' }
  | { status: 'error'; message: string; hint: string }

export function TaskTransition({
  task,
  onChanged,
  onSaved,
  onWriteRefused,
}: {
  task: TaskDetailRecord
  onChanged: () => void
  onSaved?: (updated: TaskDetailRecord) => void
  onWriteRefused: () => void
}) {
  const [selected, setSelected] = useState(task.state ?? 'todo')
  const [state, setState] = useState<TransitionState>({ status: 'idle' })
  const saving = state.status === 'saving'

  useEffect(() => {
    setSelected(task.state ?? 'todo')
  }, [task.state])

  async function saveState(): Promise<void> {
    if (typeof task.version !== 'number') {
      setState({
        status: 'error',
        message: 'This task carries no version token, so its state cannot be changed safely.',
        hint: 'Reload the task and try again.',
      })
      return
    }
    setState({ status: 'saving' })
    try {
      const updated = await transitionTask(task.id, selected, task.version)
      setState({ status: 'saved', warnings: updated.plugin_warnings ?? [] })
      onSaved?.(updated)
      onChanged()
    } catch (error) {
      if (error instanceof TaskConflictError) {
        setState({ status: 'conflict' })
        return
      }
      if (isWritesDisabledError(error)) onWriteRefused()
      setState({
        status: 'error',
        message: error instanceof Error ? error.message : 'The transition failed.',
        hint: writeFailureHint(
          error,
          'The task state was not changed.',
          'We could not confirm whether this was saved; it may have been saved before ' +
            'the response was lost. Reload before trying again.',
        ),
      })
    }
  }

  return (
    <div className="rounded-md border border-line bg-panel p-3">
      <label className="block text-[11px] font-medium text-ink-soft" htmlFor="task-state-select">
        Task state
      </label>
      <select
        id="task-state-select"
        className="field form-field mt-1 w-32"
        value={selected}
        onChange={(event) => setSelected(event.target.value)}
        disabled={saving}
      >
        {TASK_STATES.map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </select>
      <div className="mt-3">
        <button
          type="button"
          className="btn-secondary"
          disabled={saving}
          onClick={() => void saveState()}
        >
          {saving ? 'Saving…' : 'Save state'}
        </button>
      </div>
      {state.status === 'conflict' && (
        <div className="mt-3 rounded-md border border-warn-ink/25 bg-warn-soft p-3" role="alert">
          <p className="text-[12px] text-warn-ink">
            Someone else changed this task since you opened it. Your selection is still here, reload
            to see the current version.
          </p>
          <button type="button" className="btn-compact mt-2" onClick={onChanged}>
            Discard my selection and reload latest
          </button>
        </div>
      )}
      {state.status === 'error' && <WriteError message={state.message} hint={state.hint} />}
      {state.status === 'saved' && <PluginWarnings warnings={state.warnings} />}
    </div>
  )
}

type DependenciesState =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'error'; message: string; hint: string }

export function TaskDependencies({
  task,
  onChanged,
  onWriteRefused,
}: {
  task: TaskDetailRecord
  onChanged: () => void
  onWriteRefused: () => void
}) {
  const dependencyIds = task.dependency_ids ?? []
  const dependencyTitles = useIdTitles('task', dependencyIds)
  const [input, setInput] = useState('')
  const [state, setState] = useState<DependenciesState>({ status: 'idle' })
  const [warnings, setWarnings] = useState<PluginWarning[]>([])
  const saving = state.status === 'saving'
  const parsedId = /^\d+$/.test(input.trim()) ? Number(input.trim()) : null
  const previewTitles = useIdTitles('task', parsedId !== null && parsedId > 0 ? [parsedId] : [])

  async function add(): Promise<void> {
    const invalid = invalidIdTokens(input)
    if (parsedId === null || parsedId <= 0 || invalid.length > 0) {
      setState({
        status: 'error',
        message: 'Dependency task id must be a whole number.',
        hint: 'Nothing was added. Your entry is still in the form.',
      })
      return
    }
    if (parsedId === task.id) {
      setState({
        status: 'error',
        message: 'A task cannot depend on itself.',
        hint: 'Nothing was added. Your entry is still in the form.',
      })
      return
    }
    setState({ status: 'saving' })
    try {
      const result = await addTaskDependency(task.id, parsedId)
      setWarnings(result.plugin_warnings ?? [])
      setInput('')
      setState({ status: 'idle' })
      // Refetch so the next version-checked operation uses the token the
      // server now carries, not the one this change may have superseded.
      onChanged()
    } catch (error) {
      if (isWritesDisabledError(error)) onWriteRefused()
      setState({
        status: 'error',
        message: error instanceof Error ? error.message : 'The dependency was not added.',
        hint: writeFailureHint(
          error,
          'Nothing was added. Your entry is still in the form.',
          'We could not confirm whether the dependency was added; it may have been added ' +
            'before the response was lost. Check the dependencies before trying again.',
        ),
      })
    }
  }

  async function remove(dependsOnTaskId: number): Promise<void> {
    setState({ status: 'saving' })
    try {
      const result = await removeTaskDependency(task.id, dependsOnTaskId)
      setWarnings(result.plugin_warnings ?? [])
      setState({ status: 'idle' })
      onChanged()
    } catch (error) {
      if (isWritesDisabledError(error)) onWriteRefused()
      setState({
        status: 'error',
        message: error instanceof Error ? error.message : 'The dependency was not removed.',
        hint: writeFailureHint(
          error,
          'The dependency is still there.',
          'We could not confirm whether the dependency was removed; it may have been ' +
            'removed before the response was lost. Check the dependencies before trying again.',
        ),
      })
    }
  }

  return (
    <div className="rounded-md border border-line bg-panel p-3">
      <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
        Manage dependencies
      </p>
      {dependencyIds.length === 0 ? (
        <p className="mt-2 text-[11px] text-muted">No dependencies yet.</p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {dependencyIds.map((id) => {
            const title = dependencyTitles.get(id)
            return (
              <li key={id} className="flex items-center gap-2 text-[11px]">
                <span className="chip inline-block min-w-0 flex-1 break-words bg-canvas text-muted">
                  {title !== undefined ? (
                    <>
                      {title}{' '}
                      <span aria-hidden="true" className="opacity-70">
                        #{id}
                      </span>
                    </>
                  ) : (
                    id
                  )}
                </span>
                <button
                  type="button"
                  className="btn-compact"
                  disabled={saving}
                  aria-label={`Remove dependency ${title ?? `#${id}`}`}
                  onClick={() => void remove(id)}
                >
                  Remove
                </button>
              </li>
            )
          })}
        </ul>
      )}
      <div className="mt-3 space-y-3">
        <label className="block text-[11px] font-medium text-ink-soft">
          Dependency task id
          <input
            className="field form-field mt-1 w-24"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            disabled={saving}
            placeholder="42"
          />
        </label>
        <div>
          <button
            type="button"
            className="btn-secondary"
            disabled={saving}
            onClick={() => void add()}
          >
            {saving ? 'Adding…' : 'Add dependency'}
          </button>
        </div>
      </div>
      {parsedId !== null && parsedId > 0 && (
        <p className="mt-1 text-[11px] text-muted" role="status">
          {previewTitles.get(parsedId) ?? `Task #${parsedId}`}
          {previewTitles.has(parsedId) ? ` #${parsedId}` : ''}
        </p>
      )}
      {state.status === 'error' && <WriteError message={state.message} hint={state.hint} />}
      <PluginWarnings warnings={warnings} />
    </div>
  )
}

type TaskDeleteState =
  | { status: 'idle' }
  | { status: 'confirming' }
  | { status: 'deleting' }
  | { status: 'error'; message: string; hint: string }

export function TaskDelete({
  task,
  onDeleted,
  onWriteRefused,
}: {
  task: TaskDetailRecord
  onDeleted: () => void
  onWriteRefused: () => void
}) {
  const [state, setState] = useState<TaskDeleteState>({ status: 'idle' })

  async function remove(): Promise<void> {
    setState({ status: 'deleting' })
    try {
      await deleteTask(task.id)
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
            'before the response was lost. Check the board before trying again.',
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
        Delete task
      </button>
    )
  }

  return (
    <div className="rounded-md border border-danger-soft bg-danger-soft/60 p-3">
      <p className="text-[12px] text-danger-ink">
        Delete this task permanently? This cannot be undone.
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
          Keep task
        </button>
      </div>
      {state.status === 'error' && <WriteError message={state.message} hint={state.hint} />}
    </div>
  )
}

type TaskCreateState =
  | { status: 'idle' }
  | { status: 'creating' }
  | { status: 'error'; message: string; hint: string }

export function TaskCreateForm({
  planId,
  onCreated,
  onWriteRefused,
}: {
  planId: number
  onCreated: (result: TaskWriteResult) => void
  onWriteRefused: () => void
}) {
  const [values, setValues] = useState<TaskValues>(() => emptyValues())
  const [state, setState] = useState<TaskCreateState>({ status: 'idle' })
  const creating = state.status === 'creating'

  function patch(next: Partial<TaskValues>): void {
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
    const dependencyIssue = dependencyProblem(values)
    if (dependencyIssue !== null) {
      setState({
        status: 'error',
        message: dependencyIssue,
        hint: 'Nothing was created. Your entries are still in the form.',
      })
      return
    }
    setState({ status: 'creating' })
    try {
      const result = await createTask(buildCreateBody(values, planId))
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
            'check the board before creating it again.',
        ),
      })
    }
  }

  return (
    <form
      className="rounded-md border border-line bg-panel p-3"
      aria-label="New task"
      onSubmit={(event) => {
        event.preventDefault()
        if (!creating) void create()
      }}
    >
      <TaskFields values={values} onChange={patch} disabled={creating} creating />
      <div className="mt-3 flex items-center gap-2">
        <button type="submit" className="btn-secondary" disabled={creating}>
          {creating ? 'Creating…' : 'Create task'}
        </button>
      </div>
      {state.status === 'error' && <WriteError message={state.message} hint={state.hint} />}
    </form>
  )
}
