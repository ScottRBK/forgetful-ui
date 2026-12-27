import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import App from '../../src/App'
import type { TaskSummaryRecord } from '../../src/api/types'
import PlanDependencyGraph from '../../src/components/PlanDependencyGraph'
import {
  buildPlanDependencyGraph,
  downstreamDependentIds,
  isCyclicTask,
  nodePosition,
  PLAN_DEP_NODE_HEIGHT,
  PLAN_DEP_NODE_WIDTH,
  type PlanDependencyGraphLayout,
  type PlanDependencyNode,
  planDependencyEdgeGeometry,
  planDependencyGraphDimensions,
} from '../../src/lib/planDependencyGraph'
import { navigate, parseRoute, plansHref } from '../../src/router'
import { installFetchStub, jsonResponse } from '../helpers/fetchStub'
import { sampleSvgPathPoints } from '../helpers/svgPathSample'
import { project } from '../helpers/synthetic'

function taskSummary(id: number, overrides: Partial<TaskSummaryRecord> = {}): TaskSummaryRecord {
  const dependency_ids = overrides.dependency_ids
    ? [...overrides.dependency_ids].sort((a, b) => a - b)
    : []
  return {
    id,
    plan_id: 1,
    title: `Task ${id}`,
    state: 'todo',
    priority: 'P2',
    blocked: false,
    ...overrides,
    dependency_ids,
  }
}

function sortedDeps(task: TaskSummaryRecord): number[] {
  return [...(task.dependency_ids ?? [])].sort((a, b) => a - b)
}

function taskNodeRect(node: PlanDependencyNode): {
  left: number
  top: number
  right: number
  bottom: number
  id: number
} {
  const { x, y } = nodePosition(node)
  return {
    id: node.task.id,
    left: x,
    top: y,
    right: x + PLAN_DEP_NODE_WIDTH,
    bottom: y + PLAN_DEP_NODE_HEIGHT,
  }
}

function pointInsideRect(
  x: number,
  y: number,
  rect: { left: number; top: number; right: number; bottom: number },
  margin = 0.5,
): boolean {
  return (
    x > rect.left + margin &&
    x < rect.right - margin &&
    y > rect.top + margin &&
    y < rect.bottom - margin
  )
}

function assertSkipEdgesAvoidIntermediateTasks(layout: PlanDependencyGraphLayout): void {
  const { width, height, viewBoxX, viewBoxY } = planDependencyGraphDimensions(layout)
  const nodeById = new Map(layout.nodes.map((node) => [node.task.id, node]))
  const rects = layout.nodes.map(taskNodeRect)

  for (const edge of layout.edges) {
    if (edge.kind !== 'in-plan') continue
    const geom = planDependencyEdgeGeometry(layout, edge, nodeById)
    if (!geom) continue
    const fromNode = nodeById.get(edge.from)
    const toNode = nodeById.get(edge.to)
    const layerSpan =
      fromNode && toNode && edge.from !== edge.to ? toNode.layer - fromNode.layer : 0
    if (layerSpan <= 1) continue

    for (const { x, y } of sampleSvgPathPoints(geom.d, 48)) {
      expect(x - viewBoxX).toBeGreaterThanOrEqual(0)
      expect(y - viewBoxY).toBeGreaterThanOrEqual(0)
      expect(x - viewBoxX).toBeLessThanOrEqual(width)
      expect(y - viewBoxY).toBeLessThanOrEqual(height)

      for (const rect of rects) {
        if (rect.id === edge.from || rect.id === edge.to) continue
        expect(
          pointInsideRect(x, y, rect),
          `edge ${edge.from}->${edge.to} at (${x},${y}) intersects task ${rect.id}`,
        ).toBe(false)
      }
    }
  }
}

function scottTenTaskPlan(): TaskSummaryRecord[] {
  return [
    taskSummary(1),
    taskSummary(2),
    taskSummary(3),
    taskSummary(4, { dependency_ids: [1] }),
    taskSummary(5, { dependency_ids: [2] }),
    taskSummary(6, { dependency_ids: [3] }),
    taskSummary(7, { dependency_ids: [4] }),
    taskSummary(8, { dependency_ids: [1, 5] }),
    taskSummary(9, { dependency_ids: [3, 6] }),
    taskSummary(10, { dependency_ids: [2, 7, 8, 9] }),
  ]
}

