import { useEffect, useRef, useState } from 'react'
import { getPlan, listTasks } from '../../api/client'
import type { TaskSummaryRecord } from '../../api/types'
import { ErrorPanel } from '../../components/Feedback'
import PlanDependencyGraph from '../../components/PlanDependencyGraph'
import { TaskCreateForm } from '../../components/TaskWrite'
import { useApiData } from '../../hooks/useApiData'
import { useWriteMode } from '../../hooks/useWriteMode'
import { collectResourcePages } from '../../lib/resourcePages'
import type { PlansRoute } from '../../router'
import type { RecordCreatedHandler } from '../graph/state'
import { TASK_STATES, TaskColumn } from './columns'

/**
 * The kanban/dependency surface for one plan, rendered only
 * in the canvas task-board surface. Task cards and
 * dependency nodes select in place when a handler is provided.
 */
export function PlanBoardSection({
  route,
  planId,
  canRead,
  writesAdvertised = false,
  onRecordCreated,
  onSelectTask,
  liveRefreshKey = 0,
}: {
  route: PlansRoute
  planId: number
  canRead: boolean
  writesAdvertised?: boolean
  onRecordCreated?: RecordCreatedHandler
  onSelectTask?: (taskId: number) => void
  // Bumped by task/plan activity while live updates are on: the
  // board refetches so it follows the stream like the graph does.
  liveRefreshKey?: number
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
    canRead && planReady,
  )
  const tasksRetryRef = useRef(tasks.retry)
  tasksRetryRef.current = tasks.retry
  useEffect(() => {
    if (liveRefreshKey > 0) tasksRetryRef.current()
  }, [liveRefreshKey])
  const planRetryRef = useRef(plan.retry)
  planRetryRef.current = plan.retry
  useEffect(() => {
    const onRefresh = (event: Event): void => {
      const changedPlanId = (event as CustomEvent<{ planId?: unknown }>).detail?.planId
      if (changedPlanId === planId) {
        planRetryRef.current()
        tasksRetryRef.current()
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
    if (tasks.state.status !== 'ready') return
    retainedTasks.current = {
      planId,
      tasks: tasks.state.data.tasks,
      total: tasks.state.data.total,
    }
  }, [planId, tasks.state])
  const taskData =
    tasks.state.status === 'ready'
      ? tasks.state.data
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
  const busy = tasks.state.status === 'loading'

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
            onClick={() => tasks.retry()}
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
              tasks.retry()
              onRecordCreated?.('task', result.id, result.title)
            }}
            onWriteRefused={() => undefined}
          />
        </div>
      )}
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
