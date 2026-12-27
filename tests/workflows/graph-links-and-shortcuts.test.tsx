import { createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import type { GraphNodeRecord } from '../../src/api/types'
import { graphNodeHref } from '../../src/lib/graphNodeLinks'
import {
  deferred,
  installFetchStub,
  jsonResponse,
  pagedResponse,
  type StubRequest,
} from '../helpers/fetchStub'
import { memory, project, subgraph } from '../helpers/synthetic'

vi.mock('../../src/components/GraphCanvas', () => ({
  default: function GraphCanvasMock() {
    return <div data-testid="graph-canvas-mock" aria-hidden="true" />
  },
}))

function node(
  type: GraphNodeRecord['type'],
  id: string,
  data: Record<string, unknown> = {},
): GraphNodeRecord {
  return { id, type, label: `Node ${id}`, data }
}

beforeAll(async () => {
  await Promise.all([import('../../src/App'), import('../../src/screens/GraphScreen')])
})

describe('graphNodeHref', () => {
  it.each<[GraphNodeRecord['type'], string, Record<string, unknown>, string, string]>([
    ['memory', 'memory_12', {}, '#/memories/12', 'Open in Memories'],
    ['entity', 'entity_3', {}, '#/entities/3', 'Open in Entities'],
    ['project', 'project_7', {}, '#/projects/7', 'Open in Projects'],
    ['plan', 'plan_8', {}, '#/plans/8', 'Open in Plans'],
    ['document', 'document_4', {}, '#/documents/4', 'Open in Documents'],
    ['code_artifact', 'code_artifact_5', {}, '#/code/5', 'Open in Code'],
    ['file', 'file_6', {}, '#/files/6', 'Open in Files'],
    ['skill', 'skill_9', {}, '#/skills/9', 'Open in Skills'],
  ])('maps %s nodes to the matching screen', (type, id, data, href, label) => {
    const link = graphNodeHref(node(type, id, data))
    expect(link).toEqual({ href, label })
  })

  it('links tasks when plan_id is present on node data', () => {
    expect(graphNodeHref(node('task', 'task_21', { plan_id: 4 }))).toEqual({
      href: '#/plans/4?task=21',
      label: 'Open in Plans',
    })
  })

  it('returns null for tasks without plan_id', () => {
    expect(graphNodeHref(node('task', 'task_21', {}))).toBeNull()
  })

  it('returns null when the node id has no numeric suffix', () => {
    expect(graphNodeHref(node('memory', 'memory_bad', {}))).toBeNull()
  })

  it('returns null for unknown node types', () => {
    const unknown = node('memory', 'memory_1', {})
    ;(unknown as { type: string }).type = 'widget'
    expect(graphNodeHref(unknown)).toBeNull()
  })
})

function focusedGraphStubs(extra: { match: string; handler: () => Response }[] = []) {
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
          capabilities: { planning: true, skills: true, files: true, activity_stream: false },
        }),
    },
    {
      match: '/api/v1/projects',
      handler: (request) => pagedResponse([], request, 'projects'),
    },
    {
      match: '/api/v1/memories/101',
      handler: () => jsonResponse(memory(101, { title: 'Synthetic graph memory' })),
    },
    {
      match: '/api/v1/memories',
      handler: () =>
        jsonResponse({
          memories: [memory(101, { title: 'Synthetic graph memory' })],
          total: 1,
          limit: 20,
          offset: 0,
        }),
    },
    {
      match: '/api/v1/graph/subgraph',
      handler: () => jsonResponse(subgraph()),
    },
    {
      match: '/api/v1/entities/9',
      handler: () =>
        jsonResponse({
          id: 9,
          name: 'Synthetic entity',
          entity_type: 'System',
          notes: 'Synthetic notes.',
        }),
    },
    ...extra,
  ])
}

