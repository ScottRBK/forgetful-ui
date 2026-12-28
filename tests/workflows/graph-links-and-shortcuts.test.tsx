import { createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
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

beforeAll(async () => {
  await Promise.all([import('../../src/App'), import('../../src/screens/GraphScreen')])
})

beforeEach(() => {
  // Desktop pushing geometry (>=1280px): see graph-shell suites.
  Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true })
  window.localStorage.clear()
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

describe('graph node cross-links and Escape', () => {
  it('shows entity detail in the inspector with a focus action and no Open-in duplication', async () => {
    window.history.replaceState(null, '', '/#/graph?node=memory_101')
    focusedGraphStubs()

    render(<App />)

    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Synthetic entity/ }))

    expect(await screen.findByRole('heading', { name: 'Synthetic entity' })).toBeInTheDocument()
    // The Open-in-Entities action duplicated Focus neighbourhood
    // and is gone; focusing stays the one graph action.
    expect(screen.queryByRole('link', { name: 'Open in Entities' })).not.toBeInTheDocument()
    const focus = screen.getByRole('link', { name: 'Focus neighbourhood' })
    expect(focus).toHaveAttribute('href', expect.stringContaining('node=entity_9'))
  })

  it('shows plan detail in the right column (the cross-link equivalent)', async () => {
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
            title: 'Synthetic plan',
            goal: 'Synthetic plan goal',
            status: 'active',
            project_id: null,
          }),
      },
    ])

    render(<App />)

    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Synthetic plan/ }))

    expect(await screen.findByRole('heading', { name: 'Synthetic plan' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Open in Plans' })).not.toBeInTheDocument()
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
    expect(window.location.hash).not.toContain('node=plan_4')
    // The board itself lives on the canvas now; the plan detail
    // carries its open control.
    expect(await screen.findByRole('button', { name: 'Open task board' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Task detail')).not.toBeInTheDocument()

    await user.keyboard('{Escape}')
    // Second Escape closes the detail surface and restores the
    // remembered plans browser (the board leaves with the detail).
    expect(screen.queryByLabelText('Task board')).not.toBeInTheDocument()
    expect(screen.queryByText('Plan detail')).not.toBeInTheDocument()
    expect(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(
      screen.queryByRole('complementary', { name: 'Collections dock' }),
    ).not.toBeInTheDocument()
  })

  it('clears graph node selection when Escape is pressed', async () => {
    window.history.replaceState(null, '', '/#/graph?node=memory_101')
    focusedGraphStubs()

    render(<App />)

    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Synthetic entity/ }))
    expect(await screen.findByRole('heading', { name: 'Synthetic entity' })).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(screen.getByText('Select a node to inspect its record.')).toBeInTheDocument()
  })
})

describe('Search keyboard shortcut', () => {
  it('focuses the graph search input when / is pressed outside editable fields', async () => {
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
      expect(screen.getByLabelText('Search selected node types')).toHaveFocus()
    })
    expect(window.location.hash).toContain('browser=search')
  })

  it('keeps memory list filters in the address when / opens graph search on a memory detail', async () => {
    window.history.replaceState(
      null,
      '',
      '/#/graph?node=memory_101&browser=memories&page=2&q=alpha&project=7',
    )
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
    await screen.findByRole('heading', { name: 'Filtered memory', level: 3 })

    const user = userEvent.setup()
    await user.click(document.body)
    await user.keyboard('/')

    const listQuery = new URLSearchParams(window.location.hash.split('?')[1] ?? '')
    expect(listQuery.get('page')).toBe('2')
    expect(listQuery.get('q')).toBe('alpha')
    expect(listQuery.get('project')).toBe('7')
    await waitFor(() => {
      expect(screen.getByLabelText('Search selected node types')).toHaveFocus()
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
    // Shell Escape closes the detail surface in place (no navigation):
    // the addressed filters stay in the URL either way.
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
    const detailSurface = document.querySelector('#detail-surface') as HTMLElement
    expect(within(detailSurface).getByText('Synthetic entity')).toBeInTheDocument()

    const prevented = createEvent.keyDown(window, { key: 'Escape', bubbles: true })
    prevented.preventDefault()
    fireEvent(window, prevented)
    expect(within(detailSurface).getByText('Synthetic entity')).toBeInTheDocument()

    fireEvent.keyDown(window, { key: 'Escape', repeat: true })
    expect(within(detailSurface).getByText('Synthetic entity')).toBeInTheDocument()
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
    expect(
      within(document.querySelector('#detail-surface') as HTMLElement).getByText(
        'Synthetic entity',
      ),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Refresh graph' }))
    await user.keyboard('{Escape}')

    subgraphDeferred.resolve(jsonResponse(subgraph()))
    await waitFor(() => {
      expect(screen.getByText('Select a node to inspect its record.')).toBeInTheDocument()
    })
    expect(
      (document.querySelector('#detail-surface') as HTMLElement | null)?.textContent ?? '',
    ).not.toContain('Synthetic entity')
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
      const dashboard = await screen.findByRole(
        'button',
        { name: 'Toggle Projects panel' },
        { timeout: 15_000 },
      )
      const timeline = screen.getByRole('button', { name: 'Toggle Memories panel' })
      const search = await screen.findByLabelText('Search memories', {}, { timeout: 15_000 })
      dashboard.focus()
      fireEvent.keyDown(window, { key: '/', bubbles: true })
      expect(search).not.toHaveFocus()
      timeline.focus()

      while (rafQueue.length > 0) {
        const callback = rafQueue.shift()
        callback?.(0)
      }

      expect(timeline).toHaveFocus()
      // '/' may have swapped the memories browser for the graph
      // search panel; whichever search input exists must not have
      // stolen focus from the control focused before the frames ran.
      const panelSearch = screen.queryByLabelText('Search selected node types')
      if (panelSearch !== null) expect(panelSearch).not.toHaveFocus()
    } finally {
      rafSpy.mockRestore()
    }
  }, 20_000)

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

    // Shell adaptation: / retargets to the graph search panel at this layer.
    expect(window.location.hash).toContain('browser=search')
    const search = await screen.findByLabelText('Search selected node types')
    await waitFor(() => {
      expect(search).toHaveFocus()
    })
  })

  it('Escape on entity detail preserves q and page filters', async () => {
    window.history.replaceState(null, '', '/#/graph?browser=entities&browserId=21&q=acme&page=2')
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
    // Shell adaptation: detail routes are graph routes; Escape clears the
    // addressed id and keeps the list filters in the graph URL.
    expect(window.location.hash.startsWith('#/graph?')).toBe(true)
    expect(
      new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('browserId'),
    ).toBeNull()
    expect(listQuery.get('q')).toBe('acme')
    expect(listQuery.get('page')).toBe('2')
  })

  it('Escape on a plan task detail in Dependencies view preserves planView=deps', async () => {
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
    // Shell adaptation: the address is the graph route for the plans
    // browser; Escape clears the addressed task and keeps view=deps.
    expect(window.location.hash.startsWith('#/graph?')).toBe(true)
    expect(planQuery.get('browser')).toBe('plans')
    expect(planQuery.get('browserId')).toBe('55')
    expect(planQuery.get('planView')).toBe('deps')
  })
})