function scottFiveTaskBranchPlan(): TaskSummaryRecord[] {
  return [
    taskSummary(1),
    taskSummary(2, { dependency_ids: [1] }),
    taskSummary(3, { dependency_ids: [2] }),
    taskSummary(4, { dependency_ids: [2] }),
    taskSummary(5, { dependency_ids: [1, 3] }),
  ]
}

function expectGraphGeometryWithinDimensions(layout: PlanDependencyGraphLayout): void {
  const { width, height, viewBoxX, viewBoxY } = planDependencyGraphDimensions(layout)
  const nodeById = new Map(layout.nodes.map((node) => [node.task.id, node]))

  for (const node of layout.nodes) {
    const { x, y } = nodePosition(node)
    const relX = x - viewBoxX
    const relY = y - viewBoxY
    expect(relX).toBeGreaterThanOrEqual(0)
    expect(relY).toBeGreaterThanOrEqual(0)
    expect(relX + PLAN_DEP_NODE_WIDTH).toBeLessThanOrEqual(width)
    expect(relY + PLAN_DEP_NODE_HEIGHT).toBeLessThanOrEqual(height)
  }

  for (const edge of layout.edges) {
    if (edge.kind !== 'in-plan') continue
    const geom = planDependencyEdgeGeometry(layout, edge, nodeById)
    if (!geom) continue
    for (const { x, y } of sampleSvgPathPoints(geom.d, 24)) {
      const relX = x - viewBoxX
      const relY = y - viewBoxY
      expect(relX).toBeGreaterThanOrEqual(0)
      expect(relY).toBeGreaterThanOrEqual(0)
      expect(relX).toBeLessThanOrEqual(width)
      expect(relY).toBeLessThanOrEqual(height)
    }
  }
}

