import { useEffect, useRef, useState } from 'react'
import { getPlan, listTasks } from '../../api/client'
import type { ActivityStreamFrame, TaskSummaryRecord } from '../../api/types'
import { ErrorPanel } from '../../components/Feedback'
import PlanDependencyGraph from '../../components/PlanDependencyGraph'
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
  liveFrames,
  onNewTask,
}: {
  route: PlansRoute
  planId: number
  canRead: boolean
  writesAdvertised?: boolean
  onRecordCreated?: RecordCreatedHandler
  onSelectTask?: (taskId: number) => void
  // Latest mutation-frame batch for this plan from the activity
  // stream: the board patches its summaries from the payloads
  // themselves — no polling, no refetch on task frames.
  liveFrames?: readonly ActivityStreamFrame[]
  onNewTask?: () => void
}) {
  const writeMode = useWriteMode(writesAdvertised)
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
  const planRetryRef = useRef(plan.retry)
  planRetryRef.current = plan.retry
  // Stream patches applied over the fetched summaries: task frames
  // merge their snapshot payloads in place (the same live-patch
  // semantics the graph uses), deletions remove, creations with a
  // full snapshot appear. Access frames never reach here, and no
  // timer or interval drives this board — when the stream drops,
  // updates simply stop.
  const [livePatches, setLivePatches] = useState<{
    byId: Map<number, Partial<TaskSummaryRecord>>
    removed: Set<number>
  }>(() => ({ byId: new Map(), removed: new Set() }))
  const livePatchesRef = useRef(livePatches)
  livePatchesRef.current = livePatches
  useEffect(() => {
    if (!liveFrames || liveFrames.length === 0) return
    let needsTasksRefetch = false
    let needsPlanRefetch = false
    {
      const prev = livePatchesRef.current
      const byId = new Map(prev.byId)
      const removed = new Set(prev.removed)
      for (const frame of liveFrames) {
        if (frame.entity_type === 'task') {
          if (frame.action === 'deleted') {
            removed.add(frame.entity_id)
            byId.delete(frame.entity_id)
            continue
          }
          if (frame.action !== 'created' && frame.action !== 'updated') continue
          const snap = frame.snapshot
          if (!snap) {
            needsTasksRefetch = true
            continue
          }
          if (snap.plan_id !== undefined && snap.plan_id !== null && snap.plan_id !== planId) {
            continue
          }
          removed.delete(frame.entity_id)
          byId.set(frame.entity_id, {
            ...byId.get(frame.entity_id),
            ...snap,
            id: frame.entity_id,
          })
        } else if (frame.entity_type === 'plan') {
          if (frame.entity_id === planId && !frame.snapshot) needsPlanRefetch = true
        } else if (frame.entity_type === 'task_dependency' || frame.entity_type === 'criterion') {
          const snap = frame.snapshot as { task_id?: unknown; dependency_ids?: unknown } | null
          if (snap && typeof snap.task_id === 'number' && Array.isArray(snap.dependency_ids)) {
            byId.set(snap.task_id, {
              ...byId.get(snap.task_id),
              id: snap.task_id,
              dependency_ids: snap.dependency_ids as number[],
            })
          } else {
            needsTasksRefetch = true
          }
        }
      }
      setLivePatches({ byId, removed })
    }
    if (needsTasksRefetch) tasksRetryRef.current()
    if (needsPlanRefetch) planRetryRef.current()
  }, [liveFrames, planId])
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
  const baseTasks = taskData?.tasks ?? []
  const patchedTasks = baseTasks
    .filter((task) => !livePatches.removed.has(task.id))
    .map((task) => {
      const patch = livePatches.byId.get(task.id)
      return patch ? { ...task, ...patch } : task
    })
  const baseTaskIds = new Set(baseTasks.map((task) => task.id))
  const createdTasks = [...livePatches.byId.entries()]
    .filter(
      ([id, patch]) =>
        !baseTaskIds.has(id) &&
        !livePatches.removed.has(id) &&
        typeof patch.title === 'string' &&
        typeof patch.state === 'string',
    )
    .map(([, patch]) => patch as TaskSummaryRecord)
  const taskSummaries = [...patchedTasks, ...createdTasks]
  const patchedTotal =
    (taskData?.total ?? 0) -
    baseTasks.filter((task) => livePatches.removed.has(task.id)).length +
    createdTasks.length
  const busy = tasks.state.status === 'loading'

  return (
    <section
      ref={sectionRef}
      data-plan-board
      aria-label={route.view === 'deps' ? 'Task dependencies' : 'Task board'}
      className="panel-raised flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
          {route.view === 'deps' ? 'Dependency graph' : 'Task board'}
        </p>
        <div className="flex items-center gap-2">
          {taskData && <span className="text-[10px] text-muted">{patchedTotal} total</span>}
          {writeMode && onNewTask && (
            <button type="button" className="btn-secondary" onClick={onNewTask}>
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
            <div className="min-h-0 flex-1 overflow-auto">
              <PlanDependencyGraph
                tasks={taskSummaries}
                planId={planId}
                route={route}
                selectedTaskId={route.taskId}
                onSelectTask={onSelectTask}
              />
            </div>
          ) : (
            <div data-board-scroll className="plan-board-scroll min-h-0 flex-1">
              <div className="plan-board-columns h-full">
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
