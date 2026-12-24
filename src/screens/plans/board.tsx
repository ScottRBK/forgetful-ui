import { useEffect, useRef, useState } from 'react'
import { getPlan, listTasks } from '../../api/client'
import type { TaskSummaryRecord } from '../../api/types'
import { ErrorPanel } from '../../components/Feedback'
import PlanDependencyGraph from '../../components/PlanDependencyGraph'
import { TaskCreateForm } from '../../components/TaskWrite'
import { type ApiDataState, useApiData } from '../../hooks/useApiData'
import { useWriteMode } from '../../hooks/useWriteMode'
import { collectResourcePages } from '../../lib/resourcePages'
import type { PlansRoute } from '../../router'
import type { RecordCreatedHandler } from '../graph/state'
import { TASK_STATES, TaskColumn } from './columns'

/**
 * The kanban/dependency surface for one plan, hosted in the
 * right-column plan detail under its header. Task cards and
 * dependency nodes select in place when a handler is provided.
 */
export function PlanBoardSection({
  route,
  planId,
  canRead,
  writesAdvertised = false,
  onRecordCreated,
  onSelectTask,
  controlledTasks,
}: {
  route: PlansRoute
  planId: number
  canRead: boolean
  writesAdvertised?: boolean
  onRecordCreated?: RecordCreatedHandler
  onSelectTask?: (taskId: number) => void
  controlledTasks?: {
    state: ApiDataState<{ tasks: TaskSummaryRecord[]; total: number }>
    retry: () => void
  }
}) {
  const writeMode = useWriteMode(writesAdvertised)
  const [showCreate, setShowCreate] = useState(false)
  const plan = useApiData(`plan-${planId}-0`, (signal) => getPlan(planId, signal), canRead)
  const planReady = plan.state.status === 'ready' && plan.state.data.id === planId
  const tasks = useApiData(
    `tasks-${planId}-0`,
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
    canRead && planReady && !controlledTasks,
  )
  const tasksRetryRef = useRef(tasks.retry)
  tasksRetryRef.current = tasks.retry
  const effectiveTasks = controlledTasks ?? tasks
  const planRetryRef = useRef(plan.retry)
  planRetryRef.current = plan.retry
  const controlledRetryRef = useRef(controlledTasks?.retry)
  controlledRetryRef.current = controlledTasks?.retry
  useEffect(() => {
    const onRefresh = (event: Event): void => {
      const changedPlanId = (event as CustomEvent<{ planId?: unknown }>).detail?.planId
      if (changedPlanId === planId) {
        planRetryRef.current()
        tasksRetryRef.current()
        controlledRetryRef.current?.()
      }
    }
    window.addEventListener('forgetful-ui:plan-tasks-refresh', onRefresh)
    return () => window.removeEventListener('forgetful-ui:plan-tasks-refresh', onRefresh)
  }, [planId])

  const retainedTasks = useRef<{
    planId: number
    tasks: TaskSummaryRecord[]
    total: number
  } | null>(null)
  useEffect(() => {
    if (effectiveTasks.state.status !== 'ready') return
    retainedTasks.current = {
      planId,
      tasks: effectiveTasks.state.data.tasks,
      total: effectiveTasks.state.data.total,
    }
  }, [planId, effectiveTasks.state])
  const taskData =
    effectiveTasks.state.status === 'ready'
      ? effectiveTasks.state.data
      : retainedTasks.current?.planId === planId
        ? retainedTasks.current
        : null
  const sectionRef = useRef<HTMLElement | null>(null)
  const hasTaskData = taskData !== null
  useEffect(() => {
    if (hasTaskData && typeof sectionRef.current?.scrollIntoView === 'function') {
      sectionRef.current.scrollIntoView({ block: 'start' })
    }
  }, [hasTaskData])
  const taskSummaries = taskData?.tasks ?? []
  const busy = effectiveTasks.state.status === 'loading'

  return (
    <section
      ref={sectionRef}
      data-plan-board
      aria-label={route.view === 'deps' ? 'Task dependencies' : 'Task board'}
      className="panel-raised min-w-0 overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
          {route.view === 'deps' ? 'Dependency graph' : 'Task board'}
        </p>
        <div className="flex items-center gap-2">
          {taskData && <span className="text-[10px] text-muted">{taskData.total} total</span>}
          {writeMode && !showCreate && (
            <button type="button" className="btn-secondary" onClick={() => setShowCreate(true)}>
              New task
            </button>
          )}
          <button
            type="button"
            onClick={() => effectiveTasks.retry()}
            aria-disabled={busy ? 'true' : undefined}
            className={`btn-secondary ${busy ? 'opacity-50' : ''}`}
          >
            Refresh board
          </button>
        </div>
      </div>
      {writeMode && showCreate && (
        <div className="border-b border-line px-3 py-2.5">
          <TaskCreateForm
            planId={planId}
            onCreated={(result) => {
              setShowCreate(false)
              effectiveTasks.retry()
              onRecordCreated?.('task', result.id, result.title)
            }}
            onWriteRefused={() => undefined}
          />
        </div>
      )}
      {taskData === null ? (
        effectiveTasks.state.status === 'error' ? (
          <ErrorPanel
            title="Could not load tasks"
            message={effectiveTasks.state.message}
            onRetry={effectiveTasks.retry}
          />
        ) : (
          <p className="p-4 text-[12px] text-muted">Loading plan tasks…</p>
        )
      ) : (
        <>
          {effectiveTasks.state.status === 'loading' && (
            <p role="status" className="px-3 py-2 text-[10px] text-muted">
              Refreshing task summaries…
            </p>
          )}
          {effectiveTasks.state.status === 'error' && (
            <ErrorPanel
              title="Could not refresh tasks"
              message={`${effectiveTasks.state.message} Showing previous task summaries.`}
              onRetry={effectiveTasks.retry}
            />
          )}
          {route.view === 'deps' ? (
            <PlanDependencyGraph
              tasks={taskSummaries}
              planId={planId}
              route={route}
              selectedTaskId={route.taskId}
              onSelectTask={onSelectTask}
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
                    onSelectTask={onSelectTask}
                  />
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  )
}
