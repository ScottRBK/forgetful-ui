import { useState } from 'react'
import type { TaskDetailRecord, TaskSummaryRecord } from '../../api/types'
import { DetailField } from '../../components/DetailField'
import { EmptyPanel, ErrorPanel } from '../../components/Feedback'
import {
  TaskClaim,
  TaskDelete,
  TaskDependencies,
  TaskEditor,
  TaskTransition,
} from '../../components/TaskWrite'
import type { ApiDataState } from '../../hooks/useApiData'
import { useIdTitles } from '../../hooks/useIdTitles'
import { useWriteMode } from '../../hooks/useWriteMode'
import { formatDate } from '../../lib/format'
import { downstreamDependentIds } from '../../lib/planDependencyGraph'
import type { PlansRoute } from '../../router'
import { navigate, plansHref } from '../../router'

/** Cross-plan warning variant: 'b' (default) drops plan ids from the copy; 'a' keeps the numbers and states the limit plainly. Switch by changing this one line. */
export const CROSS_PLAN_WARNING_VARIANT: 'a' | 'b' = 'b'

export function TaskDependencyChips({
  taskIds,
  planId,
  route,
  tasksById,
  onSelectTask,
}: {
  taskIds: number[]
  planId: number
  route: PlansRoute
  tasksById: Map<number, TaskSummaryRecord>
  onSelectTask?: (taskId: number) => void
}) {
  return (
    <ul className="flex flex-wrap gap-1.5">
      {taskIds.map((depId) => {
        const summary = tasksById.get(depId)
        const chipLabel = summary ? `${summary.title} (${summary.state ?? 'unknown'})` : `#${depId}`
        if (!summary) {
          return (
            <li key={depId}>
              <span className="chip bg-canvas text-ink-soft">{chipLabel}</span>
            </li>
          )
        }
        return (
          <li key={depId}>
            {onSelectTask ? (
              <button
                type="button"
                onClick={() => onSelectTask(depId)}
                className="chip bg-canvas text-ink-soft hover:border-line-strong"
              >
                {chipLabel}
              </button>
            ) : (
              <a
                href={plansHref({
                  planId,
                  taskId: depId,
                  page: route.page,
                  projectId: route.projectId,
                  status: route.status,
                  view: route.view,
                })}
                className="chip bg-canvas text-ink-soft hover:border-line-strong"
              >
                {chipLabel}
              </a>
            )}
          </li>
        )
      })}
    </ul>
  )
}