describe('Graph node cross-links and Escape', () => {
  it('shows an entity cross-link with the correct hash URL', async () => {
    window.history.replaceState(null, '', '/#/graph?node=memory_101')
    focusedGraphStubs()

    render(<App />)

    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Synthetic entity/ }))

    const link = screen.getByRole('link', { name: 'Open in Entities' })
    expect(link).toHaveAttribute('href', '#/entities/9')
  })

  it('shows a plan cross-link with the correct hash URL', async () => {
    window.history.replaceState(null, '', '/#/graph?node=memory_101')
    const planSubgraph = {
      ...subgraph(),
      nodes: [
        ...subgraph().nodes,
        {
          id: 'plan_8',
          type: 'plan' as const,
          label: 'Synthetic plan',
          depth: 1,
          data: { goal: 'Ship it', status: 'active' },
        },
      ],
    }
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
            capabilities: { planning: true, skills: true, files: true, activity_stream: false },
          }),
      },
      {
        match: '/api/v1/projects',
        handler: (request) => pagedResponse([], request, 'projects'),
      },
      {
        match: '/api/v1/memories/101',
        handler: () => jsonResponse(memory(101, { title: 'Synthetic graph memory' })),
      },
      {
        match: '/api/v1/memories',
        handler: () =>
          jsonResponse({
            memories: [memory(101, { title: 'Synthetic graph memory' })],
            total: 1,
            limit: 20,
            offset: 0,
          }),
      },
      {
        match: '/api/v1/graph/subgraph',
        handler: () => jsonResponse(planSubgraph),
      },
      {
        match: '/api/v1/plans/8',
        handler: () =>
          jsonResponse({
            id: 8,
            goal: 'Synthetic plan goal',
            status: 'active',
            project_id: null,
          }),
      },
    ])

    render(<App />)

    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Synthetic plan/ }))

    const link = screen.getByRole('link', { name: 'Open in Plans' })
    expect(link).toHaveAttribute('href', '#/plans/8')
  })

  it('steps down Plans escape from task detail to plan then list', async () => {
    window.history.replaceState(null, '', '/#/plans/4?task=21')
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
            capabilities: { planning: true, skills: true, files: true, activity_stream: false },
          }),
      },
      {
        match: '/api/v1/projects',
        handler: (request) => pagedResponse([], request, 'projects'),
      },
      {
        match: '/api/v1/plans/4',
        handler: () =>
          jsonResponse({
            id: 4,
            goal: 'Synthetic plan',
            status: 'active',
            project_id: null,
            task_count: 1,
          }),
      },
      {
        match: '/api/v1/tasks',
        handler: (request) =>
          pagedResponse(
            [
              {
                id: 21,
                plan_id: 4,
                title: 'Synthetic task',
                state: 'todo',
                priority: 'P1',
              },
            ],
            request,
            'tasks',
          ),
      },
      {
        match: '/api/v1/tasks/21',
        handler: () =>
          jsonResponse({
            id: 21,
            plan_id: 4,
            title: 'Synthetic task',
            description: 'Synthetic task detail',
            state: 'todo',
            priority: 'P1',
          }),
      },
      {
        match: '/api/v1/plans',
        handler: (request) =>
          pagedResponse(
            [{ id: 4, goal: 'Synthetic plan', status: 'active', task_count: 1 }],
            request,
            'plans',
          ),
      },
    ])

    render(<App />)
    await screen.findByText('Synthetic task detail')

    const user = userEvent.setup()
    await user.keyboard('{Escape}')
    expect(window.location.hash).toBe('#/plans/4')
    const board = await screen.findByLabelText('Task board')
    expect(within(board).getByRole('link', { name: /Synthetic task/ })).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(window.location.hash).toBe('#/plans')
  })

  it('clears graph node selection when Escape is pressed', async () => {
    window.history.replaceState(null, '', '/#/graph?node=memory_101')
    focusedGraphStubs()

    render(<App />)

    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Synthetic entity/ }))
    expect(screen.getByRole('link', { name: 'Open in Entities' })).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(screen.getByText('Select a node to inspect its record.')).toBeInTheDocument()
  })
})

