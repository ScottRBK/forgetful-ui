import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import type { GraphOverviewResponse, SubgraphEdge } from '../../src/api/types'
import {
  EDGE_GROUP_ORDER,
  EDGE_GROUP_STYLES,
  EDGE_GROUP_TYPES,
  type EdgeGroupId,
  edgeGroupFor,
  edgeGroupStyleFor,
  edgeGroupsInUse,
  edgeRelationshipSubtype,
  entityRelationshipSubtypes,
  normalizeHiddenEdgeGroups,
  scaledDash,
} from '../../src/lib/graphEdges'
import { graphHref, parseRoute } from '../../src/router'
import { installFetchStub, jsonResponse, type RouteStub } from '../helpers/fetchStub'

// jsdom has no ResizeObserver; the canvas only observes its container.
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = (): void => {}
      unobserve = (): void => {}
      disconnect = (): void => {}
    },
  )
})

const KNOWN_EDGE_GROUPS: Record<string, EdgeGroupId> = {
  memory_link: 'memory-link',
  entity_relationship: 'entity-relationship',
  entity_memory: 'reference',
  entity_file: 'reference',
  memory_document: 'reference',
  memory_code_artifact: 'reference',
  memory_file: 'reference',
  memory_skill: 'reference',
  skill_file: 'reference',
  skill_code_artifact: 'reference',
  skill_document: 'reference',
  memory_project: 'project-membership',
  entity_project: 'project-membership',
  document_project: 'project-membership',
  code_artifact_project: 'project-membership',
  file_project: 'project-membership',
  skill_project: 'project-membership',
  plan_project: 'project-membership',
  plan_task: 'plan-task',
}