describe('buildPlanDependencyGraph', () => {
  it('lays out a linear chain with increasing layers', () => {
    const tasks = [
      taskSummary(1),
      taskSummary(2, { dependency_ids: [1] }),
      taskSummary(3, { dependency_ids: [2] }),
    ]
    const graph = buildPlanDependencyGraph(tasks)
    expect(graph.stats.criticalPathDepth).toBe(3)
    expect(graph.stats.inPlanEdgeCount).toBe(2)
    const layers = graph.nodes.map((node) => [node.task.id, node.layer])
    expect(layers).toEqual([
      [1, 0],
      [2, 1],
      [3, 2],
    ])
  })

  it('lays out a diamond DAG', () => {
    const tasks = [
      taskSummary(1),
      taskSummary(2, { dependency_ids: [1] }),
      taskSummary(3, { dependency_ids: [1] }),
      taskSummary(4, { dependency_ids: [2, 3], blocked: true }),
    ]
    const graph = buildPlanDependencyGraph(tasks)
    expect(graph.stats.inPlanEdgeCount).toBe(4)
    expect(graph.nodes.find((node) => node.task.id === 4)?.layer).toBe(2)
  })

  it('keeps disconnected roots at layer zero', () => {
    const graph = buildPlanDependencyGraph([taskSummary(1), taskSummary(2), taskSummary(3)])
    expect(graph.nodes.every((node) => node.layer === 0)).toBe(true)
  })

  it('flags cycles without hanging and assigns cyclic nodes to column zero', () => {
    const tasks = [taskSummary(1, { dependency_ids: [2] }), taskSummary(2, { dependency_ids: [1] })]
    const started = performance.now()
    const graph = buildPlanDependencyGraph(tasks)
    expect(performance.now() - started).toBeLessThan(50)
    expect(graph.hasCycle).toBe(true)
    expect(graph.cyclicTaskIds).toEqual([1, 2])
    expect(
      graph.nodes
        .filter((node) => graph.cyclicTaskIds.includes(node.task.id))
        .every((node) => node.layer === 0),
    ).toBe(true)
  })

  it('extends column assignment past a cycle to downstream tasks (fixed-point pass)', () => {
    const tasks = [
      taskSummary(1, { dependency_ids: [2] }),
      taskSummary(2, { dependency_ids: [1] }),
      taskSummary(10, { dependency_ids: [2] }),
      taskSummary(3, { dependency_ids: [10] }),
    ]
    const graph = buildPlanDependencyGraph(tasks)
    expect(graph.nodes.find((node) => node.task.id === 10)?.layer).toBe(1)
    expect(graph.nodes.find((node) => node.task.id === 3)?.layer).toBe(2)
  })

  it('does not mark downstream tasks as cyclic when they depend on a cycle', () => {
    const tasks = [
      taskSummary(1, { dependency_ids: [2] }),
      taskSummary(2, { dependency_ids: [1] }),
      taskSummary(3, { dependency_ids: [2] }),
    ]
    const graph = buildPlanDependencyGraph(tasks)
    expect(graph.cyclicTaskIds).toEqual([1, 2])
    expect(isCyclicTask(graph, 3)).toBe(false)
    expect(graph.nodes.find((node) => node.task.id === 3)?.layer).toBe(1)
  })

  it('deduplicates repeated dependency_ids and avoids false cycle detection', () => {
    const graph = buildPlanDependencyGraph([
      taskSummary(1),
      taskSummary(2, { dependency_ids: [1, 1] }),
    ])
    expect(graph.hasCycle).toBe(false)
    expect(graph.stats.inPlanEdgeCount).toBe(1)
    expect(graph.edges.filter((edge) => edge.kind === 'in-plan')).toHaveLength(1)
  })

  it('detects a self-loop as a cycle', () => {
    const graph = buildPlanDependencyGraph([taskSummary(1, { dependency_ids: [1] })])
    expect(graph.hasCycle).toBe(true)
    expect(graph.cyclicTaskIds).toEqual([1])
  })

  it('tracks external dependency references via stats', () => {
    const graph = buildPlanDependencyGraph([
      taskSummary(10, { dependency_ids: [999] }),
      taskSummary(11, { dependency_ids: [10, 888] }),
    ])
    expect(graph.stats.externalEdgeCount).toBe(2)
    expect(graph.stats.inPlanEdgeCount).toBe(1)
  })

  it('lists downstream dependents for a task', () => {
    const tasks = [
      taskSummary(1),
      taskSummary(2, { dependency_ids: [1] }),
      taskSummary(3, { dependency_ids: [1] }),
    ]
    expect(downstreamDependentIds(tasks, 1)).toEqual([2, 3])
  })

  it('fits every node inside computed SVG bounds including self-loop', () => {
    const graph = buildPlanDependencyGraph([taskSummary(5, { dependency_ids: [5] })])
    expectGraphGeometryWithinDimensions(graph)
  })

  it('fits nodes and edge geometry inside dimensions for a skip-level DAG (A->B->C and A->C)', () => {
    const tasks = [
      taskSummary(1, { title: 'A' }),
      taskSummary(2, { title: 'B', dependency_ids: [1] }),
      taskSummary(3, { title: 'C', dependency_ids: [1, 2] }),
    ]
    expectGraphGeometryWithinDimensions(buildPlanDependencyGraph(tasks))
  })

  it('fits nodes and edge geometry inside dimensions for a two-node cycle', () => {
    const tasks = [taskSummary(1, { dependency_ids: [2] }), taskSummary(2, { dependency_ids: [1] })]
    expectGraphGeometryWithinDimensions(buildPlanDependencyGraph(tasks))
  })

  it('fits nodes and edge geometry inside dimensions when a cycle feeds a downstream task', () => {
    const tasks = [
      taskSummary(1, { dependency_ids: [2] }),
      taskSummary(2, { dependency_ids: [1] }),
      taskSummary(3, { dependency_ids: [2] }),
    ]
    expectGraphGeometryWithinDimensions(buildPlanDependencyGraph(tasks))
  })

  it('routes skip-level edges outside intermediate task boxes (Scott 10-task plan)', () => {
    assertSkipEdgesAvoidIntermediateTasks(buildPlanDependencyGraph(scottTenTaskPlan()))
  })

  it('routes skip-level edges outside intermediate task boxes (Scott 5-task branch)', () => {
    assertSkipEdgesAvoidIntermediateTasks(buildPlanDependencyGraph(scottFiveTaskBranchPlan()))
  })
})