describe('Search keyboard shortcut', () => {
  it('focuses the memories search input when / is pressed outside editable fields', async () => {
    window.history.replaceState(null, '', '/#/memories')
    installFetchStub([
      { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
      {
        match: '/api/v1/auth/info',
        handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
      },
      {
        match: '/api/v1/projects',
        handler: (request) => pagedResponse([], request, 'projects'),
      },
      {
        match: '/api/v1/memories',
        handler: () =>
          jsonResponse({
            memories: [memory(101)],
            total: 1,
            limit: 20,
            offset: 0,
          }),
      },
    ])

    render(<App />)
    await screen.findByLabelText('Search memories')

    const user = userEvent.setup()
    await user.click(document.body)
    await user.keyboard('/')

    await waitFor(() => {
      expect(screen.getByLabelText('Search memories')).toHaveFocus()
    })
  })

  it('keeps memory list filters when / is pressed on a memory detail', async () => {
    window.history.replaceState(null, '', '/#/memories/101?page=2&q=alpha&project=7')
    installFetchStub([
      { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
      {
        match: '/api/v1/auth/info',
        handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
      },
      {
        match: '/api/v1/projects',
        handler: (request) => pagedResponse([], request, 'projects'),
      },
      {
        match: '/api/v1/memories/101',
        handler: () => jsonResponse(memory(101, { title: 'Filtered memory' })),
      },
      {
        match: '/api/v1/memories',
        handler: () =>
          jsonResponse({
            memories: [memory(101, { title: 'Filtered memory' })],
            total: 1,
            limit: 20,
            offset: 20,
          }),
      },
    ])

    render(<App />)
    await screen.findByRole('heading', { name: 'Filtered memory', level: 2 })

    const user = userEvent.setup()
    await user.click(document.body)
    await user.keyboard('/')

    const listQuery = new URLSearchParams(window.location.hash.split('?')[1] ?? '')
    expect(listQuery.get('page')).toBe('2')
    expect(listQuery.get('q')).toBe('alpha')
    expect(listQuery.get('project')).toBe('7')
    await waitFor(() => {
      expect(screen.getByLabelText('Search memories')).toHaveFocus()
    })
  })

  it('does not hijack / while typing in the search input', async () => {
    window.history.replaceState(null, '', '/#/memories')
    installFetchStub([
      { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
      {
        match: '/api/v1/auth/info',
        handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
      },
      {
        match: '/api/v1/projects',
        handler: (request) => pagedResponse([], request, 'projects'),
      },
      {
        match: '/api/v1/memories',
        handler: () =>
          jsonResponse({
            memories: [memory(101)],
            total: 1,
            limit: 20,
            offset: 0,
          }),
      },
    ])

    render(<App />)
    const search = await screen.findByLabelText('Search memories')
    const user = userEvent.setup()
    await user.click(search)
    await user.type(search, 'alpha/beta')

    expect(search).toHaveValue('alpha/beta')
  })
})

function appBaseStubs() {
  return [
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
          capabilities: { planning: true, skills: true, files: true, activity_stream: false },
        }),
    },
    {
      match: '/api/v1/projects',
      handler: (request: StubRequest) =>
        pagedResponse([project(5, 'Filtered project five')], request, 'projects'),
    },
  ]
}

