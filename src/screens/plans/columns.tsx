import { useEffect, useId, useRef, useState } from 'react'
import { getPlan, getProject, getTask, listPlans, listTasks } from '../../api/client'
import type { PlanRecord, TaskDetailRecord, TaskSummaryRecord } from '../../api/types'
import { DetailField } from '../../components/DetailField'
import { EmptyPanel, ErrorPanel } from '../../components/Feedback'
import { OutOfRangePanel } from '../../components/OutOfRangePanel'
import { PaginationBar } from '../../components/PaginationBar'
import PlanDependencyGraph from '../../components/PlanDependencyGraph'
import { PlanCreateForm, PlanDelete, PlanEditor } from '../../components/PlanWrite'
import { ProjectSelectView } from '../../components/ProjectSelect'
import {
  TaskClaim,
  TaskCreateForm,
  TaskDelete,
  TaskDependencies,
  TaskEditor,
  TaskTransition,
} from '../../components/TaskWrite'
import { type ApiDataState, useApiData } from '../../hooks/useApiData'
import { type CapabilityState, featureState } from '../../hooks/useCapabilities'
import { useIdTitles } from '../../hooks/useIdTitles'
import { useProjectOptions } from '../../hooks/useProjectOptions'
import { useResizablePane } from '../../hooks/useResizablePane'
import { useWriteMode } from '../../hooks/useWriteMode'
import { formatDate } from '../../lib/format'
import { downstreamDependentIds } from '../../lib/planDependencyGraph'
import {
  collectResourcePages,
  RESOURCE_PAGE_SIZE,
  resourceOffset,
  resourceTotalPages,
} from '../../lib/resourcePages'
import type { PlansRoute } from '../../router'
import { memoriesHref, navigate, plansHref, projectsHref } from '../../router'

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
}: {
  task: TaskSummaryRecord
  planId: number
  route: PlansRoute
}) {
  const selected = route.taskId === task.id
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
      className={`
        block rounded border border-line bg-panel px-2.5 py-2
        hover:border-line-strong hover:bg-canvas/60
        focus-visible:outline-2 focus-visible:outline-offset-2
        focus-visible:outline-teal ${selected ? 'border-teal bg-teal-soft/50' : ''}
      `}
    >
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
    </a>
  )
}

export function TaskColumn({
  state,
  label,
  tasks,
  planId,
  route,
}: {
  state: string
  label: string
  tasks: TaskSummaryRecord[]
  planId: number
  route: PlansRoute
}) {
  const headingId = useId()
  return (
    <section
      data-board-column={state}
      aria-labelledby={headingId}
      className="plan-board-column rounded border border-line bg-canvas/40"
    >
      <div className="flex items-center justify-between gap-2 border-b border-line px-2.5 py-2">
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
        <ul className="space-y-2 p-2">
          {tasks.map((task) => (
            <li key={task.id}>
              <TaskCard task={task} planId={planId} route={route} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
