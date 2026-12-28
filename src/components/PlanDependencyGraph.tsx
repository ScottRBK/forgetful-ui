import { useMemo } from 'react'
import type { TaskSummaryRecord } from '../api/types'
import {
  buildPlanDependencyGraph,
  directDependencyHighlightIds,
  downstreamDependentIds,
  isCyclicTask,
  nodePosition,
  PLAN_DEP_NODE_HEIGHT,
  PLAN_DEP_NODE_WIDTH,
  planDependencyEdgeGeometry,
  planDependencyGraphDimensions,
  upstreamDependencyIds,
} from '../lib/planDependencyGraph'
import type { PlansRoute } from '../router'
import { plansHref } from '../router'

function shorten(value: string, limit: number): string {
  return value.length > limit ? `${value.slice(0, limit - 1)}…` : value
}

function stateChipClass(state: string | null | undefined): string {
  switch (state) {
    case 'done':
      return 'fill-[var(--color-teal-soft)]'
    case 'doing':
      return 'fill-[var(--color-teal-soft)]'
    case 'waiting':
      return 'fill-[var(--color-warn-soft)]'
    case 'cancelled':
      return 'fill-[var(--color-danger-soft)]'
    default:
      return 'fill-[var(--color-canvas)]'
  }
}

function taskTitleById(tasks: TaskSummaryRecord[], taskId: number): string {
  return tasks.find((task) => task.id === taskId)?.title ?? `Task ${taskId}`
}

function nodeAccessibleLabel(
  tasks: TaskSummaryRecord[],
  task: TaskSummaryRecord,
  layout: ReturnType<typeof buildPlanDependencyGraph>,
): string {
  const state = task.state ?? 'todo'
  const blocked = task.blocked ? ', blocked' : ''
  const cyclic = isCyclicTask(layout, task.id) ? ', cyclic dependency' : ''
  const deps = upstreamDependencyIds(tasks, task.id)
  const blocks = downstreamDependentIds(tasks, task.id)
  const depPart =
    deps.length === 0
      ? 'depends on: none'
      : `depends on: ${deps.map((id) => taskTitleById(tasks, id)).join(', ')}`
  const blockPart =
    blocks.length === 0
      ? 'blocks: none'
      : `blocks: ${blocks.map((id) => taskTitleById(tasks, id)).join(', ')}`
  return `${task.title} (${state}${blocked}${cyclic}). ${depPart}. ${blockPart}.`
}

interface PlanDependencyGraphProps {
  tasks: TaskSummaryRecord[]
  planId: number
  route: PlansRoute
  selectedTaskId: number | null
  onSelectTask?: (taskId: number) => void
}