describe('edge group mapping', () => {
  it('maps every server edge type to a named group', () => {
    expect(Object.keys(KNOWN_EDGE_GROUPS)).toHaveLength(19)
    for (const [type, group] of Object.entries(KNOWN_EDGE_GROUPS)) {
      expect(edgeGroupFor(type), type).toBe(group)
      expect(edgeGroupStyleFor(type), type).toBe(EDGE_GROUP_STYLES[group])
      expect(EDGE_GROUP_TYPES[group], type).toContain(type)
    }
  })

  it('falls back to the default group for unknown and malformed types', () => {
    for (const type of [
      'memory_session',
      'plan_dependency',
      'ENTITY_RELATIONSHIP',
      'memory-link',
      '',
      '__proto__',
      'constructor',
    ]) {
      expect(edgeGroupFor(type), type).toBe('other')
    }
    expect(edgeGroupFor('memory_link')).not.toBe('other')
  })

  it('gives every group a distinct visual treatment with a legend entry', () => {
    const signatures = EDGE_GROUP_ORDER.map((id) => {
      const style = EDGE_GROUP_STYLES[id]
      expect(style.id, id).toBe(id)
      expect(style.label.length, id).toBeGreaterThan(0)
      expect(style.summary.length, id).toBeGreaterThan(0)
      expect(style.color, id).toMatch(/^#[0-9a-f]{6}$/)
      expect(style.chromeColor, id).toMatch(/^#[0-9a-f]{6}$/)
      expect(style.width, id).toBeGreaterThan(0)
      return `${style.color}|${style.width}|${style.dash?.join('.') ?? 'solid'}`
    })
    expect(new Set(signatures).size).toBe(EDGE_GROUP_ORDER.length)
  })

  it('lists the groups in use in legend order', () => {
    expect(
      edgeGroupsInUse([
        { type: 'plan_task' },
        { type: 'memory_link' },
        { type: 'not_a_known_type' },
        { type: 'memory_link' },
      ]),
    ).toEqual(['memory-link', 'plan-task', 'other'])
    expect(edgeGroupsInUse([])).toEqual([])
  })

  it('extracts the entity relationship subtype from edge data', () => {
    expect(
      edgeRelationshipSubtype({
        type: 'entity_relationship',
        data: { relationship_type: 'works_at' },
      }),
    ).toBe('works_at')
    expect(
      edgeRelationshipSubtype({
        type: 'entity_relationship',
        data: { relationship_type: '  member_of  ' },
      }),
    ).toBe('member_of')
    expect(
      edgeRelationshipSubtype({ type: 'entity_relationship', data: { relationship_type: '  ' } }),
    ).toBeNull()
    expect(
      edgeRelationshipSubtype({ type: 'entity_relationship', data: { relationship_type: 7 } }),
    ).toBeNull()
    expect(edgeRelationshipSubtype({ type: 'entity_relationship', data: null })).toBeNull()
    expect(edgeRelationshipSubtype({ type: 'entity_relationship' })).toBeNull()
  })

  it('summarises only entity relationship subtypes, deduplicated', () => {
    expect(
      entityRelationshipSubtypes([
        { type: 'entity_relationship', data: { relationship_type: 'works_at' } },
        { type: 'entity_relationship', data: { relationship_type: 'member_of' } },
        { type: 'entity_relationship', data: { relationship_type: 'works_at' } },
        { type: 'entity_memory', data: { relationship_type: 'ignored' } },
        { type: 'entity_relationship', data: null },
      ]),
    ).toEqual(['member_of', 'works_at'])
  })

  it('round-trips hidden groups through the hash route without duplicates', () => {
    const route = parseRoute(
      '#/graph?hideEdges=other,entity-relationship,entity-relationship,bogus',
    )
    expect(route.kind).toBe('graph')
    if (route.kind !== 'graph') throw new Error('expected a graph route')
    expect(route.hiddenEdgeGroups).toEqual(['entity-relationship', 'other'])
    expect(
      graphHref({
        focus: { type: 'entity', id: 9 },
        depth: 2,
        hiddenEdgeGroups: route.hiddenEdgeGroups,
      }),
    ).toBe('#/graph?node=entity_9&depth=2&hideEdges=entity-relationship%2Cother')
    expect(graphHref({ hiddenEdgeGroups: [] })).toBe('#/graph')
    expect(normalizeHiddenEdgeGroups(['other', 'other', 'nope'])).toEqual(['other'])
    expect(normalizeHiddenEdgeGroups([])).toEqual([])
  })
})

function graphEdge(
  id: string,
  source: string,
  target: string,
  type: string,
  data: Record<string, unknown> | null = null,
): SubgraphEdge {
  return { id, source, target, type, data }
}

const overviewEdges: SubgraphEdge[] = [
  graphEdge('memory_1_memory_2', 'memory_1', 'memory_2', 'memory_link'),
  graphEdge('entity_9_memory_1', 'entity_9', 'memory_1', 'entity_memory'),
  graphEdge('entity_9_entity_10', 'entity_9', 'entity_10', 'entity_relationship', {
    relationship_type: 'works_at',
  }),
  graphEdge('entity_10_entity_11', 'entity_10', 'entity_11', 'entity_relationship', {
    relationship_type: 'member_of',
  }),
  graphEdge('memory_1_project_7', 'memory_1', 'project_7', 'memory_project'),
  graphEdge('memory_1_document_4', 'memory_1', 'document_4', 'memory_document'),
  graphEdge('memory_1_entity_10', 'memory_1', 'entity_10', 'future_relation'),
]

const overview: GraphOverviewResponse = {
  nodes: [
    {
      id: 'memory_1',
      type: 'memory',
      label: 'Linked memory',
      data: { id: 1, importance: 4 },
    },
    {
      id: 'memory_2',
      type: 'memory',
      label: 'Neighbour memory',
      data: { id: 2, importance: 6 },
    },
    {
      id: 'entity_9',
      type: 'entity',
      label: 'Overview entity',
      data: { id: 9, name: 'Overview entity', entity_type: 'System' },
    },
    {
      id: 'entity_10',
      type: 'entity',
      label: 'Second entity',
      data: { id: 10, name: 'Second entity', entity_type: 'Individual' },
    },
    {
      id: 'entity_11',
      type: 'entity',
      label: 'Third entity',
      data: { id: 11, name: 'Third entity', entity_type: 'Individual' },
    },
    {
      id: 'project_7',
      type: 'project',
      label: 'Synthetic project',
      data: { id: 7, name: 'Synthetic project' },
    },
    {
      id: 'document_4',
      type: 'document',
      label: 'Synthetic document',
      data: { id: 4, title: 'Synthetic document' },
    },
  ],
  edges: overviewEdges,
  meta: {
    memory_count: 2,
    total_memory_count: 2,
    offset: 0,
    limit: 100,
    has_more: false,
    entity_count: 3,
    project_count: 1,
    document_count: 1,
    code_artifact_count: 0,
    file_count: 0,
    skill_count: 0,
    plan_count: 0,
    task_count: 0,
    edge_count: overviewEdges.length,
  },
}

function shellRoutes(): RouteStub[] {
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
      match: '/api/v1/graph',
      handler: () => jsonResponse(overview),
    },
    {
      match: /^\/api\/v1\/entities\/\d+$/,
      handler: () =>
        jsonResponse({ id: 9, name: 'Overview entity', entity_type: 'System', notes: null }),
    },
    {
      match: /^\/api\/v1\/memories\/\d+$/,
      handler: () =>
        jsonResponse({ id: 1, title: 'Linked memory', content: 'Content.', importance: 4 }),
    },
  ]
}

