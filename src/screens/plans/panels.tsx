import { useEffect, useRef, useState } from 'react'
import { getPlan, getProject, getTask, listTasks } from '../../api/client'
import type { GraphNodeType, PlanRecord, TaskSummaryRecord } from '../../api/types'
import { DetailField } from '../../components/DetailField'
import { EmptyPanel, ErrorPanel } from '../../components/Feedback'
import { ArrowLeftIcon } from '../../components/Icons'
import { PlanDelete, PlanEditor } from '../../components/PlanWrite'
import { useApiData } from '../../hooks/useApiData'
import { type CapabilityState, featureState } from '../../hooks/useCapabilities'
import { useWriteMode } from '../../hooks/useWriteMode'
import { formatDate } from '../../lib/format'
import { collectResourcePages } from '../../lib/resourcePages'
import type { PlansRoute } from '../../router'
import { memoriesHref, plansHref, projectsHref } from '../../router'
import type { RecordCreatedHandler } from '../graph/state'
import { useSheetLayout } from '../graph/state'
import { PlanBoardSection } from './board'
import { PlanningUnknownNotice } from './columns'
import { TaskDetailContent } from './detail'

export function PlanDetailPanel({
  planId,
  route,
  capabilities,
  retryCapabilities,
  writesAdvertised = false,
  onRecordCreated,
  onSelectNodeRequest,
  onClose,
  focusHref,
  onEnterStage,
}: {
  planId: number
  route: PlansRoute
  capabilities: CapabilityState
  retryCapabilities: () => void
  writesAdvertised?: boolean
  onRecordCreated?: RecordCreatedHandler
  onSelectNodeRequest?: (type: GraphNodeType, id: number, label?: string) => void
  onClose: () => void
  focusHref?: string | null
  onEnterStage?: (planId: number) => void
}) {
  const writeMode = useWriteMode(writesAdvertised)
  const sheetLayout = useSheetLayout()
  const planning = featureState(capabilities, 'planning')
  const canRead = planning === 'enabled' || planning === 'unknown'
  const unknownPlanning = planning === 'unknown'
  const plan = useApiData(`plan-${planId}-0`, (signal) => getPlan(planId, signal), canRead)
  const retainedPlan = useRef<{ planId: number; plan: PlanRecord } | null>(null)
  useEffect(() => {
    if (plan.state.status !== 'ready' || plan.state.data.id !== planId) return
    retainedPlan.current = { planId, plan: plan.state.data }
  }, [planId, plan.state])
  const planRecord: PlanRecord | null =
    plan.state.status === 'ready' && plan.state.data.id === planId
      ? plan.state.data
      : retainedPlan.current?.planId === planId
        ? retainedPlan.current.plan
        : null
  const projectId = planRecord?.project_id ?? null
  const summaries = useApiData(
    `tasks-${planId}-0`,
    async (signal) => {
      const result = await collectResourcePages<TaskSummaryRecord>(
        async (limit, offset, pageSignal) => {
          const page = await listTasks({ planId, limit, offset }, pageSignal)
          return { items: page.tasks, total: page.total, limit: page.limit, offset: page.offset }
        },
        signal,
      )
      return { tasks: result.items, total: result.total }
    },
    canRead && planRecord !== null,
  )
  const project = useApiData(
    `plan-project-${projectId ?? 'none'}-0`,
    (signal) => getProject(projectId ?? 0, signal),
    canRead && projectId !== null,
  )

  if (planning === 'loading') {
    return (
      <div className="min-h-0">
        <p className="p-4 text-[12px] text-muted">Checking planning availability…</p>
      </div>
    )
  }
  if (planning === 'disabled') {
    return (
      <div className="min-h-0">
        <div className="p-4">
          <EmptyPanel title="Planning is unavailable">
            <p>This instance reports planning as disabled. Plans and tasks were not requested.</p>
          </EmptyPanel>
        </div>
      </div>
    )
  }
  if (planRecord === null) {
    return (
      <div className="min-h-0">
        <div className="space-y-3 p-4">
          {unknownPlanning && <PlanningUnknownNotice onRetry={retryCapabilities} />}
          {plan.state.status === 'error' ? (
            plan.state.httpStatus === 404 ? (
              <EmptyPanel title="Plan not found">
                <p>This plan is unavailable.</p>
              </EmptyPanel>
            ) : (
              <ErrorPanel
                title="Could not load plan"
                message={plan.state.message}
                onRetry={() => {
                  plan.retry()
                  window.dispatchEvent(
                    new CustomEvent('forgetful-ui:plan-tasks-refresh', {
                      detail: { planId },
                    }),
                  )
                }}
              />
            )
          ) : (
            <p className="text-[12px] text-muted">Loading plan…</p>
          )}
        </div>
      </div>
    )
  }

  const projectName =
    project.state.status === 'ready' ? project.state.data.name : `Project #${planRecord.project_id}`
  const taskCount =
    summaries.state.status === 'ready' ? summaries.state.data.total : (planRecord.task_count ?? 0)
  const depsViewHref = plansHref({
    planId,
    taskId: null,
    page: route.page,
    projectId: route.projectId,
    status: route.status,
    view: 'deps',
  })
  const boardViewHref = plansHref({
    planId,
    taskId: null,
    page: route.page,
    projectId: route.projectId,
    status: route.status,
    view: 'board',
  })
  const refresh = (): void => {
    plan.retry()
    project.retry()
    window.dispatchEvent(new CustomEvent('forgetful-ui:plan-tasks-refresh', { detail: { planId } }))
  }

  return (
    <div className="min-h-0">
      <div className="space-y-3 p-4">
        {unknownPlanning && <PlanningUnknownNotice onRetry={retryCapabilities} />}
        <header data-plan-header className="plan-board-header">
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
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <fieldset className="inline-flex overflow-hidden rounded border border-line p-0">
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
            <button type="button" onClick={refresh} className="btn-secondary">
              Refresh plan
            </button>
            {focusHref ? (
              <a href={focusHref} className="btn-secondary">
                Focus neighbourhood
              </a>
            ) : null}
            {!sheetLayout && onEnterStage ? (
              <button
                type="button"
                className="btn-secondary"
                data-enter-stage
                onClick={() => onEnterStage(planId)}
              >
                Enter stage
              </button>
            ) : null}
            {sheetLayout && (
              <button
                type="button"
                className="btn-secondary"
                aria-label="Back to plans browser"
                title="Back to plans browser"
                onClick={onClose}
              >
                <ArrowLeftIcon className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {plan.state.status === 'error' && (
            <ErrorPanel
              title="Could not refresh plan"
              message={`${plan.state.message} Showing the previous plan.`}
              onRetry={() => {
                plan.retry()
                window.dispatchEvent(
                  new CustomEvent('forgetful-ui:plan-tasks-refresh', { detail: { planId } }),
                )
              }}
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
              <PlanDelete plan={planRecord} onDeleted={onClose} onWriteRefused={() => undefined} />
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
        <PlanBoardSection
          route={route}
          planId={planId}
          canRead={canRead}
          writesAdvertised={writesAdvertised}
          onRecordCreated={onRecordCreated}
          onSelectTask={
            onSelectNodeRequest ? (taskId) => onSelectNodeRequest('task', taskId) : undefined
          }
          controlledTasks={{ state: summaries.state, retry: summaries.retry }}
        />
      </div>
    </div>
  )
}

export function TaskDetailPanel({
  taskId,
  planIdHint,
  route,
  canRead,
  writesAdvertised = false,
  onBackToPlan,
  onSelectNodeRequest,
  focusHref,
}: {
  taskId: number
  planIdHint: number | null
  route: PlansRoute
  canRead: boolean
  writesAdvertised?: boolean
  onBackToPlan: (planId: number, fromTaskId?: number) => void
  onSelectNodeRequest?: (type: GraphNodeType, id: number, label?: string) => void
  focusHref?: string | null
}) {
  const sheetLayout = useSheetLayout()
  const task = useApiData(`task-detail-${taskId}-0`, (signal) => getTask(taskId, signal), canRead)
  const loadedPlanId = task.state.status === 'ready' ? task.state.data.plan_id : null
  // "Open this task in its plan" re-hints the panel to the task's own
  // plan in place, without navigating away from the current focus.
  const [hintOverride, setHintOverride] = useState<number | null>(null)
  const planId = hintOverride ?? planIdHint ?? loadedPlanId
  const summaries = useApiData(
    `tasks-${planId ?? 'none'}-0`,
    async (signal) => {
      const result = await collectResourcePages<TaskSummaryRecord>(
        async (limit, offset, pageSignal) => {
          const page = await listTasks({ planId: planId ?? 0, limit, offset }, pageSignal)
          return { items: page.tasks, total: page.total, limit: page.limit, offset: page.offset }
        },
        signal,
      )
      return { tasks: result.items, total: result.total }
    },
    canRead && planId !== null,
  )
  const taskSummaries = summaries.state.status === 'ready' ? summaries.state.data.tasks : []
  const sectionRef = useRef<HTMLElement | null>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: focus runs on mount and task change at narrow widths
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    if (!window.matchMedia('(max-width: 1023px)').matches) return
    sectionRef.current?.focus({ preventScroll: true })
  }, [taskId])
  const contentPlanId = planId ?? route.planId ?? 0
  const retry = (): void => {
    task.retry()
    summaries.retry()
    window.dispatchEvent(
      new CustomEvent('forgetful-ui:plan-tasks-refresh', { detail: { planId: contentPlanId } }),
    )
  }
  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      data-task-detail
      aria-label="Task detail"
      className="resource-detail on-dark min-h-0"
    >
      <div className="flex flex-wrap items-center gap-1.5 px-4 pt-3">
        <span
          className="rounded px-1.5 py-0.5 text-[10px] font-medium"
          style={{ color: 'var(--ink)', backgroundColor: 'var(--surface-sunken)' }}
        >
          Task
        </span>
        {sheetLayout && planId !== null && (
          <button
            type="button"
            className="btn-compact"
            aria-label="Back to plan"
            title="Back to plan"
            onClick={() => onBackToPlan(planId, taskId)}
          >
            <ArrowLeftIcon className="h-3.5 w-3.5" />
          </button>
        )}
        <button type="button" className="btn-compact" onClick={retry}>
          Refresh task
        </button>
        {focusHref ? (
          <a href={focusHref} className="btn-compact">
            Focus neighbourhood
          </a>
        ) : null}
      </div>
      <TaskDetailContent
        onSelectTask={
          onSelectNodeRequest
            ? (selectedTaskId) => {
                if (selectedTaskId === taskId) {
                  // Already the selected record: re-hint to its own
                  // plan instead of toggling selection off.
                  if (task.state.status === 'ready') {
                    setHintOverride(task.state.data.plan_id)
                  }
                  return
                }
                onSelectNodeRequest('task', selectedTaskId)
              }
            : undefined
        }
        state={task.state}
        planId={contentPlanId}
        route={{ ...route, planId: contentPlanId, taskId }}
        taskSummaries={taskSummaries}
        retry={retry}
        writesAdvertised={writesAdvertised}
      />
    </section>
  )
}