export default function PlanDependencyGraph({
  tasks,
  planId,
  route,
  selectedTaskId,
  onSelectTask,
}: PlanDependencyGraphProps) {
  const layout = useMemo(() => buildPlanDependencyGraph(tasks), [tasks])
  const dimensions = useMemo(() => planDependencyGraphDimensions(layout), [layout])
  const { width, height, viewBoxX, viewBoxY } = dimensions
  const highlighted = useMemo(
    () => directDependencyHighlightIds(tasks, selectedTaskId),
    [tasks, selectedTaskId],
  )

  const nodeById = useMemo(() => {
    const map = new Map<number, (typeof layout.nodes)[number]>()
    for (const node of layout.nodes) map.set(node.task.id, node)
    return map
  }, [layout.nodes])

  const inPlanEdges = layout.edges.filter((edge) => edge.kind === 'in-plan')
  const externalCount = layout.stats.externalEdgeCount

  if (tasks.length === 0) {
    return (
      <div
        data-plan-deps-graph
        className="flex min-h-[160px] items-center justify-center p-6 text-center"
      >
        <p className="text-[12px] text-muted">This plan has no tasks yet.</p>
      </div>
    )
  }

  const noInPlanDeps = layout.stats.inPlanEdgeCount === 0

  return (
    <div data-plan-deps-graph className="plan-deps-scroll max-w-full overflow-x-auto p-3">
      {layout.hasCycle && (
        <p className="mb-2 rounded border border-warn-ink/25 bg-warn-soft px-2.5 py-1.5 text-[11px] text-warn-ink">
          A dependency cycle was detected among in-plan tasks. Cyclic tasks are grouped in the first
          column.
        </p>
      )}
      <div className="mb-2 flex flex-wrap items-center gap-2 text-[10px] text-muted">
        <span>{layout.stats.totalTasks} tasks</span>
        <span>{layout.stats.inPlanEdgeCount} in-plan dependencies</span>
        {externalCount > 0 && (
          <span>
            {externalCount} external reference{externalCount === 1 ? '' : 's'}
          </span>
        )}
        <span>Depth {layout.stats.criticalPathDepth}</span>
      </div>
      {noInPlanDeps && (
        <p className="mb-2 text-[11px] text-muted">
          {externalCount > 0
            ? `No in-plan task dependencies (${externalCount} external reference${externalCount === 1 ? '' : 's'})`
            : 'No task dependencies defined yet.'}
        </p>
      )}
      <section aria-label="Plan task dependency graph">
        <svg
          width={width}
          height={height}
          viewBox={`${viewBoxX} ${viewBoxY} ${width} ${height}`}
          className="block max-w-none rounded border border-line bg-panel"
        >
          <title>Plan task dependency graph</title>
          <defs>
            <marker
              id="plan-dep-arrow"
              markerWidth="8"
              markerHeight="8"
              refX="7"
              refY="4"
              orient="auto"
              markerUnits="strokeWidth"
            >
              <path d="M0,0 L8,4 L0,8 z" fill="var(--color-muted)" />
            </marker>
            <marker
              id="plan-dep-arrow-active"
              markerWidth="8"
              markerHeight="8"
              refX="7"
              refY="4"
              orient="auto"
              markerUnits="strokeWidth"
            >
              <path d="M0,0 L8,4 L0,8 z" fill="var(--color-teal)" />
            </marker>
            <clipPath id="plan-dep-node-title-clip">
              <rect x={10} y={8} width={PLAN_DEP_NODE_WIDTH - 16} height={16} />
            </clipPath>
          </defs>

          {inPlanEdges.map((edge) => {
            const geom = planDependencyEdgeGeometry(layout, edge, nodeById)
            if (!geom) return null
            const edgeActive =
              selectedTaskId !== null &&
              (edge.from === selectedTaskId || edge.to === selectedTaskId)
            const dimmed = selectedTaskId !== null && !edgeActive
            return (
              <path
                key={`${edge.from}-${edge.to}`}
                d={geom.d}
                data-edge-from={edge.from}
                data-edge-to={edge.to}
                fill="none"
                stroke={edgeActive ? 'var(--color-teal)' : 'var(--color-line-strong)'}
                strokeWidth={edgeActive ? 2 : 1.25}
                markerEnd={edgeActive ? 'url(#plan-dep-arrow-active)' : 'url(#plan-dep-arrow)'}
                opacity={dimmed ? 0.25 : 1}
              />
            )
          })}

          <g aria-label="Plan task dependency nodes">
            {layout.nodes.map((node) => {
              const { x, y } = nodePosition(node)
              const task = node.task
              const href = plansHref({
                planId,
                taskId: task.id,
                page: route.page,
                projectId: route.projectId,
                status: route.status,
                view: 'deps',
              })
              const selected = selectedTaskId === task.id
              const related = highlighted.has(task.id)
              const dimmed = selectedTaskId !== null && !related
              const title = task.title
              const cyclic = isCyclicTask(layout, task.id)
              return (
                <a
                  key={task.id}
                  href={href}
                  onClick={
                    onSelectTask
                      ? (event) => {
                          event.preventDefault()
                          onSelectTask(task.id)
                        }
                      : undefined
                  }
                  data-task-id={task.id}
                  data-task-graph-id={task.id}
                  data-task-cyclic={cyclic ? 'true' : undefined}
                  aria-label={nodeAccessibleLabel(tasks, task, layout)}
                  aria-current={selected ? 'location' : undefined}
                  className="plan-dep-node-link cursor-pointer"
                >
                  <g transform={`translate(${x} ${y})`} opacity={dimmed ? 0.35 : 1}>
                    <title>{title}</title>
                    <rect
                      width={PLAN_DEP_NODE_WIDTH}
                      height={PLAN_DEP_NODE_HEIGHT}
                      rx={6}
                      className={
                        selected
                          ? 'fill-[var(--color-teal-soft)] stroke-[var(--color-teal)]'
                          : cyclic
                            ? 'fill-[var(--color-warn-soft)] stroke-[var(--color-warn-ink)]'
                            : 'fill-[var(--color-panel)] stroke-[var(--color-line)]'
                      }
                      strokeWidth={selected ? 2 : 1}
                    />
                    <text
                      x={10}
                      y={18}
                      clipPath="url(#plan-dep-node-title-clip)"
                      className="fill-[var(--color-ink)]"
                      fontSize={11}
                      fontWeight={600}
                    >
                      {shorten(title, 22)}
                    </text>
                    <rect
                      x={10}
                      y={28}
                      width={52}
                      height={16}
                      rx={8}
                      className={stateChipClass(task.state)}
                    />
                    <text x={16} y={39.5} className="fill-[var(--color-ink-soft)]" fontSize={9}>
                      {task.state ?? 'todo'}
                    </text>
                    <text x={68} y={39.5} className="fill-[var(--color-muted)]" fontSize={9}>
                      {task.priority ?? '—'}
                    </text>
                    {task.blocked && (
                      <>
                        <rect
                          x={10}
                          y={52}
                          width={48}
                          height={14}
                          rx={7}
                          className="fill-[var(--color-copper-soft)]"
                        />
                        <text x={14} y={62.5} className="fill-[var(--color-copper)]" fontSize={8.5}>
                          blocked
                        </text>
                      </>
                    )}
                    {cyclic && !task.blocked && (
                      <text x={10} y={62.5} className="fill-[var(--color-warn-ink)]" fontSize={8.5}>
                        cyclic
                      </text>
                    )}
                  </g>
                </a>
              )
            })}
          </g>
        </svg>
      </section>
    </div>
  )
}