async function renderOverview() {
  const view = render(<App />)
  await screen.findByRole('region', { name: 'Graph canvas' })
  await screen.findByText(/^\d[\d,]* nodes$/)
  await screen.findByRole('checkbox', { name: 'Show Memory link connections' })
  return view
}

describe('graph edge legend and filter', () => {
  it('lists every connection group in use and nothing else', async () => {
    window.history.replaceState(null, '', '/#/graph?types=memory,project,entity,document')
    installFetchStub(shellRoutes())

    await renderOverview()

    // The static legend is gone: the interactive Connection groups filter
    // lists every group, and the connections panel lists only groups in use.
    const filter = screen.getByRole('group', { name: 'Connection groups' })
    for (const label of ['Memory link', 'Entity relationship', 'Reference', 'Project membership']) {
      expect(within(filter).getByText(label), label).toBeInTheDocument()
    }
    expect(within(filter).getByText('Other')).toBeInTheDocument()
    // No plan or task nodes are loaded, so that group's row carries no count.
    expect(within(filter).getByText('Plan task').closest('label')).not.toHaveTextContent('·')
    expect(within(filter).getByText('Reference').closest('label')).toHaveTextContent('· 2')
  })

  it('shows entity relationship subtypes without inspecting the payload', async () => {
    window.history.replaceState(null, '', '/#/graph?types=memory,project,entity,document')
    installFetchStub(shellRoutes())

    await renderOverview()

    const subtypes = screen.getByRole('list', { name: 'Entity relationship types' })
    expect(within(subtypes).getByText('works_at')).toBeInTheDocument()
    expect(within(subtypes).getByText('member_of')).toBeInTheDocument()
    expect(within(subtypes).queryAllByRole('listitem')).toHaveLength(2)
  })

  it('hides a group, keeps it in the hash route, and restores it', async () => {
    window.history.replaceState(null, '', '/#/graph?types=memory,project,entity,document')
    const fetcher = installFetchStub(shellRoutes())
    const user = userEvent.setup()

    const view = await renderOverview()
    expect(screen.getByRole('checkbox', { name: 'Show Memory link connections' })).toBeChecked()
    await user.click(screen.getByRole('checkbox', { name: 'Show Memory link connections' }))

    await waitFor(() => expect(window.location.hash).toContain('hideEdges=memory-link'))
    await waitFor(() =>
      expect(
        screen.getByRole('checkbox', { name: 'Show Memory link connections' }),
      ).not.toBeChecked(),
    )
    const filter = screen.getByRole('group', { name: 'Connection groups' })
    expect(within(filter).getByText('Memory link').closest('label')).not.toHaveTextContent('·')
    expect(within(filter).getByText('Reference')).toBeInTheDocument()
    expect(within(filter).getAllByText(/· \d+/)).toHaveLength(4)
    // The header count reflects the drawn edges only.
    expect(screen.getByText(/7 nodes/)).toBeVisible()
    expect(screen.getByText(/6 edges/)).toBeVisible()
    // Hiding a group filters loaded data; it does not refetch the overview
    // (one compact probe + one paginated page at load, nothing after).
    expect(
      fetcher.requests.filter((request) => request.url.pathname === '/api/v1/graph'),
    ).toHaveLength(2)

    // A reload parses the same hidden set back out of the hash.
    view.unmount()
    window.history.replaceState(
      null,
      '',
      '#/graph?types=memory,project,entity,document&hideEdges=memory-link',
    )
    await renderOverview()
    expect(screen.getByRole('checkbox', { name: 'Show Memory link connections' })).not.toBeChecked()

    await user.click(screen.getByRole('checkbox', { name: 'Show Memory link connections' }))
    await waitFor(() => expect(window.location.hash).not.toContain('hideEdges'))
  })

  it('keeps the hidden groups through Back and Forward', async () => {
    window.history.replaceState(null, '', '/#/graph?types=memory,project,entity,document')
    installFetchStub(shellRoutes())
    const user = userEvent.setup()

    await renderOverview()
    await user.click(screen.getByRole('checkbox', { name: 'Show Memory link connections' }))
    await waitFor(() => expect(window.location.hash).toContain('hideEdges=memory-link'))
    await user.click(screen.getByRole('checkbox', { name: 'Show Reference connections' }))
    await waitFor(() => expect(window.location.hash).toContain('hideEdges=memory-link%2Creference'))

    // Filter toggles replace the entry; focusing pushes a new one
    // that carries the hidden groups, so Back/Forward traverse
    // overview <-> focused with the same hidden set.
    await user.click(await screen.findByRole('button', { name: /Linked memory/ }))
    await user.click(await screen.findByRole('link', { name: 'Focus neighbourhood' }))
    await waitFor(() => expect(window.location.hash).toContain('node=memory_1'))
    expect(window.location.hash).toContain('hideEdges=memory-link%2Creference')

    window.history.back()
    await waitFor(() => expect(window.location.hash).not.toContain('node=memory_1'))
    expect(window.location.hash).toContain('hideEdges=memory-link%2Creference')
    // Closing the detail pushes the browser state behind it, so
    // Back retraces to the focussed entry and Forward returns.
    await user.click(await screen.findByRole('button', { name: 'Back to Memories' }))
    expect(await screen.findByLabelText('Search memories')).toBeInTheDocument()
    expect(window.location.hash).not.toContain('browserId')
    expect(window.location.hash).toContain('hideEdges=memory-link%2Creference')

    // Closing pushed the browser entry, truncating the focussed
    // forward entry: Back retraces to the detail, Forward returns.
    window.history.back()
    await waitFor(() => expect(window.location.hash).toContain('browserId=1'))
    expect(window.location.hash).toContain('hideEdges=memory-link%2Creference')

    window.history.forward()
    expect(await screen.findByLabelText('Search memories')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Toggle Memories panel' }))
    await waitFor(() =>
      expect(
        screen.getByRole('checkbox', { name: 'Show Reference connections' }),
      ).not.toBeChecked(),
    )
    expect(screen.getByRole('checkbox', { name: 'Show Memory link connections' })).not.toBeChecked()
  })

  it('scales dash segments inversely with zoom so the pattern holds on screen', () => {
    expect(scaledDash([7, 4], 0.5)).toEqual([14, 8])
    expect(scaledDash([7, 4], 2)).toEqual([3.5, 2])
    expect(scaledDash([7, 4], 1)).toEqual([7, 4])
    expect(scaledDash([7, 4], 0)).toEqual([7, 4])
    expect(scaledDash(null, 0.5)).toBeNull()
  })

  it('filters a group in the focused view without refetching', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true })
    window.history.replaceState(null, '', '/#/graph?node=memory_1&depth=2')
    const fetcher = installFetchStub([
      ...shellRoutes(),
      {
        match: '/api/v1/graph/subgraph',
        handler: () =>
          jsonResponse({
            nodes: [
              {
                id: 'memory_1',
                type: 'memory',
                label: 'Linked memory',
                depth: 0,
                data: { id: 1, importance: 4 },
              },
              {
                id: 'entity_9',
                type: 'entity',
                label: 'Overview entity',
                depth: 1,
                data: { id: 9, name: 'Overview entity', entity_type: 'System' },
              },
              {
                id: 'entity_10',
                type: 'entity',
                label: 'Second entity',
                depth: 1,
                data: { id: 10, name: 'Second entity', entity_type: 'Individual' },
              },
              {
                id: 'memory_2',
                type: 'memory',
                label: 'Neighbour memory',
                depth: 1,
                data: { id: 2, importance: 6 },
              },
            ],
            edges: [
              graphEdge('memory_1_entity_9', 'memory_1', 'entity_9', 'entity_memory'),
              graphEdge('entity_9_entity_10', 'entity_9', 'entity_10', 'entity_relationship', {
                relationship_type: 'works_at',
              }),
              graphEdge('memory_1_memory_2', 'memory_1', 'memory_2', 'memory_link'),
            ],
            meta: {
              center_node_id: 'memory_1',
              depth: 2,
              node_types: [],
              max_nodes: 100,
              edge_count: 3,
              truncated: false,
            },
          }),
      },
    ])
    const user = userEvent.setup()
    render(<App />)
    expect(
      await screen.findByRole('heading', { name: 'Graph around memory #1' }),
    ).toBeInTheDocument()
    expect(await screen.findByText(/4 nodes/)).toBeInTheDocument()
    expect(await screen.findByText(/3 edges/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Depth 2' })).toBeInTheDocument()

    await user.click(screen.getByRole('checkbox', { name: 'Show Entity relationship connections' }))

    await waitFor(() => expect(window.location.hash).toContain('hideEdges=entity-relationship'))
    expect(await screen.findByText(/4 nodes/)).toBeInTheDocument()
    expect(await screen.findByText(/2 edges/)).toBeInTheDocument()
    expect(screen.queryByText(/hidden because an endpoint is outside/)).not.toBeInTheDocument()
    expect(
      fetcher.requests.filter((r) => r.url.pathname === '/api/v1/graph/subgraph'),
    ).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'Depth 2' }).getAttribute('href')).toContain(
      'hideEdges=entity-relationship',
    )
    const overviewHref =
      screen.getByRole('link', { name: 'Return to graph' }).getAttribute('href') ?? ''
    expect(overviewHref).toContain('hideEdges=entity-relationship')
    expect(overviewHref).not.toContain('depth=2')
  })

  it('carries the hidden groups into a focused neighbourhood link', async () => {
    window.history.replaceState(null, '', '/#/graph?hideEdges=project-membership&types=entity')
    installFetchStub(shellRoutes())
    const user = userEvent.setup()

    await renderOverview()
    await user.click(await screen.findByRole('button', { name: /Overview entity/ }))

    const focus = await screen.findByRole('link', { name: 'Focus neighbourhood' })
    expect(focus.getAttribute('href')).toContain('hideEdges=project-membership')
  })
})