describe('ScottRBK graph shortcuts regression guards', () => {
  it('Escape on project detail returns to the filtered list', async () => {
    window.history.replaceState(null, '', '/#/projects/5?status=active&page=2')
    installFetchStub([
      ...appBaseStubs(),
      {
        match: /\/api\/v1\/projects\/5$/,
        handler: () =>
          jsonResponse({
            id: 5,
            name: 'Filtered project five',
            description: 'Synthetic project detail for Escape.',
            status: 'active',
            project_type: 'development',
            memory_count: 3,
          }),
      },
    ])

    render(<App />)
    await screen.findByText('Synthetic project detail for Escape.')

    const user = userEvent.setup()
    await user.keyboard('{Escape}')

    const listQuery = new URLSearchParams(window.location.hash.split('?')[1] ?? '')
    expect(window.location.hash.startsWith('#/projects?')).toBe(true)
    expect(listQuery.get('status')).toBe('active')
    expect(listQuery.get('page')).toBe('2')
    expect(screen.queryByText('Synthetic project detail for Escape.')).not.toBeInTheDocument()
  })

  it('Escape does nothing when defaultPrevented or repeat is set', async () => {
    window.history.replaceState(null, '', '/#/graph?node=memory_101')
    focusedGraphStubs()

    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Synthetic entity/ }))
    expect(screen.getByRole('link', { name: 'Open in Entities' })).toBeInTheDocument()

    const prevented = createEvent.keyDown(window, { key: 'Escape', bubbles: true })
    prevented.preventDefault()
    fireEvent(window, prevented)
    expect(screen.getByRole('link', { name: 'Open in Entities' })).toBeInTheDocument()

    fireEvent.keyDown(window, { key: 'Escape', repeat: true })
    expect(screen.getByRole('link', { name: 'Open in Entities' })).toBeInTheDocument()
  })

  it('keeps the graph inspector empty when Escape clears selection before refresh completes', async () => {
    window.history.replaceState(null, '', '/#/graph?node=memory_101')
    const subgraphDeferred = deferred<Response>()
    let subgraphLoadCount = 0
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
            capabilities: { planning: true, skills: true, files: true, activity_stream: false },
          }),
      },
      {
        match: '/api/v1/projects',
        handler: (request) => pagedResponse([], request, 'projects'),
      },
      {
        match: '/api/v1/memories/101',
        handler: () => jsonResponse(memory(101, { title: 'Synthetic graph memory' })),
      },
      {
        match: '/api/v1/memories',
        handler: () =>
          jsonResponse({
            memories: [memory(101, { title: 'Synthetic graph memory' })],
            total: 1,
            limit: 20,
            offset: 0,
          }),
      },
      {
        match: '/api/v1/graph/subgraph',
        handler: () => {
          subgraphLoadCount += 1
          if (subgraphLoadCount === 2) return subgraphDeferred.promise
          return jsonResponse(subgraph())
        },
      },
      {
        match: '/api/v1/entities/9',
        handler: () =>
          jsonResponse({
            id: 9,
            name: 'Synthetic entity',
            entity_type: 'System',
            notes: 'Synthetic notes.',
          }),
      },
    ])

    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Synthetic entity/ }))
    expect(screen.getByRole('link', { name: 'Open in Entities' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Refresh graph' }))
    await user.keyboard('{Escape}')

    subgraphDeferred.resolve(jsonResponse(subgraph()))
    await waitFor(() => {
      expect(screen.getByText('Select a node to inspect its record.')).toBeInTheDocument()
    })
    expect(screen.queryByRole('link', { name: 'Open in Entities' })).not.toBeInTheDocument()
  })

  it('does not steal focus when another control is focused before two animation frames after /', async () => {
    window.history.replaceState(null, '', '/#/memories')
    installFetchStub([
      ...appBaseStubs(),
      {
        match: '/api/v1/memories',
        handler: () =>
          jsonResponse({
            memories: [memory(101)],
            total: 1,
            limit: 20,
            offset: 0,
          }),
      },
    ])

    const rafQueue: FrameRequestCallback[] = []
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb)
      return rafQueue.length
    })

    try {
      render(<App />)
      const dashboard = await screen.findByRole('link', { name: 'Dashboard' })
      const timeline = screen.getByRole('link', { name: 'Timeline' })
      const search = screen.getByLabelText('Search memories')
      dashboard.focus()
      fireEvent.keyDown(window, { key: '/', bubbles: true })
      expect(search).not.toHaveFocus()
      timeline.focus()

      while (rafQueue.length > 0) {
        const callback = rafQueue.shift()
        callback?.(0)
      }

      expect(timeline).toHaveFocus()
      expect(screen.getByLabelText('Search memories')).not.toHaveFocus()
    } finally {
      rafSpy.mockRestore()
    }
  })

  it('does not focus search when /health fails and shortcuts are offline', async () => {
    window.history.replaceState(null, '', '/#/memories')
    installFetchStub([
      {
        match: '/health',
        handler: () => new Response('unavailable', { status: 503 }),
      },
      {
        match: '/api/v1/auth/info',
        handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
      },
      {
        match: '/api/v1/projects',
        handler: (request) => pagedResponse([], request, 'projects'),
      },
      {
        match: '/api/v1/memories',
        handler: () =>
          jsonResponse({
            memories: [memory(101)],
            total: 1,
            limit: 20,
            offset: 0,
          }),
      },
    ])

    render(<App />)
    await screen.findByText('Backend unreachable')

    const hashBefore = window.location.hash
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true }),
    )

    expect(window.location.hash).toBe(hashBefore)
    expect(screen.getByLabelText('Search memories')).not.toHaveFocus()
  })

  it('navigates to memories search when / is pressed on a non-memory detail route', async () => {
    window.history.replaceState(null, '', '/#/projects/5?status=active&page=2')
    installFetchStub([
      ...appBaseStubs(),
      {
        match: /\/api\/v1\/projects\/5$/,
        handler: () =>
          jsonResponse({
            id: 5,
            name: 'Filtered project five',
            description: 'Synthetic project detail for slash shortcut.',
            status: 'active',
            project_type: 'development',
            memory_count: 3,
          }),
      },
      {
        match: '/api/v1/memories',
        handler: () =>
          jsonResponse({
            memories: [memory(101)],
            total: 1,
            limit: 20,
            offset: 0,
          }),
      },
    ])

    render(<App />)
    await screen.findByText('Synthetic project detail for slash shortcut.')

    const user = userEvent.setup()
    await user.keyboard('/')

    expect(window.location.hash).toBe('#/memories')
    const search = await screen.findByLabelText('Search memories')
    await waitFor(() => {
      expect(search).toHaveFocus()
    })
  })

  it('Escape on entity detail preserves q and page filters', async () => {
    window.history.replaceState(null, '', '/#/entities/21?q=acme&page=2')
    installFetchStub([
      ...appBaseStubs(),
      {
        match: /\/api\/v1\/entities\/21\/memories$/,
        handler: () => jsonResponse({ memories: [], count: 0 }),
      },
      {
        match: /\/api\/v1\/entities\/21\/relationships$/,
        handler: () => jsonResponse({ relationships: [] }),
      },
      {
        match: /\/api\/v1\/entities\/21$/,
        handler: () =>
          jsonResponse({
            id: 21,
            name: 'Acme Core',
            entity_type: 'Organization',
            notes: 'Synthetic entity detail for Escape.',
          }),
      },
      {
        match: '/api/v1/entities',
        handler: (request) =>
          pagedResponse(
            [
              {
                id: 21,
                name: 'Acme Core',
                entity_type: 'Organization',
                notes: 'Synthetic entity detail for Escape.',
              },
            ],
            request,
            'entities',
          ),
      },
    ])

    render(<App />)
    await screen.findByText('Synthetic entity detail for Escape.')

    const user = userEvent.setup()
    await user.keyboard('{Escape}')

    const listQuery = new URLSearchParams(window.location.hash.split('?')[1] ?? '')
    expect(window.location.hash.startsWith('#/entities?')).toBe(true)
    expect(listQuery.get('q')).toBe('acme')
    expect(listQuery.get('page')).toBe('2')
  })

  it('Escape on a plan task detail in Dependencies view preserves view=deps', async () => {
    window.history.replaceState(null, '', '/#/plans/55?task=66&view=deps')
    installFetchStub([
      ...appBaseStubs(),
      {
        match: /\/api\/v1\/plans\/55$/,
        handler: () =>
          jsonResponse({
            id: 55,
            title: 'Plan 55',
            goal: 'Keep deps view on Escape.',
            status: 'active',
            task_count: 1,
          }),
      },
      {
        match: /\/api\/v1\/tasks\/66$/,
        handler: () =>
          jsonResponse({
            id: 66,
            plan_id: 55,
            title: 'Task 66',
            description: 'Task detail opened in deps view.',
            state: 'todo',
            priority: 'P1',
            dependency_ids: [],
            criteria: [],
          }),
      },
      {
        match: '/api/v1/tasks',
        handler: (request) =>
          pagedResponse(
            [
              {
                id: 66,
                plan_id: 55,
                title: 'Task 66',
                state: 'todo',
                priority: 'P1',
                blocked: false,
                dependency_ids: [],
                criteria_met: 0,
                criteria_total: 0,
              },
            ],
            request,
            'tasks',
          ),
      },
    ])

    render(<App />)
    await screen.findByText('Task detail opened in deps view.')

    const user = userEvent.setup()
    await user.keyboard('{Escape}')

    const planQuery = new URLSearchParams(window.location.hash.split('?')[1] ?? '')
    expect(window.location.hash.startsWith('#/plans/55?')).toBe(true)
    expect(planQuery.get('task')).toBeNull()
    expect(planQuery.get('view')).toBe('deps')
  })
})
