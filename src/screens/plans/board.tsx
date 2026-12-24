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
import { PlanningUnknownNotice, TaskColumn } from './columns'
import { TaskDetailContent } from './detail'

export const TASK_STATES = [
  { value: 'todo', label: 'To do' },
  { value: 'doing', label: 'Doing' },
  { value: 'waiting', label: 'Waiting' },
  { value: 'done', label: 'Done' },
  { value: 'cancelled', label: 'Cancelled' },
] as const

export function PlanBoard({
  route,
  planId,
  canRead,
  unknownPlanning,
  retryCapabilities,
  writesAdvertised = false,
}: {
  route: PlansRoute
  planId: number
  canRead: boolean
  unknownPlanning: boolean
  retryCapabilities: () => void
  writesAdvertised?: boolean
}) {
  const writeMode = useWriteMode(writesAdvertised)
  const [showCreate, setShowCreate] = useState(false)
  const [planToken, setPlanToken] = useState(0)
  const [dataToken, setDataToken] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const sawRefreshLoading = useRef(false)
  const planRefreshPending = useRef(false)
  const dataRefreshPending = useRef(false)
  const sawDataLoading = useRef(false)
  const boardRef = useRef<HTMLElement | null>(null)
  const detailRef = useRef<HTMLElement | null>(null)
  const [isNarrowViewport, setIsNarrowViewport] = useState(false)
  const previousTaskId = useRef<number | null>(null)
  const previousPlanId = useRef(planId)
  const pendingTaskFocus = useRef<number | null>(null)
  const hasMounted = useRef(false)
  const retainedPlan = useRef<{ planId: number; plan: PlanRecord } | null>(null)
  const retainedTasks = useRef<{
    planId: number
    tasks: TaskSummaryRecord[]
    total: number
  } | null>(null)
  const detailId = useId()
  const pane = useResizablePane({
    minWidth: 300,
    maxWidth: 640,
    defaultWidth: 400,
    minListWidth: 360,
    label: 'Resize task details',
    controlsId: detailId,
  })

  const plan = useApiData(
    `plan-${planId}-${planToken}`,
    (signal) => getPlan(planId, signal),
    canRead,
  )
  const retainedPlanForCurrent =
    retainedPlan.current?.planId === planId ? retainedPlan.current.plan : null
  const currentPlanData =
    plan.state.status === 'ready' && plan.state.data.id === planId ? plan.state.data : null
  const planForView = currentPlanData ?? retainedPlanForCurrent
  const planRefreshing = plan.state.status === 'loading'
  const planError = plan.state.status === 'error' ? plan.state : null
  const tasks = useApiData(
    `tasks-${planId}-${dataToken}`,
    async (signal) => {
      const result = await collectResourcePages<TaskSummaryRecord>(
        async (limit, offset, pageSignal) => {
          const page = await listTasks({ planId, limit, offset }, pageSignal)
          return {
            items: page.tasks,
            total: page.total,
            limit: page.limit,
            offset: page.offset,
          }
        },
        signal,
      )
      return { tasks: result.items, total: result.total }
    },
    canRead && planForView !== null,
  )
  const taskId = route.taskId
  const taskDetail = useApiData(
    `task-${planId}-${taskId ?? 'none'}-${dataToken}`,
    (signal) => getTask(taskId ?? 0, signal),
    canRead && planForView !== null && taskId !== null,
  )
  const retainedTasksForCurrent =
    retainedTasks.current?.planId === planId ? retainedTasks.current : null
  const taskData = tasks.state.status === 'ready' ? tasks.state.data : retainedTasksForCurrent
  const taskSummaries = taskData?.tasks ?? []
  const hasTask = taskId !== null
  const taskBusy = hasTask && taskDetail.state.status === 'loading'
  const detailAvailable = planForView !== null && hasTask
  const busy =
    plan.state.status === 'loading' || tasks.state.status === 'loading' || taskBusy || refreshing
  const effectiveExpanded = pane.expanded && hasTask
  const planProjectId = planForView?.project_id ?? null
  const project = useApiData(
    `plan-project-${planProjectId ?? 'none'}-${dataToken}`,
    (signal) => getProject(planProjectId ?? 0, signal),
    canRead && planProjectId !== null,
  )

  useEffect(() => {
    if (plan.state.status !== 'ready' || plan.state.data.id !== planId) return
    retainedPlan.current = { planId, plan: plan.state.data }
  }, [planId, plan.state])

  useEffect(() => {
    if (tasks.state.status !== 'ready') return
    retainedTasks.current = {
      planId,
      tasks: tasks.state.data.tasks,
      total: tasks.state.data.total,
    }
  }, [planId, tasks.state])

  useEffect(() => {
    if (!planRefreshPending.current || plan.state.status !== 'ready') return
    planRefreshPending.current = false
    dataRefreshPending.current = true
    sawDataLoading.current = false
    setDataToken((value) => value + 1)
  }, [plan.state.status])

  useEffect(() => {
    if (!refreshing) return
    if (plan.state.status === 'loading') {
      sawRefreshLoading.current = true
      return
    }
    if (dataRefreshPending.current) {
      if (tasks.state.status === 'loading' || taskBusy) {
        sawDataLoading.current = true
        return
      }
      if (!sawDataLoading.current) return
      dataRefreshPending.current = false
      sawDataLoading.current = false
      sawRefreshLoading.current = false
      setRefreshing(false)
      return
    }
    if (sawRefreshLoading.current && tasks.state.status !== 'loading' && !taskBusy) {
      sawRefreshLoading.current = false
      setRefreshing(false)
    }
  }, [refreshing, plan.state.status, tasks.state.status, taskBusy])

  useEffect(() => {
    if (!hasTask) pane.setExpanded(false)
  }, [hasTask, pane.setExpanded])

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const media = window.matchMedia('(max-width: 1023px)')
    const syncNarrow = () => setIsNarrowViewport(media.matches)
    syncNarrow()
    media.addEventListener('change', syncNarrow)
    return () => media.removeEventListener('change', syncNarrow)
  }, [])

  useEffect(() => {
    const isNarrow =
      typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 1023px)').matches
    const planChanged = previousPlanId.current !== planId
    previousPlanId.current = planId

    if (!hasMounted.current) {
      hasMounted.current = true
      previousTaskId.current = taskId
      if (isNarrow && taskId !== null) pendingTaskFocus.current = taskId
      return
    }

    if (!isNarrow) {
      previousTaskId.current = taskId
      pendingTaskFocus.current = null
      return
    }

    if (taskId !== null) {
      const taskChanged = previousTaskId.current !== taskId
      previousTaskId.current = taskId
      if (taskChanged || planChanged) pendingTaskFocus.current = taskId
      return
    }

    pendingTaskFocus.current = null
    const previousId = previousTaskId.current
    previousTaskId.current = null
    const card =
      previousId !== null
        ? boardRef.current?.querySelector<HTMLElement>(`[data-task-id="${previousId}"]`)
        : null
    if (card) {
      card.scrollIntoView({ block: 'center', inline: 'center' })
      card.focus({ preventScroll: true })
    } else {
      boardRef.current?.focus({ preventScroll: true })
    }
  }, [taskId, planId])

  useEffect(() => {
    if (taskId === null || pendingTaskFocus.current === null || !detailAvailable) return
    if (
      typeof window.matchMedia === 'function' &&
      !window.matchMedia('(max-width: 1023px)').matches
    ) {
      return
    }
    if (!detailRef.current) return
    pendingTaskFocus.current = null
    detailRef.current.scrollIntoView({ block: 'start' })
    detailRef.current.focus({ preventScroll: true })
  }, [taskId, detailAvailable])

  function refresh(): void {
    if (busy) return
    setRefreshing(true)
    planRefreshPending.current = true
    setPlanToken((value) => value + 1)
  }

  const backToPlans = plansHref({
    page: route.page,
    projectId: route.projectId,
    status: route.status,
  })
  const workspaceTaskId = isNarrowViewport ? null : route.taskId
  const backToWorkspace = plansHref({
    planId,
    page: route.page,
    projectId: route.projectId,
    status: route.status,
    view: route.view,
  })
  const backToWorkspaceLabel = route.view === 'deps' ? 'Back to dependencies' : 'Back to board'
  const depsViewHref = plansHref({
    planId,
    taskId: workspaceTaskId,
    page: route.page,
    projectId: route.projectId,
    status: route.status,
    view: 'deps',
  })
  const boardViewHref = plansHref({
    planId,
    taskId: workspaceTaskId,
    page: route.page,
    projectId: route.projectId,
    status: route.status,
    view: 'board',
  })

  if (planForView === null) {
    if (planError) {
      return (
        <div className="space-y-3 p-4 sm:p-5">
          {unknownPlanning && <PlanningUnknownNotice onRetry={retryCapabilities} />}
          <a href={backToPlans} className="btn-compact">
            Back to plans
          </a>
          {planError.httpStatus === 404 ? (
            <EmptyPanel title="Plan not found">
              <p>This plan is unavailable.</p>
            </EmptyPanel>
          ) : (
            <ErrorPanel
              title="Could not load plan"
              message={planError.message}
              onRetry={plan.retry}
            />
          )}
        </div>
      )
    }
    return (
      <div className="space-y-3 p-4 sm:p-5">
        {unknownPlanning && <PlanningUnknownNotice onRetry={retryCapabilities} />}
        <a href={backToPlans} className="btn-compact">
          Back to plans
        </a>
        <p className="text-[12px] text-muted">Loading plan…</p>
      </div>
    )
  }

  const planRecord = planForView
  const projectName =
    project.state.status === 'ready' ? project.state.data.name : `Project #${planRecord.project_id}`
  const taskCount = taskData?.total ?? planRecord.task_count ?? 0

  return (
    <div className="space-y-3 p-4 sm:p-5">
      {unknownPlanning && <PlanningUnknownNotice onRetry={retryCapabilities} />}
      <div>
        <a href={backToPlans} className="btn-compact">
          Back to plans
        </a>
      </div>

      <header data-plan-header className="plan-board-header panel-raised p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-muted">
              Plan #{planRecord.id}
            </p>
            <h2 className="plan-board-title mt-1 text-[18px] font-semibold text-ink">
              {planRecord.title}
            </h2>
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="chip bg-teal-soft text-teal-ink">
                {planRecord.status ?? 'unknown status'}
              </span>
              <a
                href={projectsHref({ projectId: planRecord.project_id })}
                className="font-medium text-teal hover:underline"
              >
                {projectName}
              </a>
              <span className="chip bg-canvas text-ink-soft">{taskCount} tasks</span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <fieldset className="mt-3 inline-flex overflow-hidden rounded border border-line p-0">
              <legend className="sr-only">Plan view</legend>
              <a
                href={boardViewHref}
                data-plan-view="board"
                aria-current={route.view === 'board' ? 'true' : undefined}
                className={`
              px-3 py-1.5 text-[11px] font-medium
              ${route.view === 'board' ? 'bg-teal-soft text-teal-ink' : 'bg-panel text-ink-soft'}
            `}
              >
                Board
              </a>
              <a
                href={depsViewHref}
                data-plan-view="deps"
                aria-current={route.view === 'deps' ? 'true' : undefined}
                className={`
              border-l border-line px-3 py-1.5 text-[11px] font-medium
              ${route.view === 'deps' ? 'bg-teal-soft text-teal-ink' : 'bg-panel text-ink-soft'}
            `}
              >
                Dependencies
              </a>
            </fieldset>
            {(refreshing || planRefreshing) && (
              <span role="status" className="text-[10px] text-muted">
                {refreshing ? 'Refreshing board…' : 'Refreshing plan…'}
              </span>
            )}
            {writeMode && !showCreate && (
              <button type="button" className="btn-secondary" onClick={() => setShowCreate(true)}>
                New task
              </button>
            )}
            <button
              type="button"
              onClick={refresh}
              aria-disabled={busy ? 'true' : undefined}
              className={`btn-secondary ${busy ? 'opacity-50' : ''}`}
            >
              Refresh board
            </button>
          </div>
        </div>

        {writeMode && showCreate && (
          <TaskCreateForm
            planId={planId}
            onCreated={() => {
              setShowCreate(false)
              refresh()
            }}
            onWriteRefused={() => undefined}
          />
        )}

        {planError && (
          <ErrorPanel
            title="Could not refresh plan"
            message={
              planError.httpStatus === 404
                ? 'This plan is unavailable. Showing the previous plan.'
                : `${planError.message} Showing the previous plan.`
            }
            onRetry={plan.retry}
          />
        )}

        {planRecord.goal && (
          <div className="mt-3">
            <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-muted">Goal</p>
            <p className="prose-copy mt-1">{planRecord.goal}</p>
          </div>
        )}

        {project.state.status === 'error' && (
          <p className="mt-2 text-[11px] text-warn-ink">
            Project name unavailable.{' '}
            <button type="button" onClick={project.retry} className="font-medium underline">
              Retry project name
            </button>
          </p>
        )}

        {writeMode && (
          <div className="mt-3 space-y-3">
            <PlanEditor plan={planRecord} onSaved={refresh} onWriteRefused={() => undefined} />
            <PlanDelete
              plan={planRecord}
              onDeleted={() => navigate(plansHref({}))}
              onWriteRefused={() => undefined}
            />
          </div>
        )}

        <a
          href={memoriesHref({ projectId: planRecord.project_id, page: 1 })}
          className="btn-secondary mt-3"
        >
          View project memories
        </a>

        <details className="mt-3 rounded border border-line bg-canvas/40 px-3 py-2">
          <summary className="cursor-pointer text-[11px] font-medium text-ink-soft">
            Plan context and metadata
          </summary>
          {planRecord.context && (
            <div className="mt-2">
              <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-muted">
                Context
              </p>
              <p className="prose-copy mt-1">{planRecord.context}</p>
            </div>
          )}
          <dl className="mt-2">
            <DetailField label="External reference">{planRecord.external_ref ?? '—'}</DetailField>
            <DetailField label="Created">{formatDate(planRecord.created_at)}</DetailField>
            <DetailField label="Updated">{formatDate(planRecord.updated_at)}</DetailField>
          </dl>
        </details>
      </header>

      <div
        ref={pane.layoutRef}
        data-plan-board-layout
        className={`plan-board-layout${hasTask ? ' has-task' : ''}${
          effectiveExpanded ? ' is-expanded' : ''
        }`}
        style={pane.layoutStyle}
        aria-busy={busy}
      >
        <section
          ref={boardRef}
          tabIndex={-1}
          data-plan-board
          aria-label={route.view === 'deps' ? 'Task dependencies' : 'Task board'}
          className="plan-board-area panel-raised min-w-0 overflow-hidden"
        >
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
              {route.view === 'deps' ? 'Dependency graph' : 'Task board'}
            </p>
            {taskData && <span className="text-[10px] text-muted">{taskData.total} total</span>}
          </div>
          {taskData === null ? (
            tasks.state.status === 'error' ? (
              <ErrorPanel
                title="Could not load tasks"
                message={tasks.state.message}
                onRetry={tasks.retry}
              />
            ) : (
              <p className="p-4 text-[12px] text-muted">Loading plan tasks…</p>
            )
          ) : (
            <>
              {tasks.state.status === 'loading' && (
                <p role="status" className="px-3 py-2 text-[10px] text-muted">
                  Refreshing task summaries…
                </p>
              )}
              {tasks.state.status === 'error' && (
                <ErrorPanel
                  title="Could not refresh tasks"
                  message={`${tasks.state.message} Showing previous task summaries.`}
                  onRetry={tasks.retry}
                />
              )}
              {route.view === 'deps' ? (
                <PlanDependencyGraph
                  tasks={taskSummaries}
                  planId={planId}
                  route={route}
                  selectedTaskId={taskId}
                />
              ) : (
                <div data-board-scroll className="plan-board-scroll">
                  <div className="plan-board-columns">
                    {TASK_STATES.map((taskState) => (
                      <TaskColumn
                        key={taskState.value}
                        state={taskState.value}
                        label={taskState.label}
                        tasks={taskSummaries.filter((task) => task.state === taskState.value)}
                        planId={planId}
                        route={route}
                      />
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </section>

        {hasTask && (
          <>
            <div data-resize-handle {...pane.handleProps} className="detail-resize-handle">
              <span className="detail-resize-grip" aria-hidden="true" />
            </div>
            <aside
              ref={detailRef}
              id={detailId}
              tabIndex={-1}
              data-task-detail
              data-resource-detail
              aria-label="Task detail"
              className={`
                task-detail resource-detail panel-raised min-w-0 overflow-hidden
                focus-visible:outline-2 focus-visible:outline-offset-2
                focus-visible:outline-teal lg:sticky lg:top-4
              `}
            >
              <div
                className={`
                  flex items-center justify-between gap-2 border-b border-line px-4 py-2.5
                `}
              >
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                  Task detail
                </p>
                <div className="flex items-center gap-1.5">
                  <a href={backToWorkspace} className="btn-compact">
                    {backToWorkspaceLabel}
                  </a>
                  <button
                    type="button"
                    onClick={() => pane.setExpanded((value) => !value)}
                    className="btn-compact hidden lg:inline-flex"
                    aria-pressed={effectiveExpanded}
                  >
                    {effectiveExpanded ? 'Restore task details' : 'Expand task details'}
                  </button>
                </div>
              </div>
              <TaskDetailContent
                state={taskDetail.state}
                planId={planId}
                retry={() => {
                  refresh()
                  tasks.retry()
                  taskDetail.retry()
                }}
                writesAdvertised={writesAdvertised}
                route={route}
                taskSummaries={taskSummaries}
              />
            </aside>
          </>
        )}
      </div>
    </div>
  )
}