describe('PlanDependencyGraph rendering', () => {
  const route = {
    kind: 'plans' as const,
    page: 1,
    planId: 1,
    taskId: 2,
    projectId: null,
    status: null,
    view: 'deps' as const,
  }

  it('highlights only edges touching the selected task in a skip-level DAG', () => {
    const tasks = [
      taskSummary(1, { title: 'A' }),
      taskSummary(2, { title: 'B', dependency_ids: [1] }),
      taskSummary(3, { title: 'C', dependency_ids: [1, 2] }),
    ]
    const { container } = render(
      <PlanDependencyGraph tasks={tasks} planId={1} route={route} selectedTaskId={2} />,
    )
    const paths = [...container.querySelectorAll('[data-edge-from]')]
    const active = paths.filter((path) => path.getAttribute('stroke') === 'var(--color-teal)')
    expect(
      active.map(
        (path) => `${path.getAttribute('data-edge-from')}->${path.getAttribute('data-edge-to')}`,
      ),
    ).toEqual(['1->2', '2->3'])

    const layout = buildPlanDependencyGraph(tasks)
    const nodeById = new Map(layout.nodes.map((node) => [node.task.id, node]))
    const skip = planDependencyEdgeGeometry(layout, { kind: 'in-plan', from: 1, to: 3 }, nodeById)
    expect(skip?.d).toMatch(/^M .* L .* C /)
    assertSkipEdgesAvoidIntermediateTasks(layout)
  })

  it('exposes node links with relationship text and aria-current for selection', () => {
    const tasks = [
      taskSummary(1, { title: 'Root' }),
      taskSummary(2, { title: 'Child', dependency_ids: [1] }),
    ]
    render(<PlanDependencyGraph tasks={tasks} planId={9} route={route} selectedTaskId={2} />)
    const childLink = screen.getByRole('link', { name: /Child.*depends on: Root.*blocks: none/i })
    expect(childLink).toHaveAttribute('aria-current', 'location')
    expect(screen.queryByRole('img')).toBeNull()
  })
})

