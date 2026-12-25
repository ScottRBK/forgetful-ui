import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { installFetchStub, jsonResponse, pagedResponse } from '../helpers/fetchStub'
import { memory, subgraph } from '../helpers/synthetic'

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
  it('shows entity detail in the inspector with a graph cross-link', async () => {
    window.history.replaceState(null, '', '/#/graph?node=memory_101')
    focusedGraphStubs()

    render(<App />)

    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Synthetic entity/ }))

    expect(await screen.findByRole('heading', { name: 'Synthetic entity' })).toBeInTheDocument()
    const link = screen.getByRole('link', { name: 'Open in Entities' })
    expect(link).toHaveAttribute('href', '#/graph?node=entity_9&browser=entities')
    await user.click(link)
    expect(window.location.hash).toContain('browser=entities')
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
