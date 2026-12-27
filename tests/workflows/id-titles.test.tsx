import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import {
  ACCESS_DENIED_EVENT,
  resolveCodeArtifactTitles,
  resolveDocumentTitles,
  resolveFileTitles,
  resolveMemoryTitles,
  resolveTaskTitles,
} from '../../src/api/client'
import IdTitleList from '../../src/components/IdTitleList'
import { cachedIdTitles, clearIdTitleCache, resolveIdTitles } from '../../src/lib/idTitles'
import { codeHref, documentsHref, filesHref, memoriesHref } from '../../src/router'
import {
  deferred,
  installFetchStub,
  jsonResponse,
  pagedResponse,
  type StubRequest,
} from '../helpers/fetchStub'
import { memory, project } from '../helpers/synthetic'

const connectionRoutes = [
  { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
  {
    match: '/api/v1/auth/info',
    handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
  },
  {
    match: '/api/v1/projects',
    handler: (request: StubRequest) =>
      pagedResponse([project(7, 'Synthetic project')], request, 'projects'),
  },
]

function titlesFromRequest(idsParam: string | null, prefix: string) {
  return (idsParam ?? '')
    .split(',')
    .filter(Boolean)
    .map((part) => {
      const id = Number(part)
      return { id, title: `${prefix} title ${id}` }
    })
}

function memoryDetailRoutes(options: {
  linkedIds: number[]
  resolve: (request: { url: URL }) => Response | Promise<Response>
}) {
  const detail = memory(101, {
    title: 'Synthetic source memory',
    linked_memory_ids: options.linkedIds,
  })
  return [
    ...connectionRoutes,
    { match: '/api/v1/memories/resolve', handler: options.resolve },
    {
      match: '/api/v1/memories',
      handler: () => jsonResponse({ memories: [memory(101)], total: 1, limit: 20, offset: 0 }),
    },
    {
      match: /^\/api\/v1\/memories\/\d+$/,
      handler: () => jsonResponse(detail),
    },
  ]
}

function resolveRequests(requests: { url: URL }[]) {
  return requests.filter((request) => request.url.pathname === '/api/v1/memories/resolve')
}

function resolveRequestsFor(requests: { url: URL }[], pathname: string) {
  return requests.filter((request) => request.url.pathname === pathname)
}

function resolveIdsByPath(requests: { url: URL }[]) {
  return Object.fromEntries(
    requests
      .filter((request) => request.url.pathname.endsWith('/resolve'))
      .map((request) => [request.url.pathname, request.url.searchParams.get('ids')]),
  )
}

describe('id title resolve contract', () => {
  beforeEach(() => {
    clearIdTitleCache()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('requests memory titles in one call with ids in the order sent', async () => {
    const fetcher = installFetchStub([
      {
        match: '/api/v1/memories/resolve',
        handler: (request) =>
          jsonResponse({
            memories: titlesFromRequest(request.url.searchParams.get('ids'), 'Memory'),
          }),
      },
    ])

    const response = await resolveMemoryTitles([4, 1])

    expect(fetcher.requests).toHaveLength(1)
    expect(fetcher.requests[0]?.url.pathname).toBe('/api/v1/memories/resolve')
    expect(fetcher.requests[0]?.url.searchParams.get('ids')).toBe('4,1')
    expect(response).toEqual({
      memories: [
        { id: 4, title: 'Memory title 4' },
        { id: 1, title: 'Memory title 1' },
      ],
    })
  })

  it('requests task titles in one call with ids in the order sent', async () => {
    const fetcher = installFetchStub([
      {
        match: '/api/v1/tasks/resolve',
        handler: (request) =>
          jsonResponse({
            tasks: titlesFromRequest(request.url.searchParams.get('ids'), 'Task'),
          }),
      },
    ])

    const response = await resolveTaskTitles([7, 1])

    expect(fetcher.requests).toHaveLength(1)
    expect(fetcher.requests[0]?.url.pathname).toBe('/api/v1/tasks/resolve')
    expect(fetcher.requests[0]?.url.searchParams.get('ids')).toBe('7,1')
    expect(response).toEqual({
      tasks: [
        { id: 7, title: 'Task title 7' },
        { id: 1, title: 'Task title 1' },
      ],
    })
  })

  it('requests document titles in one call with ids in the order sent', async () => {
    const fetcher = installFetchStub([
      {
        match: '/api/v1/documents/resolve',
        handler: (request) =>
          jsonResponse({
            documents: titlesFromRequest(request.url.searchParams.get('ids'), 'Document'),
          }),
      },
    ])

    const response = await resolveDocumentTitles([73, 71])

    expect(fetcher.requests).toHaveLength(1)
    expect(fetcher.requests[0]?.url.pathname).toBe('/api/v1/documents/resolve')
    expect(fetcher.requests[0]?.url.searchParams.get('ids')).toBe('73,71')
    expect(response).toEqual({
      documents: [
        { id: 73, title: 'Document title 73' },
        { id: 71, title: 'Document title 71' },
      ],
    })
  })

  it('requests file titles in one call with ids in the order sent', async () => {
    const fetcher = installFetchStub([
      {
        match: '/api/v1/files/resolve',
        handler: (request) =>
          jsonResponse({
            files: titlesFromRequest(request.url.searchParams.get('ids'), 'File'),
          }),
      },
    ])

    const response = await resolveFileTitles([75, 71])

    expect(fetcher.requests).toHaveLength(1)
    expect(fetcher.requests[0]?.url.pathname).toBe('/api/v1/files/resolve')
    expect(fetcher.requests[0]?.url.searchParams.get('ids')).toBe('75,71')
    expect(response).toEqual({
      files: [
        { id: 75, title: 'File title 75' },
        { id: 71, title: 'File title 71' },
      ],
    })
  })

  it('requests code artifact titles in one call with ids in the order sent', async () => {
    const fetcher = installFetchStub([
      {
        match: '/api/v1/code-artifacts/resolve',
        handler: (request) =>
          jsonResponse({
            code_artifacts: titlesFromRequest(request.url.searchParams.get('ids'), 'Code artifact'),
          }),
      },
    ])

    const response = await resolveCodeArtifactTitles([74, 71])

    expect(fetcher.requests).toHaveLength(1)
    expect(fetcher.requests[0]?.url.pathname).toBe('/api/v1/code-artifacts/resolve')
    expect(fetcher.requests[0]?.url.searchParams.get('ids')).toBe('74,71')
    expect(response).toEqual({
      code_artifacts: [
        { id: 74, title: 'Code artifact title 74' },
        { id: 71, title: 'Code artifact title 71' },
      ],
    })
  })

  it('sends no request for an empty id set', async () => {
    const fetcher = installFetchStub([
      {
        match: '/api/v1/memories/resolve',
        handler: () => jsonResponse({ memories: [] }),
      },
    ])

    const titles = await resolveIdTitles('memory', [])

    expect(titles.size).toBe(0)
    expect(fetcher.requests).toHaveLength(0)
  })

  it('chunks more than 100 ids into batches of at most 100', async () => {
    const ids = Array.from({ length: 150 }, (_, index) => index + 1)
    const fetcher = installFetchStub([
      {
        match: '/api/v1/memories/resolve',
        handler: (request) =>
          jsonResponse({
            memories: titlesFromRequest(request.url.searchParams.get('ids'), 'Memory'),
          }),
      },
    ])

    const titles = await resolveIdTitles('memory', ids)

    expect(titles.size).toBe(150)
    expect(fetcher.requests).toHaveLength(2)
    expect(fetcher.requests[0]?.url.searchParams.get('ids')?.split(',')).toHaveLength(100)
    expect(fetcher.requests[1]?.url.searchParams.get('ids')?.split(',')).toHaveLength(50)
  })

  it('degrades to an empty result when the endpoint refuses the request', async () => {
    installFetchStub([
      {
        match: '/api/v1/memories/resolve',
        handler: () => jsonResponse({ error: 'Access denied' }, 403),
      },
    ])

    const titles = await resolveIdTitles('memory', [102, 103])

    expect(titles.size).toBe(0)
  })

  it('renders linked memory titles as links from one batched request', async () => {
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
    const fetcher = installFetchStub(
      memoryDetailRoutes({
        linkedIds: [102, 103],
        resolve: (request) =>
          jsonResponse({
            memories: titlesFromRequest(request.url.searchParams.get('ids'), 'Linked memory'),
          }),
      }),
    )

    render(<App />)

    const first = await screen.findByRole('link', { name: 'Linked memory title 102' })
    expect(first).toHaveAttribute('href', '#/graph?node=memory_102&browser=memories')
    expect(screen.getByRole('link', { name: 'Linked memory title 103' })).toHaveAttribute(
      'href',
      '#/graph?node=memory_103&browser=memories',
    )

    const resolves = resolveRequests(fetcher.requests)
    expect(resolves).toHaveLength(1)
    expect(resolves[0]?.url.searchParams.get('ids')).toBe('102,103')
    expect(
      fetcher.requests.filter(
        (request) =>
          request.url.pathname === '/api/v1/memories/102' ||
          request.url.pathname === '/api/v1/memories/103',
      ),
    ).toHaveLength(0)
    expect(screen.queryByText('102, 103')).not.toBeInTheDocument()
  })

  it('resolves 130 linked ids with 83 unique targets in one request', async () => {
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
    const uniqueIds = Array.from({ length: 83 }, (_, index) => 200 + index)
    const linkedIds = Array.from({ length: 130 }, (_, index) => uniqueIds[index % 83] ?? 200)
    const fetcher = installFetchStub(
      memoryDetailRoutes({
        linkedIds,
        resolve: (request) =>
          jsonResponse({
            memories: titlesFromRequest(request.url.searchParams.get('ids'), 'Linked memory'),
          }),
      }),
    )

    render(<App />)

    await screen.findAllByRole('link', { name: 'Linked memory title 200' })

    const resolves = resolveRequests(fetcher.requests)
    expect(resolves).toHaveLength(1)
    expect(resolves[0]?.url.searchParams.get('ids')?.split(',')).toHaveLength(83)
    expect(resolves[0]?.url.searchParams.get('ids')).toBe(uniqueIds.join(','))
    const visibleTitleLinks = () =>
      screen
        .getAllByRole('link')
        .filter((link) =>
          /^#\/graph\?node=memory_\d+&browser=memories$/.test(link.getAttribute('href') ?? ''),
        )
        .filter(
          (link) =>
            (link.getAttribute('href') ?? '') !== '#/graph?node=memory_101&browser=memories',
        )
    // Only the first eight chips render until the remainder is revealed.
    expect(visibleTitleLinks()).toHaveLength(8)
    const expand = screen.getByRole('button', { name: '+122 more' })
    expect(expand).toHaveAttribute('aria-expanded', 'false')
    await userEvent.setup().click(expand)
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    expect(visibleTitleLinks()).toHaveLength(130)
  })

  it('keeps an omitted id as a plain id beside resolved titles', async () => {
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
    installFetchStub(
      memoryDetailRoutes({
        linkedIds: [102, 999],
        resolve: () => jsonResponse({ memories: [{ id: 102, title: 'Linked memory title 102' }] }),
      }),
    )

    render(<App />)

    expect(await screen.findByRole('link', { name: 'Linked memory title 102' })).toBeInTheDocument()
    const unresolved = screen.getByText('999')
    expect(unresolved.tagName).toBe('SPAN')
    expect(unresolved.classList.contains('chip')).toBe(true)
    expect(unresolved).not.toHaveAttribute('href')
    expect(unresolved.closest('a')).toBeNull()
    expect(screen.queryByRole('link', { name: /999/ })).not.toBeInTheDocument()
  })

  it('renders the raw ids with no error when the server has no resolve endpoint', async () => {
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const fetcher = installFetchStub(
      memoryDetailRoutes({
        linkedIds: [102, 103],
        resolve: () => jsonResponse({ error: 'memory_id must be an integer' }, 400),
      }),
    )

    render(<App />)

    const firstChip = await screen.findByText('102')
    const secondChip = screen.getByText('103')
    for (const chip of [firstChip, secondChip]) {
      expect(chip.tagName).toBe('SPAN')
      expect(chip.classList.contains('chip')).toBe(true)
      expect(chip).not.toHaveAttribute('href')
    }
    expect(screen.queryByText('102, 103')).not.toBeInTheDocument()
    expect(
      within(await screen.findByRole('complementary', { name: 'Collections dock' })).queryByRole(
        'alert',
      ),
    ).not.toBeInTheDocument()
    expect(screen.queryByText(/Loading memory detail/)).not.toBeInTheDocument()
    // The raw-id chips render before the resolve fires: the batched request
    // is queued from a passive effect, so wait for it instead of asserting
    // the count at first paint.
    await waitFor(() => {
      expect(resolveRequests(fetcher.requests)).toHaveLength(1)
    })
    expect(screen.queryByText('102, 103')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText(/Loading memory detail/)).not.toBeInTheDocument()
    expect(consoleError).not.toHaveBeenCalled()
  })

  it('renders skill association titles for every type as links, one resolve request per group', async () => {
    window.history.replaceState(null, '', '/#/graph?node=skill_76&browser=skills')
    const fetcher = installFetchStub([
      ...connectionRoutes,
      {
        match: '/.well-known',
        handler: () =>
          jsonResponse({
            schema_version: 1,
            capabilities: { planning: true, skills: true, files: true, activity_stream: false },
          }),
      },
      {
        match: '/api/v1/memories/resolve',
        handler: (request) =>
          jsonResponse({
            memories: titlesFromRequest(request.url.searchParams.get('ids'), 'Linked memory'),
          }),
      },
      {
        match: '/api/v1/documents/resolve',
        handler: (request) =>
          jsonResponse({
            documents: titlesFromRequest(request.url.searchParams.get('ids'), 'Document'),
          }),
      },
      {
        match: '/api/v1/files/resolve',
        handler: (request) =>
          jsonResponse({
            files: titlesFromRequest(request.url.searchParams.get('ids'), 'File'),
          }),
      },
      {
        match: '/api/v1/code-artifacts/resolve',
        handler: (request) =>
          jsonResponse({
            code_artifacts: titlesFromRequest(request.url.searchParams.get('ids'), 'Code artifact'),
          }),
      },
      {
        match: '/api/v1/skills',
        handler: (request) => pagedResponse([], request, 'skills'),
      },
      {
        match: '/api/v1/skills/76',
        handler: () =>
          jsonResponse({
            id: 76,
            name: 'Synthetic skill',
            description: 'Synthetic skill description.',
            content: 'Do the synthetic steps.',
            importance: 8,
            tags: [],
            project_id: 7,
          }),
      },
      {
        match: '/api/v1/skills/76/links',
        handler: () =>
          jsonResponse({
            memory_ids: [901, 902],
            file_ids: [75],
            code_artifact_ids: [74],
            document_ids: [73],
          }),
      },
    ])

    render(<App />)

    const first = await screen.findByRole('link', { name: 'Linked memory title 901' })
    expect(first).toHaveAttribute('href', '#/graph?node=memory_901&browser=memories')
    expect(screen.getByRole('link', { name: 'Linked memory title 902' })).toHaveAttribute(
      'href',
      '#/graph?node=memory_902&browser=memories',
    )
    expect(await screen.findByRole('link', { name: 'File title 75' })).toHaveAttribute(
      'href',
      '#/graph?node=file_75&browser=files',
    )
    expect(await screen.findByRole('link', { name: 'Code artifact title 74' })).toHaveAttribute(
      'href',
      '#/graph?node=code_artifact_74&browser=code',
    )
    expect(await screen.findByRole('link', { name: 'Document title 73' })).toHaveAttribute(
      'href',
      '#/graph?node=document_73&browser=documents',
    )
    // Exactly one resolve request per group, each on its own path with
    // only that group's ids, so a swapped path or response key fails here.
    expect(
      fetcher.requests.filter((request) => request.url.pathname.endsWith('/resolve')),
    ).toHaveLength(4)
    expect(resolveIdsByPath(fetcher.requests)).toEqual({
      '/api/v1/memories/resolve': '901,902',
      '/api/v1/files/resolve': '75',
      '/api/v1/code-artifacts/resolve': '74',
      '/api/v1/documents/resolve': '73',
    })
    expect(
      fetcher.requests.filter((request) =>
        [
          '/api/v1/memories/901',
          '/api/v1/memories/902',
          '/api/v1/files/75',
          '/api/v1/code-artifacts/74',
          '/api/v1/documents/73',
        ].includes(request.url.pathname),
      ),
    ).toHaveLength(0)
  })

  it('resolves document, file and code-artifact titles through their own endpoints', async () => {
    const fetcher = installFetchStub([
      {
        match: '/api/v1/documents/resolve',
        handler: (request) =>
          jsonResponse({
            documents: titlesFromRequest(request.url.searchParams.get('ids'), 'Document'),
          }),
      },
      {
        match: '/api/v1/files/resolve',
        handler: (request) =>
          jsonResponse({
            files: titlesFromRequest(request.url.searchParams.get('ids'), 'File'),
          }),
      },
      {
        match: '/api/v1/code-artifacts/resolve',
        handler: (request) =>
          jsonResponse({
            code_artifacts: titlesFromRequest(request.url.searchParams.get('ids'), 'Code artifact'),
          }),
      },
    ])

    for (const [kind, ids, prefix] of [
      ['document', [731, 732], 'Document'],
      ['file', [751, 752], 'File'],
      ['codeArtifact', [741, 742], 'Code artifact'],
    ] as const) {
      const titles = await resolveIdTitles(kind, ids)
      expect(titles.get(ids[0] ?? 0)).toBe(`${prefix} title ${ids[0]}`)
      expect(titles.get(ids[1] ?? 0)).toBe(`${prefix} title ${ids[1]}`)
      expect(cachedIdTitles(kind, ids).size).toBe(0)
      // No session cache: a second ask re-resolves with a new request, so a
      // rename elsewhere is picked up instead of stranding the old title.
      expect((await resolveIdTitles(kind, ids)).size).toBe(2)
    }
    // One request per kind, each on its own path with only that kind's
    // ids in the order sent, so a swapped path or response key fails here.
    expect(resolveIdsByPath(fetcher.requests)).toEqual({
      '/api/v1/documents/resolve': '731,732',
      '/api/v1/files/resolve': '751,752',
      '/api/v1/code-artifacts/resolve': '741,742',
    })
    expect(fetcher.requests).toHaveLength(6)
  })

  it('renders linked files, code artifacts and documents as title links with zero full-record fetches', async () => {
    window.history.replaceState(null, '', '/#/graph?node=skill_76&browser=skills')
    const fetcher = installFetchStub([
      ...connectionRoutes,
      {
        match: '/.well-known',
        handler: () =>
          jsonResponse({
            schema_version: 1,
            capabilities: { planning: true, skills: true, files: true, activity_stream: false },
          }),
      },
      {
        match: '/api/v1/memories/resolve',
        handler: (request) =>
          jsonResponse({
            memories: titlesFromRequest(request.url.searchParams.get('ids'), 'Linked memory'),
          }),
      },
      {
        match: '/api/v1/documents/resolve',
        handler: (request) =>
          jsonResponse({
            documents: titlesFromRequest(request.url.searchParams.get('ids'), 'Document'),
          }),
      },
      {
        match: '/api/v1/files/resolve',
        handler: (request) =>
          jsonResponse({
            files: titlesFromRequest(request.url.searchParams.get('ids'), 'File'),
          }),
      },
      {
        match: '/api/v1/code-artifacts/resolve',
        handler: (request) =>
          jsonResponse({
            code_artifacts: titlesFromRequest(request.url.searchParams.get('ids'), 'Code artifact'),
          }),
      },
      {
        match: '/api/v1/skills',
        handler: (request) => pagedResponse([], request, 'skills'),
      },
      {
        match: '/api/v1/skills/76',
        handler: () =>
          jsonResponse({
            id: 76,
            name: 'Synthetic skill',
            description: 'Synthetic skill description.',
            content: 'Do the synthetic steps.',
            importance: 8,
            tags: [],
            project_id: 7,
          }),
      },
      {
        match: '/api/v1/skills/76/links',
        handler: () =>
          jsonResponse({
            memory_ids: [901, 902],
            file_ids: [751, 752],
            code_artifact_ids: [741, 742],
            document_ids: [731, 732],
          }),
      },
    ])

    render(<App />)

    const first = await screen.findByRole('link', { name: 'Linked memory title 901' })
    expect(first).toHaveAttribute('href', '#/graph?node=memory_901&browser=memories')
    expect(screen.getByRole('link', { name: 'Linked memory title 902' })).toHaveAttribute(
      'href',
      '#/graph?node=memory_902&browser=memories',
    )
    expect(screen.getByText('Linked files')).toBeInTheDocument()
    expect(screen.getByText('Linked code artifacts')).toBeInTheDocument()
    expect(screen.getByText('Linked documents')).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: 'File title 751' })).toHaveAttribute(
      'href',
      '#/graph?node=file_751&browser=files',
    )
    expect(screen.getByRole('link', { name: 'File title 752' })).toHaveAttribute(
      'href',
      '#/graph?node=file_752&browser=files',
    )
    expect(await screen.findByRole('link', { name: 'Code artifact title 741' })).toHaveAttribute(
      'href',
      '#/graph?node=code_artifact_741&browser=code',
    )
    expect(screen.getByRole('link', { name: 'Code artifact title 742' })).toHaveAttribute(
      'href',
      '#/graph?node=code_artifact_742&browser=code',
    )
    expect(await screen.findByRole('link', { name: 'Document title 731' })).toHaveAttribute(
      'href',
      '#/graph?node=document_731&browser=documents',
    )
    expect(screen.getByRole('link', { name: 'Document title 732' })).toHaveAttribute(
      'href',
      '#/graph?node=document_732&browser=documents',
    )
    expect(screen.queryByText('751, 752')).not.toBeInTheDocument()
    expect(screen.queryByText('741, 742')).not.toBeInTheDocument()
    expect(screen.queryByText('731, 732')).not.toBeInTheDocument()

    // At most one resolve request per group for the whole visible set,
    // each on its own path with only that group's ids in request order.
    expect(resolveRequests(fetcher.requests)).toHaveLength(1)
    expect(
      fetcher.requests.filter((request) => request.url.pathname.endsWith('/resolve')),
    ).toHaveLength(4)
    expect(resolveIdsByPath(fetcher.requests)).toEqual({
      '/api/v1/memories/resolve': '901,902',
      '/api/v1/files/resolve': '751,752',
      '/api/v1/code-artifacts/resolve': '741,742',
      '/api/v1/documents/resolve': '731,732',
    })
    // Titles came from resolve alone: zero full-record fetches.
    expect(
      fetcher.requests.filter((request) =>
        [
          '/api/v1/memories/901',
          '/api/v1/memories/902',
          '/api/v1/files/751',
          '/api/v1/files/752',
          '/api/v1/code-artifacts/741',
          '/api/v1/code-artifacts/742',
          '/api/v1/documents/731',
          '/api/v1/documents/732',
        ].includes(request.url.pathname),
      ),
    ).toHaveLength(0)
  })

  it('degrades documents to plain ids for the session when an older server rejects the resolve path with a bad request', async () => {
    window.history.replaceState(null, '', '/#/graph?node=skill_76&browser=skills')
    const fetcher = installFetchStub([
      ...connectionRoutes,
      {
        match: '/.well-known',
        handler: () =>
          jsonResponse({
            schema_version: 1,
            capabilities: { planning: true, skills: true, files: true, activity_stream: false },
          }),
      },
      {
        match: '/api/v1/memories/resolve',
        handler: (request) =>
          jsonResponse({
            memories: titlesFromRequest(request.url.searchParams.get('ids'), 'Linked memory'),
          }),
      },
      {
        match: '/api/v1/documents/resolve',
        handler: () =>
          jsonResponse(
            {
              error: [
                {
                  loc: ['path', 'document_id'],
                  msg: 'Input should be a valid integer',
                  type: 'int_parsing',
                },
              ],
            },
            400,
          ),
      },
      {
        match: '/api/v1/files/resolve',
        handler: (request) =>
          jsonResponse({
            files: titlesFromRequest(request.url.searchParams.get('ids'), 'File'),
          }),
      },
      {
        match: '/api/v1/code-artifacts/resolve',
        handler: (request) =>
          jsonResponse({
            code_artifacts: titlesFromRequest(request.url.searchParams.get('ids'), 'Code artifact'),
          }),
      },
      {
        match: '/api/v1/skills',
        handler: (request) => pagedResponse([], request, 'skills'),
      },
      {
        match: '/api/v1/skills/76',
        handler: () =>
          jsonResponse({
            id: 76,
            name: 'Synthetic skill',
            description: 'Synthetic skill description.',
            content: 'Do the synthetic steps.',
            importance: 8,
            tags: [],
            project_id: 7,
          }),
      },
      {
        match: '/api/v1/skills/76/links',
        handler: () =>
          jsonResponse({
            memory_ids: [901],
            file_ids: [751],
            code_artifact_ids: [741],
            document_ids: [731, 732],
          }),
      },
    ])

    const firstRender = render(<App />)

    // The other groups still title and link; documents fall back to ids.
    expect(await screen.findByRole('link', { name: 'Linked memory title 901' })).toHaveAttribute(
      'href',
      '#/graph?node=memory_901&browser=memories',
    )
    expect(await screen.findByRole('link', { name: 'File title 751' })).toHaveAttribute(
      'href',
      '#/graph?node=file_751&browser=files',
    )
    expect(await screen.findByRole('link', { name: 'Code artifact title 741' })).toHaveAttribute(
      'href',
      '#/graph?node=code_artifact_741&browser=code',
    )
    await waitFor(() => {
      expect(resolveRequestsFor(fetcher.requests, '/api/v1/documents/resolve')).toHaveLength(1)
    })
    for (const id of ['731', '732']) {
      const chip = screen.getByText(id)
      expect(chip.tagName).toBe('SPAN')
      expect(chip.classList.contains('chip')).toBe(true)
      expect(chip).not.toHaveAttribute('href')
    }
    expect(screen.queryByText('731, 732')).not.toBeInTheDocument()
    expect(
      document.querySelector('a[href="#/graph?node=document_731&browser=documents"]'),
    ).toBeNull()
    expect(
      document.querySelector('a[href="#/graph?node=document_732&browser=documents"]'),
    ).toBeNull()
    expect(
      within(await screen.findByRole('complementary', { name: 'Collections dock' })).queryByRole(
        'alert',
      ),
    ).not.toBeInTheDocument()
    expect(
      fetcher.requests.filter((request) => request.url.pathname.endsWith('/resolve')),
    ).toHaveLength(4)

    // Screen change: remounting the same skill screen must not retry the
    // document lookup. The ids were never cached, so only the session
    // unavailable memory for that kind can prevent the retry.
    firstRender.unmount()
    render(<App />)
    expect(await screen.findByRole('link', { name: 'File title 751' })).toBeInTheDocument()
    for (const id of ['731', '732']) {
      const chip = screen.getByText(id)
      expect(chip.tagName).toBe('SPAN')
      expect(chip.classList.contains('chip')).toBe(true)
      expect(chip).not.toHaveAttribute('href')
    }
    expect(screen.queryByText('731, 732')).not.toBeInTheDocument()
    await waitFor(() => {
      expect(resolveRequestsFor(fetcher.requests, '/api/v1/documents/resolve')).toHaveLength(1)
    })
    expect((await resolveIdTitles('document', [731, 732])).size).toBe(0)
    expect(resolveRequestsFor(fetcher.requests, '/api/v1/documents/resolve')).toHaveLength(1)
  })

  it('dedupes concurrent components asking for the same ids in flight, then re-resolves after', async () => {
    const gate = deferred<Response>()
    const fetcher = installFetchStub([
      {
        match: '/api/v1/memories/resolve',
        handler: async () => {
          await gate.promise
          return jsonResponse({
            memories: [
              { id: 301, title: 'Memory title 301' },
              { id: 302, title: 'Memory title 302' },
              { id: 303, title: 'Memory title 303' },
            ],
          })
        },
      },
    ])

    const hrefForId = (id: number) => memoriesHref({ memoryId: id })
    const firstRender = render(
      <>
        <IdTitleList kind="memory" ids={[301, 302]} hrefForId={hrefForId} />
        <IdTitleList kind="memory" ids={[302, 303]} hrefForId={hrefForId} />
      </>,
    )

    await waitFor(() => {
      expect(
        fetcher.requests.filter((request) => request.url.pathname === '/api/v1/memories/resolve'),
      ).toHaveLength(1)
    })

    gate.resolve(
      jsonResponse({
        memories: [
          { id: 301, title: 'Memory title 301' },
          { id: 302, title: 'Memory title 302' },
          { id: 303, title: 'Memory title 303' },
        ],
      }),
    )

    expect(await screen.findAllByRole('link', { name: 'Memory title 302' })).toHaveLength(2)
    firstRender.unmount()

    render(<IdTitleList kind="memory" ids={[301]} hrefForId={hrefForId} />)
    expect(await screen.findByRole('link', { name: 'Memory title 301' })).toBeInTheDocument()
    await waitFor(() => {
      expect(
        fetcher.requests.filter((request) => request.url.pathname === '/api/v1/memories/resolve'),
      ).toHaveLength(2)
    })
  })

  it('renders one chip per id for each of the four kinds', async () => {
    installFetchStub([
      {
        match: '/api/v1/memories/resolve',
        handler: (request) =>
          jsonResponse({
            memories: titlesFromRequest(request.url.searchParams.get('ids'), 'Memory'),
          }),
      },
      {
        match: '/api/v1/documents/resolve',
        handler: (request) =>
          jsonResponse({
            documents: titlesFromRequest(request.url.searchParams.get('ids'), 'Document'),
          }),
      },
      {
        match: '/api/v1/files/resolve',
        handler: (request) =>
          jsonResponse({
            files: titlesFromRequest(request.url.searchParams.get('ids'), 'File'),
          }),
      },
      {
        match: '/api/v1/code-artifacts/resolve',
        handler: (request) =>
          jsonResponse({
            code_artifacts: titlesFromRequest(request.url.searchParams.get('ids'), 'Code artifact'),
          }),
      },
    ])

    render(
      <>
        <IdTitleList
          kind="memory"
          ids={[401, 402]}
          hrefForId={(id) => memoriesHref({ memoryId: id })}
        />
        <IdTitleList
          kind="document"
          ids={[411, 412]}
          hrefForId={(id) => documentsHref({ documentId: id })}
        />
        <IdTitleList kind="file" ids={[421, 422]} hrefForId={(id) => filesHref({ fileId: id })} />
        <IdTitleList
          kind="codeArtifact"
          ids={[431, 432]}
          hrefForId={(id) => codeHref({ artifactId: id })}
        />
      </>,
    )

    const expected: Array<[string, string]> = [
      ['Memory title 401', '#/graph?node=memory_401&browser=memories'],
      ['Memory title 402', '#/graph?node=memory_402&browser=memories'],
      ['Document title 411', '#/graph?node=document_411&browser=documents'],
      ['Document title 412', '#/graph?node=document_412&browser=documents'],
      ['File title 421', '#/graph?node=file_421&browser=files'],
      ['File title 422', '#/graph?node=file_422&browser=files'],
      ['Code artifact title 431', '#/graph?node=code_artifact_431&browser=code'],
      ['Code artifact title 432', '#/graph?node=code_artifact_432&browser=code'],
    ]
    for (const [name, href] of expected) {
      const chip = await screen.findByRole('link', { name })
      expect(chip).toHaveAttribute('href', href)
      expect(chip.classList.contains('chip')).toBe(true)
    }
    expect(document.querySelectorAll('.chip')).toHaveLength(8)
    expect(document.querySelectorAll('ul > li')).toHaveLength(8)
  })

  it('renders an unresolved id as a chip with no href', async () => {
    installFetchStub([
      {
        match: '/api/v1/memories/resolve',
        handler: () => jsonResponse({ memories: [{ id: 501, title: 'Memory title 501' }] }),
      },
    ])

    render(
      <IdTitleList
        kind="memory"
        ids={[501, 999]}
        hrefForId={(id) => memoriesHref({ memoryId: id })}
      />,
    )

    expect(await screen.findByRole('link', { name: 'Memory title 501' })).toBeInTheDocument()
    const unresolved = screen.getByText('999')
    expect(unresolved.tagName).toBe('SPAN')
    expect(unresolved.classList.contains('chip')).toBe(true)
    expect(unresolved.classList.contains('bg-canvas')).toBe(true)
    expect(unresolved.classList.contains('text-muted')).toBe(true)
    expect(unresolved).not.toHaveAttribute('href')
    expect(unresolved.closest('a')).toBeNull()
    expect(screen.queryByRole('link', { name: '999' })).not.toBeInTheDocument()
  })

  it('renders the full title as chip text and carries it in the title attribute', async () => {
    const linkedTitle =
      'A long, comma-heavy title, with several clauses that would run on as prose, for record 601'
    const unlinkedTitle =
      'Another long, comma-heavy title, with several clauses that would run on as prose, for record 602'
    installFetchStub([
      {
        match: '/api/v1/memories/resolve',
        handler: () =>
          jsonResponse({
            memories: [
              { id: 601, title: linkedTitle },
              { id: 602, title: unlinkedTitle },
            ],
          }),
      },
    ])

    render(
      <IdTitleList
        kind="memory"
        ids={[601, 602]}
        hrefForId={(id) => (id === 601 ? memoriesHref({ memoryId: id }) : null)}
      />,
    )

    const linked = await screen.findByRole('link', { name: linkedTitle })
    expect(linked.textContent).toContain(linkedTitle)
    expect(linked.textContent).toContain('#601')
    expect(linked).toHaveAttribute('title', linkedTitle)
    const unlinked = screen.getByText(unlinkedTitle)
    expect(unlinked.tagName).toBe('SPAN')
    expect(unlinked.textContent).toContain(unlinkedTitle)
    expect(unlinked.textContent).toContain('#602')
    expect(unlinked).toHaveAttribute('title', unlinkedTitle)
    expect(unlinked).not.toHaveAttribute('href')
  })

  it('caps visible chips at eight, shows the remainder, and reveals the rest on click', async () => {
    installFetchStub([
      {
        match: '/api/v1/memories/resolve',
        handler: (request) =>
          jsonResponse({
            memories: titlesFromRequest(request.url.searchParams.get('ids'), 'Memory'),
          }),
      },
    ])
    const ids = Array.from({ length: 10 }, (_, index) => 701 + index)

    render(
      <IdTitleList kind="memory" ids={ids} hrefForId={(id) => memoriesHref({ memoryId: id })} />,
    )

    expect(await screen.findByRole('link', { name: 'Memory title 701' })).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /^Memory title / })).toHaveLength(8)
    expect(document.querySelectorAll('.chip')).toHaveLength(8)
    expect(screen.queryByRole('link', { name: 'Memory title 709' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Memory title 710' })).not.toBeInTheDocument()
    const expand = screen.getByRole('button', { name: '+2 more' })
    expect(expand).toHaveAttribute('aria-expanded', 'false')
    expect(expand.classList.contains('text-[11px]')).toBe(true)
    expect(expand.classList.contains('text-muted')).toBe(true)
    expect(expand.classList.contains('hover:underline')).toBe(true)

    await userEvent.setup().click(expand)

    expect(screen.getAllByRole('link', { name: /^Memory title / })).toHaveLength(10)
    expect(document.querySelectorAll('.chip')).toHaveLength(10)
    expect(screen.getByRole('link', { name: 'Memory title 709' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Memory title 710' })).toBeInTheDocument()
    const collapse = screen.getByRole('button', { name: 'Show less' })
    expect(collapse).toHaveAttribute('aria-expanded', 'true')

    await userEvent.setup().click(collapse)
    expect(screen.getAllByRole('link', { name: /^Memory title / })).toHaveLength(8)
    expect(screen.getByRole('button', { name: '+2 more' })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
  })

  it('uses the house chip class and never rounded-full for rendered titles', async () => {
    installFetchStub([
      {
        match: '/api/v1/memories/resolve',
        handler: () =>
          jsonResponse({
            memories: [
              { id: 801, title: 'Linked chip title 801' },
              { id: 802, title: 'Unlinked chip title 802' },
            ],
          }),
      },
    ])

    render(
      <IdTitleList
        kind="memory"
        ids={[801, 802, 803]}
        hrefForId={(id) => (id === 801 ? memoriesHref({ memoryId: id }) : null)}
      />,
    )

    expect(await screen.findByRole('link', { name: 'Linked chip title 801' })).toBeInTheDocument()
    const chips = Array.from(document.querySelectorAll('.chip'))
    expect(chips).toHaveLength(3)
    for (const chip of chips) {
      expect(chip.classList.contains('chip')).toBe(true)
      expect(chip.classList.contains('rounded-full')).toBe(false)
      expect(chip.className).not.toContain('rounded-full')
      expect(chip.classList.contains('truncate')).toBe(false)
      expect(chip.className).not.toContain('truncate')
      expect(chip.className).not.toContain('max-w-')
    }
    const list = document.querySelector('ul')
    expect(list?.className).toBe('flex flex-wrap gap-1.5')
    for (const item of Array.from(document.querySelectorAll('ul > li'))) {
      expect(item.className).toBe('min-w-0')
    }
  })

  it('renders the empty label and no chip list when there are no ids', () => {
    render(<IdTitleList kind="memory" ids={[]} emptyLabel="No linked records" />)

    expect(screen.getByText('No linked records')).toBeInTheDocument()
    expect(document.querySelector('ul')).toBeNull()
    expect(document.querySelectorAll('.chip')).toHaveLength(0)
  })
})

describe('id title guards', () => {
  beforeEach(() => {
    clearIdTitleCache()
  })

  it('does not raise access-denied when a resolve call is refused', async () => {
    const denied = vi.fn()
    window.addEventListener(ACCESS_DENIED_EVENT, denied)
    installFetchStub([
      {
        match: '/api/v1/memories/resolve',
        handler: () => jsonResponse({ error: 'Unauthorized' }, 401),
      },
    ])
    try {
      expect((await resolveIdTitles('memory', [42])).size).toBe(0)
      expect(denied).not.toHaveBeenCalled()
    } finally {
      window.removeEventListener(ACCESS_DENIED_EVENT, denied)
    }
  })

  it('retries after a 500 instead of disabling titles for the session', async () => {
    let calls = 0
    const fetcher = installFetchStub([
      {
        match: '/api/v1/memories/resolve',
        handler: (request) => {
          calls += 1
          if (calls === 1) return jsonResponse({ error: 'boom' }, 500)
          return jsonResponse({
            memories: titlesFromRequest(request.url.searchParams.get('ids'), 'Memory'),
          })
        },
      },
    ])
    expect((await resolveIdTitles('memory', [42])).size).toBe(0)
    expect((await resolveIdTitles('memory', [42])).get(42)).toBe('Memory title 42')
    expect(fetcher.requests.filter((r) => r.url.pathname.endsWith('/resolve'))).toHaveLength(2)
  })

  it('rejects a malformed resolve response instead of rendering partial entries', async () => {
    installFetchStub([
      {
        match: '/api/v1/memories/resolve',
        handler: () =>
          jsonResponse({
            memories: [
              { id: 'x', title: 'Bad id' },
              { id: 2 },
              { id: 3, title: 42 },
              { id: 4, title: 'Good title' },
            ],
          }),
      },
    ])
    expect((await resolveIdTitles('memory', [2, 3, 4])).size).toBe(0)
  })

  it('never sends ids above the int4 bound', async () => {
    const fetcher = installFetchStub([
      {
        match: '/api/v1/memories/resolve',
        handler: (request) =>
          jsonResponse({
            memories: titlesFromRequest(request.url.searchParams.get('ids'), 'Memory'),
          }),
      },
    ])
    const titles = await resolveIdTitles('memory', [2147483648, 5])
    expect(titles.get(5)).toBe('Memory title 5')
    expect(fetcher.requests[0]?.url.searchParams.get('ids')).toBe('5')
    expect((await resolveIdTitles('memory', [2147483648])).size).toBe(0)
    expect(fetcher.requests).toHaveLength(1)
  })

  it('renders plain file ids and makes no file resolve request when files are disabled', async () => {
    window.history.replaceState(null, '', '/#/graph?node=skill_76&browser=skills')
    const fetcher = installFetchStub([
      ...connectionRoutes,
      {
        match: '/.well-known',
        handler: () =>
          jsonResponse({
            schema_version: 1,
            capabilities: { planning: true, skills: true, files: false, activity_stream: false },
          }),
      },
      {
        match: '/api/v1/skills',
        handler: (request) => pagedResponse([], request, 'skills'),
      },
      {
        match: '/api/v1/skills/76',
        handler: () =>
          jsonResponse({
            id: 76,
            name: 'Synthetic skill',
            description: 'Synthetic skill description.',
            content: 'Do the synthetic steps.',
            importance: 8,
            tags: [],
            project_id: 7,
          }),
      },
      {
        match: '/api/v1/skills/76/links',
        handler: () =>
          jsonResponse({
            memory_ids: [901],
            file_ids: [751],
            code_artifact_ids: [],
            document_ids: [],
          }),
      },
      {
        match: '/api/v1/memories/resolve',
        handler: (request) =>
          jsonResponse({
            memories: titlesFromRequest(request.url.searchParams.get('ids'), 'Linked memory'),
          }),
      },
    ])
    render(<App />)
    expect(await screen.findByRole('link', { name: 'Linked memory title 901' })).toBeInTheDocument()
    const plain = screen.getByText('751')
    expect(plain.tagName).toBe('SPAN')
    expect(fetcher.requests.filter((r) => r.url.pathname === '/api/v1/files/resolve')).toHaveLength(
      0,
    )
  })

  it('links a resolved linked memory to its plain detail route without list context', async () => {
    window.history.replaceState(
      null,
      '',
      '/#/graph?node=memory_101&browser=memories?page=2&project=7&q=alpha',
    )
    installFetchStub(
      memoryDetailRoutes({
        linkedIds: [902],
        resolve: (request) =>
          jsonResponse({
            memories: titlesFromRequest(request.url.searchParams.get('ids'), 'Linked memory'),
          }),
      }),
    )
    render(<App />)
    const chip = await screen.findByRole('link', { name: 'Linked memory title 902' })
    expect(chip).toHaveAttribute('href', '#/graph?node=memory_902&browser=memories')
  })
})
