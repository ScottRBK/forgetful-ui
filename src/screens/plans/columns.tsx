import { useId } from 'react'
import type { TaskSummaryRecord } from '../../api/types'
import type { PlansRoute } from '../../router'
import { plansHref } from '../../router'

/** Cross-plan warning variant: 'b' (default) drops plan ids from the copy; 'a' keeps the numbers and states the limit plainly. Switch by changing this one line. */

export const TASK_STATES = [
  { value: 'todo', label: 'To do' },
  { value: 'doing', label: 'Doing' },
  { value: 'waiting', label: 'Waiting' },
  { value: 'done', label: 'Done' },
  { value: 'cancelled', label: 'Cancelled' },
] as const

export function PlanningUnknownNotice({ onRetry }: { onRetry: () => void }) {
  return (
    <div
      className={`
        flex flex-wrap items-center gap-2 rounded border border-warn-ink/20
        bg-warn-soft px-3 py-2 text-[11px] text-warn-ink
      `}
    >
      <span>Planning availability is unknown. Attempting a read-only request.</span>
      <button type="button" onClick={onRetry} className="btn-compact">
        Retry status
      </button>
    </div>
  )
}

export function TaskCard({
  task,
  planId,
  route,
  onSelectTask,
}: {
  task: TaskSummaryRecord
  planId: number
  route: PlansRoute
  onSelectTask?: (taskId: number) => void
}) {
  const selected = route.taskId === task.id
  const className = `
        block w-full rounded border border-line bg-panel px-2.5 py-2 text-left
        hover:border-line-strong hover:bg-canvas/60
        focus-visible:outline-2 focus-visible:outline-offset-2
        focus-visible:outline-teal ${selected ? 'border-teal bg-teal-soft/50' : ''}
      `
  const body = (
    <>
      <span className="task-card-title block text-[12px] font-medium text-ink">{task.title}</span>
      <span className="mt-1 block text-[10px] text-muted">Priority {task.priority ?? '—'}</span>
      <span className="block text-[10px] text-muted">
        Agent {task.assigned_agent ?? 'Unassigned'}
      </span>
      <span className="block text-[10px] text-muted">
        {task.criteria_met ?? 0}/{task.criteria_total ?? 0} criteria
      </span>
      {task.blocked && (
        <span className="chip mt-1.5 inline-block bg-copper-soft text-copper">Blocked</span>
      )}
    </>
  )
  if (onSelectTask) {
    return (
      <button
        type="button"
        onClick={() => onSelectTask(task.id)}
        data-task-id={task.id}
        aria-current={selected ? 'true' : undefined}
        className={className}
      >
        {body}
      </button>
    )
  }
  return (
    <a
      href={plansHref({
        planId,
        taskId: task.id,
        page: route.page,
        projectId: route.projectId,
        status: route.status,
        view: route.view,
      })}
      data-task-id={task.id}
      aria-current={selected ? 'true' : undefined}
      className={className}
    >
      {body}
    </a>
  )
}

export function TaskColumn({
  state,
  label,
  tasks,
  planId,
  route,
  onSelectTask,
}: {
  state: string
  label: string
  tasks: TaskSummaryRecord[]
  planId: number
  route: PlansRoute
  onSelectTask?: (taskId: number) => void
}) {
  const headingId = useId()
  return (
    <section
      data-board-column={state}
      aria-labelledby={headingId}
      className="plan-board-column flex min-h-0 flex-col overflow-hidden rounded border border-line bg-canvas/40"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-2.5 py-2">
        <h3 id={headingId} className="text-[11px] font-semibold text-ink">
          {label}
        </h3>
        <span className="text-[10px] text-muted">
          {tasks.length} {tasks.length === 1 ? 'task' : 'tasks'}
        </span>
      </div>
      {tasks.length === 0 ? (
        <p className="px-2.5 py-3 text-[11px] text-muted">No tasks</p>
      ) : (
        <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2">
          {tasks.map((task) => (
            <li key={task.id}>
              <TaskCard task={task} planId={planId} route={route} onSelectTask={onSelectTask} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