describe('Plans dependency workflow', () => {
  const plan = {
    id: 55,
    title: 'Dependency plan',
    project_id: 7,
    goal: 'Plan goal',
    status: 'active',
    task_count: 3,
  }

  const summaries = [
    taskSummary(65, { title: 'Root task', state: 'done' }),
    taskSummary(66, { title: 'Mid task', state: 'doing', dependency_ids: [65] }),
    taskSummary(67, {
      title: 'Leaf task',
      state: 'todo',
      dependency_ids: [66],
      blocked: true,
    }),
  ].map((task) => ({ ...task, dependency_ids: sortedDeps(task) }))

  const detailFor = (id: number) => {
    const summary = summaries.find((task) => task.id === id)
    const dependency_ids = sortedDeps(summary ?? taskSummary(id))
    return {
      id,
      plan_id: 55,
      title: summary?.title ?? `Task ${id}`,
      state: summary?.state ?? 'todo',
      dependency_ids,
      criteria: [],
    }
  }

  function installPlanningStub() {
    return installFetchStub([
      { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
      {
        match: '/api/v1/auth/info',
        handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
      },
      {
        match: '/.well-known',
        handler: () =>
          jsonResponse({
            schema_version: 1,
            capabilities: { planning: true, skills: false, files: false, activity_stream: false },
          }),
      },
      {
        match: '/api/v1/projects',
        handler: () => jsonResponse({ projects: [project(7, 'Synthetic project')], total: 1 }),
      },
      {
        match: '/api/v1/projects/7',
        handler: () => jsonResponse(project(7, 'Synthetic project')),
      },
      {
        match: '/api/v1/plans/55',
        handler: () => jsonResponse(plan),
      },
      {
        match: '/api/v1/tasks',
        handler: (request) => {
          const planId = request.url.searchParams.get('plan_id')
          if (planId !== '55') {
            return jsonResponse({ tasks: [], total: 0, limit: 100, offset: 0 })
          }
          return jsonResponse({ tasks: summaries, total: summaries.length, limit: 100, offset: 0 })
        },
      },
      {
        match: /\/api\/v1\/tasks\/\d+$/,
        handler: (request) => {
          const id = Number(request.url.pathname.split('/').at(-1))
          return jsonResponse(detailFor(id))
        },
      },
    ])
  }

  it('switches to dependency view, navigates nodes, and preserves view in URLs', async () => {
    window.history.replaceState(null, '', '/#/plans/55?view=deps&task=66')
    const fetchStub = installPlanningStub()
    render(<App />)

    expect(
      await screen.findByRole('region', { name: 'Plan task dependency graph' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Dependency graph')).toBeInTheDocument()

    const graph = document.querySelector('[data-plan-deps-graph]')
    expect(graph).not.toBeNull()

    const user = userEvent.setup()
    const leafLink = graph?.querySelector('[data-task-graph-id="67"]') as HTMLAnchorElement | null
    expect(leafLink?.getAttribute('href')).toBe('#/plans/55?task=67&view=deps')
    navigate(plansHref({ planId: 55, taskId: 67, view: 'deps' }))
    expect(await screen.findByRole('heading', { name: 'Leaf task' })).toBeInTheDocument()

    const detail = screen.getByLabelText('Task detail')
    await user.click(within(detail).getByRole('link', { name: /Mid task/i }))
    expect(window.location.hash).toBe('#/plans/55?task=66&view=deps')
    expect(await screen.findByRole('heading', { name: 'Mid task' })).toBeInTheDocument()

    const detailOnMid = screen.getByLabelText('Task detail')
    await user.click(within(detailOnMid).getByRole('link', { name: /Leaf task/i }))
    expect(window.location.hash).toBe('#/plans/55?task=67&view=deps')

    navigate(plansHref({ planId: 55, taskId: 67, view: 'deps' }))
    const detailOnLeaf = screen.getByLabelText('Task detail')
    const backToDeps = within(detailOnLeaf).getByRole('link', { name: 'Back to dependencies' })
    expect(backToDeps.getAttribute('href')).toBe('#/plans/55?view=deps')
    await user.click(backToDeps)
    expect(window.location.hash).toBe('#/plans/55?view=deps')
    expect(screen.getByText('Dependency graph')).toBeInTheDocument()

    navigate(plansHref({ planId: 55, taskId: 67, view: 'deps' }))
    await user.click(screen.getByRole('link', { name: 'Board' }))
    expect(window.location.hash).toBe('#/plans/55?task=67')
    expect(screen.getByText('Task board')).toBeInTheDocument()

    expect(fetchStub.requests.every((request) => request.method === 'GET')).toBe(true)
    expect(plansHref({ planId: 55, view: 'deps' })).toBe('#/plans/55?view=deps')
    const parsed = parseRoute('#/plans/55?task=66&view=deps')
    expect(parsed.kind === 'plans' && parsed.view).toBe('deps')
  })

  it('bad-data handling: shows unresolved external dependency ids as plain text without links', async () => {
    const externalSummaries = [taskSummary(90, { title: 'Only task', dependency_ids: [999] })]
    installFetchStub([
      { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
      {
        match: '/api/v1/auth/info',
        handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
      },
      {
        match: '/.well-known',
        handler: () =>
          jsonResponse({
            schema_version: 1,
            capabilities: { planning: true, skills: false, files: false, activity_stream: false },
          }),
      },
      {
        match: '/api/v1/projects',
        handler: () => jsonResponse({ projects: [project(7, 'Synthetic project')], total: 1 }),
      },
      {
        match: '/api/v1/plans/55',
        handler: () => jsonResponse(plan),
      },
      {
        match: '/api/v1/projects/7',
        handler: () => jsonResponse(project(7, 'Synthetic project')),
      },
      {
        match: '/api/v1/tasks',
        handler: () => jsonResponse({ tasks: externalSummaries, total: 1, limit: 100, offset: 0 }),
      },
      {
        match: '/api/v1/tasks/90',
        handler: () =>
          jsonResponse({
            id: 90,
            plan_id: 55,
            title: 'Only task',
            dependency_ids: [999],
            criteria: [],
          }),
      },
    ])
    window.history.replaceState(null, '', '/#/plans/55?task=90&view=board')
    render(<App />)
    const detail = await screen.findByLabelText('Task detail')
    expect(await within(detail).findByText('#999')).toBeInTheDocument()
    expect(within(detail).queryByRole('link', { name: /#999/ })).toBeNull()
  })

  it('shows non-contradictory copy when only external dependencies exist', async () => {
    render(
      <PlanDependencyGraph
        tasks={[taskSummary(1, { dependency_ids: [404] })]}
        planId={1}
        route={{
          kind: 'plans',
          page: 1,
          planId: 1,
          taskId: null,
          projectId: null,
          status: null,
          view: 'deps',
        }}
        selectedTaskId={null}
      />,
    )
    expect(
      screen.getByText('No in-plan task dependencies (1 external reference)'),
    ).toBeInTheDocument()
    expect(screen.queryByText('No task dependencies defined yet.')).toBeNull()
  })
})