export function TaskDetailContent({
  state,
  planId,
  route,
  taskSummaries,
  retry,
  writesAdvertised = false,
  onSelectTask,
}: {
  state: ApiDataState<TaskDetailRecord>
  planId: number
  route: PlansRoute
  taskSummaries: TaskSummaryRecord[]
  retry: () => void
  writesAdvertised?: boolean
  onSelectTask?: (taskId: number) => void
}) {
  const writeMode = useWriteMode(writesAdvertised)
  const [savedNotice, setSavedNotice] = useState<{ taskId: number; version?: number } | null>(null)
  const crossPlanTaskId =
    state.status === 'ready' && state.data.plan_id !== planId ? state.data.id : null
  const crossPlanTitles = useIdTitles('task', crossPlanTaskId === null ? [] : [crossPlanTaskId])
  if (state.status === 'loading' || state.status === 'idle') {
    return <p className="p-4 text-[12px] text-muted">Loading task…</p>
  }
  if (state.status === 'error') {
    if (state.httpStatus === 404) {
      return (
        <EmptyPanel title="Task not found">
          <p>No task with id {route.taskId} exists. It was requested in the plans browser.</p>
        </EmptyPanel>
      )
    }
    return <ErrorPanel title="Could not load task" message={state.message} onRetry={retry} />
  }
  const task = state.data
  if (task.plan_id !== planId) {
    const resolvedTitle = crossPlanTitles.get(task.id)
    const titleText = resolvedTitle !== undefined && resolvedTitle !== '' ? resolvedTitle : null
    return (
      <EmptyPanel title="Task not in this plan">
        {CROSS_PLAN_WARNING_VARIANT === 'a' ? (
          <p>
            Task #{task.id}
            {titleText !== null ? <> &ldquo;{titleText}&rdquo;</> : null} belongs to plan #
            {task.plan_id}, not the selected plan #{planId}. Plans have no title lookup, so they are
            named by number.
          </p>
        ) : (
          <p>
            {titleText !== null ? (
              <>
                &ldquo;{titleText}&rdquo; (#{task.id}) belongs to another plan, not the one you
                selected.{' '}
              </>
            ) : (
              <>Task #{task.id} belongs to another plan, not the one you selected. </>
            )}
            {onSelectTask ? (
              <button
                type="button"
                onClick={() => onSelectTask(task.id)}
                className="font-medium text-teal hover:underline"
              >
                Open this task in its plan
              </button>
            ) : (
              <a
                href={plansHref({ planId: task.plan_id, taskId: task.id })}
                className="font-medium text-teal hover:underline"
              >
                Open this task in its plan
              </a>
            )}
          </p>
        )}
        <p className="mt-1">The task was not displayed under this plan.</p>
      </EmptyPanel>
    )
  }
  const criteria = task.criteria ?? []
  const metCriteria = criteria.filter((criterion) => criterion.met).length
  const tasksById = new Map(taskSummaries.map((summary) => [summary.id, summary]))
  const dependencyIds = task.dependency_ids ?? []
  const blocksIds = downstreamDependentIds(taskSummaries, task.id)
  return (
    <div className="p-4">
      <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-muted">
        Task #{task.id}
      </p>
      <h3 className="mt-1 text-[15px] font-semibold text-ink">{task.title}</h3>
      <div className="mt-3 flex flex-wrap gap-1.5">
        <span className="chip bg-teal-soft text-teal-ink">{task.state ?? 'unknown state'}</span>
        <span className="chip bg-canvas text-ink-soft">Priority {task.priority ?? '—'}</span>
      </div>
      {task.description && (
        <p className="prose-copy mt-3 rounded border border-line bg-canvas/60 p-3">
          {task.description}
        </p>
      )}
      <dl className="mt-4">
        <DetailField label="Assigned agent">{task.assigned_agent ?? '—'}</DetailField>
        <DetailField label="Criteria">
          {metCriteria}/{criteria.length} met
        </DetailField>
        <DetailField label="Dependencies">
          {dependencyIds.length === 0 ? (
            'None'
          ) : (
            <TaskDependencyChips
              taskIds={dependencyIds}
              planId={planId}
              route={route}
              tasksById={tasksById}
              onSelectTask={onSelectTask}
            />
          )}
        </DetailField>
        {blocksIds.length > 0 && (
          <DetailField label="Blocks">
            <TaskDependencyChips
              taskIds={blocksIds}
              planId={planId}
              route={route}
              tasksById={tasksById}
              onSelectTask={onSelectTask}
            />
          </DetailField>
        )}
        <DetailField label="Version">{task.version ?? '—'}</DetailField>
        <DetailField label="Updated">{formatDate(task.updated_at)}</DetailField>
      </dl>
      {writeMode && (
        <div className="mt-4 space-y-3">
          {savedNotice !== null && savedNotice.taskId === task.id && (
            <p className="text-[11px] text-teal-ink" role="status">
              Saved.
            </p>
          )}
          <TaskEditor
            task={task}
            onSaved={(updated) => {
              setSavedNotice({ taskId: updated.id, version: updated.version })
              retry()
            }}
            onEdited={() => setSavedNotice(null)}
            onWriteRefused={() => undefined}
          />
          <TaskClaim
            key={`claim-${task.version ?? 'none'}`}
            task={task}
            onChanged={retry}
            onSaved={(updated) => setSavedNotice({ taskId: updated.id, version: updated.version })}
            onWriteRefused={() => undefined}
          />
          <TaskTransition
            key={task.version ?? 'none'}
            task={task}
            onChanged={retry}
            onSaved={(updated) => setSavedNotice({ taskId: updated.id, version: updated.version })}
            onWriteRefused={() => undefined}
          />
          <TaskDependencies task={task} onChanged={retry} onWriteRefused={() => undefined} />
          <TaskDelete
            task={task}
            onDeleted={() => navigate(plansHref({ planId }))}
            onWriteRefused={() => undefined}
          />
        </div>
      )}
      {criteria.length > 0 && (
        <div className="mt-4">
          <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-muted">
            Acceptance criteria
          </p>
          <ul className="mt-1.5 space-y-1.5">
            {criteria.map((criterion) => (
              <li key={criterion.id} className="flex items-start gap-2 text-[11px]">
                <span className={criterion.met ? 'text-teal' : 'text-muted'} aria-hidden="true">
                  {criterion.met ? '✓' : '○'}
                </span>
                <span className="text-ink-soft">
                  {criterion.description}
                  <span className="sr-only">{criterion.met ? ' met' : ' not met'}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
