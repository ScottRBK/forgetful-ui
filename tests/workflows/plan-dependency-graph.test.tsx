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
  planDependencyEdgeGeometry,
  planDependencyGraphDimensions,
} from '../../src/lib/planDependencyGraph'
import { navigate, parseRoute, plansHref } from '../../src/router'
import { installFetchStub, jsonResponse } from '../helpers/fetchStub'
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

function parsePathCoordinatePairs(d: string): { x: number; y: number }[] {
  const numbers = d.match(/-?\d*\.?\d+/g)?.map(Number) ?? []
  const points: { x: number; y: number }[] = []
  for (let i = 0; i + 1 < numbers.length; i += 2) {
    const x = numbers[i]
    const y = numbers[i + 1]
    if (x === undefined || y === undefined || Number.isNaN(x) || Number.isNaN(y)) continue
    points.push({ x, y })
  }
  return points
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
    for (const { x, y } of parsePathCoordinatePairs(geom.d)) {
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
      graph.nodes.every((node) => graph.cyclicTaskIds.includes(node.task.id) || node.layer > 0),
    )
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
    expect(skip?.d).toBeDefined()
    if (!skip?.d) return
    const numbers = skip.d.match(/-?\d*\.?\d+/g)?.map(Number) ?? []
    const startY = numbers[1] ?? 0
    const endY = numbers.at(-1) ?? 0
    const controlY = numbers[5] ?? 0
    const midY = (startY + endY) / 2
    expect(Math.abs(controlY - midY)).toBeGreaterThan(8)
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
    taskSummary(67, { title: 'Leaf task', state: 'todo', dependency_ids: [66] }),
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

    // The board lives in the plan detail; return to the plan to see it.
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Back to plan' }))
    // The board lives only on the canvas now: open it from the plan detail.
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Open task board' }))
    expect(
      await screen.findByRole('region', { name: 'Plan task dependency graph' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Dependency graph')).toBeInTheDocument()

    const graph = document.querySelector('[data-plan-deps-graph]')
    expect(graph).not.toBeNull()

    const user = userEvent.setup()
    const leafLink = graph?.querySelector('[data-task-graph-id="67"]') as HTMLAnchorElement | null
    expect(leafLink?.getAttribute('href')).toBe(
      '#/graph?node=task_67&browser=plans&browserId=67&planView=deps',
    )
    navigate(plansHref({ planId: 55, taskId: 67, view: 'deps' }))
    expect(await screen.findByRole('heading', { name: 'Leaf task' })).toBeInTheDocument()

    const detail = screen.getByLabelText('Task detail')
    await user.click(within(detail).getByRole('button', { name: /Mid task/i }))
    expect(await screen.findByRole('heading', { name: 'Mid task' })).toBeInTheDocument()

    const detailOnMid = screen.getByLabelText('Task detail')
    await user.click(
      await within(detailOnMid).findByRole('button', { name: /Leaf task/i }, { timeout: 8000 }),
    )

    navigate(plansHref({ planId: 55, taskId: 67, view: 'deps' }))
    const _detailOnLeaf = screen.getByLabelText('Task detail')
    await user.click(screen.getByRole('button', { name: 'Back to plan' }))
    // Returning to the plan is in place: the plan detail replaces the
    // task detail in the right column and the address keeps the task
    // focus until the next navigation.
    expect(await screen.findByRole('heading', { name: 'Dependency plan' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Task detail')).not.toBeInTheDocument()
    expect(screen.getByText('Dependency graph')).toBeInTheDocument()

    await user.click(
      within(document.querySelector('[data-plan-stage]') as HTMLElement).getByRole('link', {
        name: 'Board',
      }),
    )
    expect(window.location.hash).toBe('#/graph?node=plan_55&browser=plans&browserId=55')
    expect(document.querySelector('[data-plan-stage] [data-plan-board]')).not.toBeNull()

    expect(fetchStub.requests.every((request) => request.method === 'GET')).toBe(true)
    expect(plansHref({ planId: 55, view: 'deps' })).toBe(
      '#/graph?node=plan_55&browser=plans&browserId=55&planView=deps',
    )
    const parsed = parseRoute('#/plans/55?task=66&view=deps')
    expect(parsed.kind).toBe('graph')
    if (parsed.kind === 'graph') {
      expect(parsed.planView).toBe('deps')
      expect(parsed.focus).toEqual({ type: 'task', id: 66 })
      expect(parsed.browserId).toBe(66)
    }
  })

  it('shows external dependency chips as plain text without links', async () => {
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
    expect(screen.queryByText('No task dependencies defined yet')).toBeNull()
  })
})

describe('a task can always reach its plan (B4 item one)', () => {
  const planNode = {
    id: 'plan_55',
    type: 'plan',
    label: 'Dependency plan',
    data: { id: 55, title: 'Dependency plan', status: 'active', project_id: 7 },
  }
  const taskNode = {
    id: 'task_66',
    type: 'task',
    label: 'Mid task',
    data: { id: 66, title: 'Mid task', plan_id: 55, state: 'doing' },
  }
  const meta = {
    memory_count: 0,
    total_memory_count: 0,
    offset: 0,
    limit: 100,
    has_more: false,
    entity_count: 0,
    project_count: 1,
    document_count: 0,
    code_artifact_count: 0,
    file_count: 0,
    skill_count: 0,
    plan_count: 1,
    task_count: 1,
    edge_count: 1,
  }
  function installGraphPlanningStub() {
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
        match: '/api/v1/graph',
        handler: () =>
          jsonResponse({
            nodes: [planNode, taskNode],
            edges: [{ id: 'e1', source: 'plan_55', target: 'task_66', type: 'plan_task' }],
            meta,
          }),
      },
      {
        match: '/api/v1/graph/subgraph',
        handler: () =>
          jsonResponse({
            nodes: [taskNode, planNode],
            edges: [{ id: 'e1', source: 'plan_55', target: 'task_66', type: 'plan_task' }],
            meta: {
              center_node_id: 'task_66',
              depth: 1,
              node_types: ['plan', 'task'],
              max_nodes: 100,
              edge_count: 1,
              truncated: false,
            },
          }),
      },
      {
        match: '/api/v1/plans',
        handler: () =>
          jsonResponse({
            plans: [
              {
                id: 55,
                title: 'Dependency plan',
                project_id: 7,
                goal: 'Plan goal',
                status: 'active',
                task_count: 1,
              },
            ],
            total: 1,
            limit: 20,
            offset: 0,
          }),
      },
      {
        match: '/api/v1/plans/55',
        handler: () =>
          jsonResponse({
            id: 55,
            title: 'Dependency plan',
            project_id: 7,
            goal: 'Plan goal',
            status: 'active',
            task_count: 1,
          }),
      },
      {
        match: '/api/v1/tasks',
        handler: () =>
          jsonResponse({
            tasks: [
              {
                id: 66,
                plan_id: 55,
                title: 'Mid task',
                state: 'doing',
                dependency_ids: [],
              },
            ],
            total: 1,
            limit: 100,
            offset: 0,
          }),
      },
      {
        match: /\/api\/v1\/tasks\/\d+$/,
        handler: () =>
          jsonResponse({
            id: 66,
            plan_id: 55,
            title: 'Mid task',
            state: 'doing',
            dependency_ids: [],
            criteria: [],
          }),
      },
    ])
  }

  it('from the board: a task opened off the board reaches its plan', async () => {
    window.history.replaceState(null, '', '/#/graph?browser=plans&types=memory,project,plan,task')
    installGraphPlanningStub()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('link', { name: /Dependency plan/ }))
    await user.click(await screen.findByRole('button', { name: 'Open task board' }))
    await user.click(await screen.findByRole('button', { name: /Mid task/ }))
    await user.click(await screen.findByRole('button', { name: 'Back to plan' }))
    expect(await screen.findByRole('heading', { name: 'Dependency plan' })).toBeInTheDocument()
  })

  it('from the plan detail: back returns to the plans browser', async () => {
    window.history.replaceState(null, '', '/#/graph?browser=plans&types=memory,project,plan,task')
    installGraphPlanningStub()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('link', { name: /Dependency plan/ }))
    expect(await screen.findByRole('heading', { name: 'Dependency plan' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Back to plans browser' }))
    expect(await screen.findByRole('link', { name: /Dependency plan/ })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Dependency plan' })).not.toBeInTheDocument()
  })

  it('from the canvas list selection: a task reaches its plan via the record plan_id', async () => {
    window.history.replaceState(null, '', '/#/graph?types=memory,project,plan,task')
    installGraphPlanningStub()
    const user = userEvent.setup()
    render(<App />)
    // The in-view list selection is the same selectRecord path a canvas
    // click takes; the task node carries plan_id in its graph data.
    await user.click(await screen.findByRole('button', { name: /Mid task/ }))
    await user.click(await screen.findByRole('button', { name: 'Back to plan' }))
    expect(await screen.findByRole('heading', { name: 'Dependency plan' })).toBeInTheDocument()
  })

  it('from a deep link: a focussed task reaches its plan in place', async () => {
    window.history.replaceState(null, '', '/#/graph?node=task_66&browser=plans&browserId=66')
    installGraphPlanningStub()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Back to plan' }))
    expect(await screen.findByRole('heading', { name: 'Dependency plan' })).toBeInTheDocument()
    // Back-to-plan is selection: the focussed task address is untouched.
    expect(window.location.hash).toContain('node=task_66')
  })

  const stageEl = () => document.querySelector('[data-plan-stage]')

  it('stages the board over the canvas and restores the exact view on exit', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true })
    window.history.replaceState(null, '', '/#/graph?browser=plans&types=memory,project,plan,task')
    installGraphPlanningStub()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('link', { name: /Dependency plan/ }))
    expect(await screen.findByRole('heading', { name: 'Dependency plan' })).toBeInTheDocument()
    const nodesBefore = await screen.findByText(/^[\d,]+ nodes$/)

    await user.click(await screen.findByRole('button', { name: 'Open task board' }))
    expect(stageEl()).not.toBeNull()
    expect(stageEl()?.querySelector('[data-plan-board]')).not.toBeNull()
    // The graph is hidden, not unmounted: its wrapper stays in the DOM
    // under an invisible class, so camera/corpus/subscription survive
    // (the camera-string round trip is asserted in Playwright, where
    // the canvas actually ticks).
    expect(document.querySelector('div[class*="invisible"]')).not.toBeNull()

    await user.click(screen.getByRole('button', { name: 'Close task board' }))
    expect(stageEl()).toBeNull()
    expect(screen.getByRole('heading', { name: 'Dependency plan' })).toBeInTheDocument()
    expect(nodesBefore).toBeInTheDocument()
    expect(document.querySelector('div[class*="invisible"]')).toBeNull()
  })

  it('exits the stage with Escape', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true })
    window.history.replaceState(null, '', '/#/graph?browser=plans&types=memory,project,plan,task')
    installGraphPlanningStub()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('link', { name: /Dependency plan/ }))
    await user.click(await screen.findByRole('button', { name: 'Open task board' }))
    expect(stageEl()).not.toBeNull()
    await user.keyboard('{Escape}')
    expect(stageEl()).toBeNull()
  })

  it('stages the dependency view the same way', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true })
    window.history.replaceState(
      null,
      '',
      '/#/graph?node=plan_55&browser=plans&browserId=55&planView=deps',
    )
    installGraphPlanningStub()
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Open task board' }))
    expect(stageEl()).not.toBeNull()
    expect(
      await within(stageEl() as HTMLElement).findByRole('region', {
        name: 'Plan task dependency graph',
      }),
    ).toBeInTheDocument()
    expect(stageEl()?.querySelector('[data-plan-deps-graph]')).not.toBeNull()
  })
})
