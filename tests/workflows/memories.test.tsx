import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import {
  echoPageResponse,
  installFetchStub,
  jsonResponse,
  pagedResponse,
} from '../helpers/fetchStub'
import { memory, project } from '../helpers/synthetic'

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

describe('Memories workflow', () => {
  it('shows the first page of memories and the project filter', async () => {
    window.history.replaceState(null, '', '/#/memories')
    const fetchStub = installFetchStub([
      { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
      {
        match: '/api/v1/auth/info',
        handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
      },
      {
        match: '/api/v1/projects',
        handler: (request) => pagedResponse([project(7, 'Synthetic project')], request, 'projects'),
      },
      {
        match: '/api/v1/memories',
        handler: (request) =>
          echoPageResponse(
            [memory(101, { title: 'Synthetic teal release notes' })],
            request,
            'memories',
            21,
          ),
      },
    ])

    render(<App />)

    expect(
      await screen.findByRole('link', { name: 'Synthetic teal release notes' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Graph canvas' })).toBeInTheDocument()
    expect(
      within(screen.getByRole('complementary', { name: 'Collections dock' })).getByLabelText(
        'Project filter',
      ),
    ).toHaveValue('')
    expect(screen.getByText('21 memories')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refresh memories and detail' })).toBeInTheDocument()
    expect(fetchStub.requests.some((item) => item.url.pathname === '/api/v1/memories')).toBe(true)
  })
})

describe('Memories filtering and pagination', () => {
  it('resets the offset when the project changes and pages with server totals', async () => {
    window.history.replaceState(null, '', '/#/memories?page=2&project=7')
    const memoryRequests: URL[] = []
    const fetchStub = installFetchStub([
      { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
      {
        match: '/api/v1/auth/info',
        handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
      },
      {
        match: '/api/v1/projects',
        handler: (request) =>
          pagedResponse(
            [project(7, 'Alpha project'), project(9, 'Beta project')],
            request,
            'projects',
          ),
      },
      {
        match: '/api/v1/memories',
        handler: (request) => {
          memoryRequests.push(request.url)
          const projectId = request.url.searchParams.get('project_id')
          const offset = Number(request.url.searchParams.get('offset'))
          return jsonResponse({
            memories: [
              memory(offset + Number(projectId ?? 0), {
                title: `Synthetic page memory ${projectId}-${offset}`,
              }),
            ],
            total: 45,
            limit: 20,
            offset,
          })
        },
      },
    ])

    render(<App />)

    expect(await screen.findByText('Synthetic page memory 7-20')).toBeInTheDocument()
    expect(memoryRequests.at(-1)?.searchParams.get('offset')).toBe('20')
    expect(memoryRequests.at(-1)?.searchParams.get('project_id')).toBe('7')
    expect(screen.getByText('Page 2 of 3')).toBeInTheDocument()

    const user = userEvent.setup()
    await user.selectOptions(
      within(screen.getByRole('complementary', { name: 'Collections dock' })).getByLabelText(
        'Project filter',
      ),
      '9',
    )

    expect(await screen.findByText('Synthetic page memory 9-0')).toBeInTheDocument()
    expect(memoryRequests.at(-1)?.searchParams.get('offset')).toBe('0')
    expect(memoryRequests.at(-1)?.searchParams.get('project_id')).toBe('9')
    expect(window.location.hash).toBe('#/graph?project=9&browser=memories')

    await user.click(screen.getByRole('link', { name: 'Next page' }))

    expect(await screen.findByText('Synthetic page memory 9-20')).toBeInTheDocument()
    expect(memoryRequests.at(-1)?.searchParams.get('offset')).toBe('20')
    expect(memoryRequests.at(-1)?.searchParams.get('project_id')).toBe('9')
    expect(window.location.hash).toBe('#/graph?page=2&project=9&browser=memories')
    expect(fetchStub.requests.every((request) => request.method === 'GET')).toBe(true)
  })
})

describe('Route context', () => {
  it('keeps a project with id 1 in the URL on memory and graph links', async () => {
    window.history.replaceState(null, '', '/#/memories?project=1')
    const fetchStub = installFetchStub([
      { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
      {
        match: '/api/v1/auth/info',
        handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
      },
      {
        match: '/api/v1/projects',
        handler: (request) => pagedResponse([project(1, 'First project')], request, 'projects'),
      },
      {
        match: '/api/v1/graph',
        handler: () =>
          jsonResponse({
            nodes: [
              {
                id: 'memory_101',
                type: 'memory',
                label: 'Synthetic project one memory',
                data: { id: 101, importance: 5, project_ids: [1] },
              },
            ],
            edges: [],
            meta: {
              memory_count: 1,
              total_memory_count: 1,
              offset: 0,
              limit: 100,
              has_more: false,
              entity_count: 0,
              project_count: 1,
              document_count: 0,
              code_artifact_count: 0,
              file_count: 0,
              skill_count: 0,
              plan_count: 0,
              task_count: 0,
              edge_count: 0,
            },
          }),
      },
      {
        match: '/api/v1/memories',
        handler: (request) => {
          expect(request.url.searchParams.get('project_id')).toBe('1')
          return jsonResponse({
            memories: [memory(101, { title: 'Synthetic project one memory' })],
            total: 1,
            limit: 20,
            offset: 0,
          })
        },
      },
      {
        match: '/api/v1/memories/101',
        handler: () => jsonResponse(memory(101, { title: 'Synthetic project one memory' })),
      },
    ])

    render(<App />)

    const link = await screen.findByRole('link', { name: 'Synthetic project one memory' })
    expect(link).toHaveAttribute('href', '#/graph?node=memory_101&project=1&browser=memories')
    expect(fetchStub.requests.some((request) => request.method !== 'GET')).toBe(false)

    const user = userEvent.setup()
    await user.click(link)
    const focusLink = await screen.findByRole('link', { name: 'Focus neighbourhood' })
    expect(focusLink.getAttribute('href') ?? '').toContain('node=memory_101')
    expect(focusLink.getAttribute('href') ?? '').toContain('project=1')
  })
})

describe('Application shell', () => {
  it('only exposes the screens included in this delivery', async () => {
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
            memories: [memory(101, { title: 'Synthetic shell memory' })],
            total: 1,
            limit: 20,
            offset: 0,
          }),
      },
    ])

    render(<App />)

    const navigation = await screen.findByRole('navigation', { name: 'Main navigation' })
    for (const label of ['Memories', 'Projects', 'Plans']) {
      expect(
        within(navigation).getByRole('button', { name: `Toggle ${label} panel` }),
      ).toBeInTheDocument()
    }
    expect(within(navigation).queryByRole('link', { name: 'Graph' })).not.toBeInTheDocument()
    expect(
      within(navigation).queryByRole('button', { name: 'Toggle Sessions panel' }),
    ).not.toBeInTheDocument()
    expect(within(navigation).queryByRole('link', { name: 'Login' })).not.toBeInTheDocument()
  })
})
