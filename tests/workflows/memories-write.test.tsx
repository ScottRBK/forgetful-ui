import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { WRITES_DISABLED_MESSAGE } from '../../src/api/client'
import { resetSessionWriteMode } from '../../src/hooks/useWriteMode'
import {
  type FetchStub,
  installFetchStub,
  jsonResponse,
  pagedResponse,
  type RouteStub,
} from '../helpers/fetchStub'
import { memory, project } from '../helpers/synthetic'

const detail = memory(101, {
  title: 'Synthetic write target',
  content: 'Original content for the write test.',
  context: 'Original context.',
  keywords: ['alpha', 'beta'],
  tags: ['fixture'],
  importance: 6,
})

const connectionRoutes: RouteStub[] = [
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
    handler: () => jsonResponse({ memories: [detail], total: 1, limit: 20, offset: 0 }),
  },
]

function capabilitiesRoute(restWrites: boolean | null) {
  return {
    match: '/.well-known',
    handler: () =>
      jsonResponse({
        schema_version: 1,
        capabilities: {
          planning: true,
          skills: true,
          files: true,
          activity_stream: false,
          ...(restWrites === null ? {} : { rest_writes: restWrites }),
        },
      }),
  }
}

function routes(extra: RouteStub[] = [], restWrites: boolean | null = true): RouteStub[] {
  return [
    ...connectionRoutes,
    capabilitiesRoute(restWrites),
    ...extra,
    {
      match: '/api/v1/memories/101',
      handler: (request) => {
        if (request.method === 'GET') return jsonResponse(detail)
        return jsonResponse({ error: 'unexpected write in this test' }, 500)
      },
    },
  ]
}

function putBodies(): unknown[] {
  return vi
    .mocked(globalThis.fetch)
    .mock.calls.filter((call) => (call[1] as RequestInit | undefined)?.method === 'PUT')
    .map((call) => {
      const body = (call[1] as RequestInit | undefined)?.body
      return typeof body === 'string' ? (JSON.parse(body) as unknown) : undefined
    })
}

function deleteBodies(): unknown[] {
  return vi
    .mocked(globalThis.fetch)
    .mock.calls.filter((call) => (call[1] as RequestInit | undefined)?.method === 'DELETE')
    .map((call) => {
      const body = (call[1] as RequestInit | undefined)?.body
      return typeof body === 'string' ? (JSON.parse(body) as unknown) : undefined
    })
}

function requestLines(fetcher: FetchStub): string[] {
  return fetcher.requests
    .map((request) => `${request.method} ${request.url.pathname}${request.url.search}`)
    .sort()
}

async function openDetail(fetcher: FetchStub): Promise<void> {
  window.history.replaceState(null, '', '/#/memories/101')
  render(<App />)
  expect(await screen.findByRole('heading', { name: detail.title })).toBeInTheDocument()
  expect(fetcher.requests.length).toBeGreaterThan(0)
}

describe('Write mode', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetSessionWriteMode()
  })

  it('offers no writes when the instance does not advertise them, whatever the browser prefers', async () => {
    window.localStorage.setItem('forgetful-ui.write-mode', 'on')
    const fetcher = installFetchStub(routes([], false))
    await openDetail(fetcher)

    // Only reads went out, including the discovery document that carries the ceiling.
    expect(requestLines(fetcher)).toEqual([
      'GET /.well-known',
      'GET /api/v1/auth/info',
      'GET /api/v1/memories/101',
      'GET /api/v1/memories?limit=20&offset=0&sort_by=updated_at&sort_order=desc',
      'GET /api/v1/projects?limit=100&offset=0',
      'GET /health',
    ])
    expect(screen.queryByRole('button', { name: 'Edit memory' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mark obsolete' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Link memory ids')).not.toBeInTheDocument()
    expect(screen.queryByText(/Write mode is on/)).not.toBeInTheDocument()
    // No toggle is offered, only a label: the browser cannot raise this ceiling.
    const header = screen.getByRole('banner')
    expect(within(header).queryByRole('button', { name: 'Read-only' })).not.toBeInTheDocument()
    expect(within(header).getByText('Read-only')).toBeInTheDocument()
    expect(screen.getByText(/Nothing is written/)).toBeInTheDocument()
  })

  it('fails closed when discovery has no rest_writes key', async () => {
    window.localStorage.setItem('forgetful-ui.write-mode', 'on')
    installFetchStub(routes([], null))
    window.history.replaceState(null, '', '/#/memories/101')

    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    expect(screen.queryByRole('button', { name: 'Edit memory' })).not.toBeInTheDocument()
    const header = screen.getByRole('banner')
    expect(within(header).queryByRole('button', { name: 'Read-only' })).not.toBeInTheDocument()
    expect(within(header).getByText('Read-only')).toBeInTheDocument()
  })

  it('shows no controls when the browser has opted out, and offers the way back', async () => {
    window.localStorage.setItem('forgetful-ui.write-mode', 'off')
    installFetchStub(routes([], true))
    window.history.replaceState(null, '', '/#/memories/101')

    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    expect(screen.queryByRole('button', { name: 'Edit memory' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Write mode is on/)).not.toBeInTheDocument()
    const toggle = within(screen.getByRole('banner')).getByRole('button', { name: 'Read-only' })
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    expect(toggle.getAttribute('title')).toMatch(/allows writes but they are off/)

    const user = userEvent.setup()
    await user.click(toggle)
    expect(screen.getByRole('button', { name: 'Edit memory' })).toBeInTheDocument()
    expect(screen.getByText(/Write mode is on/)).toBeInTheDocument()
  })

  it('offers writes when the instance advertises them and the browser has not opted out', async () => {
    installFetchStub(routes([], true))
    window.history.replaceState(null, '', '/#/memories/101')

    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    expect(screen.getByRole('button', { name: 'Edit memory' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mark obsolete' })).toBeInTheDocument()
    expect(screen.getByText(/Write mode is on/)).toBeInTheDocument()
    expect(
      within(screen.getByRole('banner')).getByRole('button', { name: 'Write mode on' }),
    ).toHaveAttribute('aria-pressed', 'true')
    // Nothing on screen may still claim the UI is read-only.
    expect(screen.queryByText(/Nothing is written/)).not.toBeInTheDocument()
    expect(screen.getByText(/Edits, archives and links are sent/)).toBeInTheDocument()
  })

  it('keeps the form state when the server rejects a save', async () => {
    const rejection = 'Write plugin rejected: memory is missing a source reference'
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(detail)
            if (request.method === 'PUT') return jsonResponse({ error: rejection }, 400)
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    await openDetail(fetcher)

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))

    const content = screen.getByLabelText('Content')
    await user.clear(content)
    await user.type(content, 'Edited prose that must survive a rejection.')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(rejection)
    expect(screen.getByLabelText('Content')).toHaveValue(
      'Edited prose that must survive a rejection.',
    )
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()

    const puts = fetcher.requests.filter((request) => request.method === 'PUT')
    expect(puts).toHaveLength(1)
    expect(puts[0]?.url.pathname).toBe('/api/v1/memories/101')
  })

  it('confirms an archive, says it can be restored here, and shows plugin warnings', async () => {
    const warning = {
      outcome: 'warn',
      message: 'Near-duplicate of memory #55; consider superseding it instead.',
      code: 'near-duplicate',
    }
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(detail)
            if (request.method === 'DELETE') {
              return jsonResponse({ success: true, plugin_warnings: [warning] })
            }
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    await openDetail(fetcher)

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Mark obsolete' }))

    const confirm = screen.getByRole('form', { name: 'Mark memory obsolete' })
    expect(within(confirm).getByText(/Restore it from this panel/)).toBeVisible()
    expect(within(confirm).queryByText(/cannot undo it/)).not.toBeInTheDocument()
    expect(within(confirm).getByRole('button', { name: 'Mark obsolete' })).toBeDisabled()

    await user.type(within(confirm).getByLabelText('Reason'), 'Replaced by a newer note')
    await user.click(within(confirm).getByRole('button', { name: 'Mark obsolete' }))

    expect(await screen.findByText(warning.message)).toBeInTheDocument()
    const deletes = fetcher.requests.filter((request) => request.method === 'DELETE')
    expect(deletes).toHaveLength(1)
    expect(deletes[0]?.url.pathname).toBe('/api/v1/memories/101')
  })

  it('restores an archived memory and shows plugin warnings', async () => {
    const archived = memory(101, { ...detail, is_obsolete: true })
    const fetcher = installFetchStub([
      { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
      {
        match: '/api/v1/auth/info',
        handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
      },
      capabilitiesRoute(true),
      {
        match: '/api/v1/projects',
        handler: (request) => pagedResponse([project(7, 'Synthetic project')], request, 'projects'),
      },
      {
        match: '/api/v1/memories',
        handler: () => jsonResponse({ memories: [archived], total: 1, limit: 20, offset: 0 }),
      },
      {
        match: '/api/v1/memories/101',
        handler: (request) => {
          if (request.method === 'GET') return jsonResponse(archived)
          return jsonResponse({ error: 'unexpected write in this test' }, 500)
        },
      },
      {
        match: '/api/v1/memories/101/restore',
        handler: () =>
          jsonResponse({
            success: true,
            plugin_warnings: [{ outcome: 'warn', message: 'Restored with a warning.', code: null }],
          }),
      },
    ])

    window.history.replaceState(null, '', '/#/memories/101')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Restore memory' }))

    expect(await screen.findByText('Restored with a warning.')).toBeInTheDocument()
    const restores = fetcher.requests.filter(
      (request) => request.url.pathname === '/api/v1/memories/101/restore',
    )
    expect(restores).toHaveLength(1)
    expect(restores[0]?.method).toBe('POST')
  })

  it('round-trips archiving and restoring the same memory', async () => {
    let archived = false
    const current = () => memory(101, { ...detail, is_obsolete: archived })
    const fetcher = installFetchStub([
      { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
      {
        match: '/api/v1/auth/info',
        handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
      },
      capabilitiesRoute(true),
      {
        match: '/api/v1/projects',
        handler: (request) => pagedResponse([project(7, 'Synthetic project')], request, 'projects'),
      },
      {
        match: '/api/v1/memories',
        handler: () => jsonResponse({ memories: [current()], total: 1, limit: 20, offset: 0 }),
      },
      {
        match: '/api/v1/memories/101',
        handler: (request) => {
          if (request.method === 'GET') return jsonResponse(current())
          if (request.method === 'DELETE') {
            archived = true
            return jsonResponse({ success: true, plugin_warnings: [] })
          }
          return jsonResponse({ error: 'unexpected write in this test' }, 500)
        },
      },
      {
        match: '/api/v1/memories/101/restore',
        handler: () => {
          archived = false
          return jsonResponse({ success: true, plugin_warnings: [] })
        },
      },
    ])

    window.history.replaceState(null, '', '/#/memories/101')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Mark obsolete' }))
    const confirm = screen.getByRole('form', { name: 'Mark memory obsolete' })
    await user.type(within(confirm).getByLabelText('Reason'), 'Round trip')
    await user.click(within(confirm).getByRole('button', { name: 'Mark obsolete' }))

    // The refreshed record is archived, so the panel offers a restore.
    const restore = await screen.findByRole('button', { name: 'Restore memory' })
    expect(
      fetcher.requests.some(
        (request) => request.method === 'DELETE' && request.url.pathname === '/api/v1/memories/101',
      ),
    ).toBe(true)

    await user.click(restore)
    expect(await screen.findByRole('button', { name: 'Mark obsolete' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Restore memory' })).not.toBeInTheDocument()
    expect(
      fetcher.requests.some(
        (request) =>
          request.method === 'POST' && request.url.pathname === '/api/v1/memories/101/restore',
      ),
    ).toBe(true)
  })

  it('reviews a multi-link before sending it', async () => {
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101/links',
          handler: () => jsonResponse({ linked_ids: [12, 34] }),
        },
      ]),
    )
    await openDetail(fetcher)

    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Link memory ids'), '12, 34')
    await user.click(screen.getByRole('button', { name: 'Review' }))

    const review = screen.getByRole('region', { name: 'Review links' })
    expect(within(review).getByText('12, 34')).toBeInTheDocument()
    expect(within(review).getByRole('button', { name: 'Add 2 links' })).toBeInTheDocument()
    expect(fetcher.requests.some((request) => request.method === 'POST')).toBe(false)

    await user.click(within(review).getByRole('button', { name: 'Add 2 links' }))
    await waitFor(() => {
      expect(fetcher.requests.some((request) => request.method === 'POST')).toBe(true)
    })
  })

  it('renders object plugin warnings on a successful save instead of crashing', async () => {
    const warning = {
      outcome: 'warn',
      message: 'Similar to memory #9; consider linking them.',
      code: 'near-duplicate',
    }
    installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(detail)
            if (request.method === 'PUT') {
              return jsonResponse({
                ...detail,
                title: 'Edited title',
                plugin_warnings: [warning],
              })
            }
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    window.history.replaceState(null, '', '/#/memories/101')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    // The server persists before answering, so an object warning used to throw
    // "Objects are not valid as a React child" after the change was saved.
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))
    await user.clear(screen.getByLabelText('Title'))
    await user.type(screen.getByLabelText('Title'), 'Edited title')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(await screen.findByText(warning.message)).toBeInTheDocument()
  })

  it('sends only the changed fields on save', async () => {
    const tricky = memory(101, {
      title: 'Padded and comma-ful',
      content: '  content with intentional padding  ',
      context: null,
      keywords: ['research, notes'],
      tags: ['fixture'],
      importance: 6,
    })
    installFetchStub([
      { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
      {
        match: '/api/v1/auth/info',
        handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
      },
      capabilitiesRoute(true),
      {
        match: '/api/v1/projects',
        handler: (request) => pagedResponse([project(7, 'Synthetic project')], request, 'projects'),
      },
      {
        match: '/api/v1/memories',
        handler: () => jsonResponse({ memories: [tricky], total: 1, limit: 20, offset: 0 }),
      },
      {
        match: '/api/v1/memories/101',
        handler: (request) => {
          if (request.method === 'GET') return jsonResponse(tricky)
          if (request.method === 'PUT') {
            return jsonResponse({ ...tricky, title: 'Only the title changed' })
          }
          return jsonResponse({ error: 'unexpected write in this test' }, 500)
        },
      },
    ])
    window.history.replaceState(null, '', '/#/memories/101')
    render(<App />)
    await screen.findByRole('heading', { name: tricky.title })

    // A title-only edit must not resend content (padding would be trimmed),
    // re-split the comma-ful keyword, or send the empty context the server
    // rejects with min_length=1.
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))
    await user.clear(screen.getByLabelText('Title'))
    await user.type(screen.getByLabelText('Title'), 'Only the title changed')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(putBodies()).toEqual([{ title: 'Only the title changed' }])
  })

  it('shows each validation failure with its field instead of a bare 400', async () => {
    installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(detail)
            if (request.method === 'PUT') {
              return jsonResponse(
                {
                  error: [
                    { loc: ['content'], msg: 'String too short', type: 'string_too_short' },
                    { loc: ['title'], msg: 'String too long (got 500)', type: 'string_too_long' },
                  ],
                },
                400,
              )
            }
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    window.history.replaceState(null, '', '/#/memories/101')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))
    await user.clear(screen.getByLabelText('Title'))
    await user.type(screen.getByLabelText('Title'), 'x')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('content: String too short')
    expect(alert).toHaveTextContent('title: String too long (got 500)')
    expect(alert).not.toHaveTextContent('Request failed with status 400')
  })

  it('lowers the write gate when the instance refuses a write, keeping the draft', async () => {
    installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(detail)
            if (request.method === 'PUT') {
              return jsonResponse({ error: WRITES_DISABLED_MESSAGE }, 403)
            }
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    window.history.replaceState(null, '', '/#/memories/101')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })
    expect(screen.getByText(/Write mode is on/)).toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))
    await user.clear(screen.getByLabelText('Content'))
    await user.type(screen.getByLabelText('Content'), 'Draft that must survive a lock.')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(WRITES_DISABLED_MESSAGE)
    // The gate lowered instead of replacing the app: the banner and toggle
    // are gone, the draft is intact, and no access error took the screen.
    await waitFor(() => {
      expect(screen.queryByText(/Write mode is on/)).not.toBeInTheDocument()
    })
    expect(screen.queryByText(/Access denied/)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Content')).toHaveValue('Draft that must survive a lock.')
    const header = screen.getByRole('banner')
    expect(within(header).queryByRole('button', { name: 'Write mode on' })).not.toBeInTheDocument()
    expect(within(header).getByText('Read-only')).toBeInTheDocument()
  })

  it('keeps global handling for a genuine access denial', async () => {
    installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(detail)
            if (request.method === 'PUT') return jsonResponse({ error: 'Forbidden' }, 403)
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    window.history.replaceState(null, '', '/#/memories/101')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByRole('heading', { name: 'Access denied' })).toBeInTheDocument()
  })

  it('keeps write forms mounted when the same memory refreshes', async () => {
    let linked: number[] = []
    const current = () => memory(101, { ...detail, linked_memory_ids: linked })
    installFetchStub([
      { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
      {
        match: '/api/v1/auth/info',
        handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
      },
      capabilitiesRoute(true),
      {
        match: '/api/v1/projects',
        handler: (request) => pagedResponse([project(7, 'Synthetic project')], request, 'projects'),
      },
      {
        match: '/api/v1/memories',
        handler: () => jsonResponse({ memories: [current()], total: 1, limit: 20, offset: 0 }),
      },
      {
        match: '/api/v1/memories/101',
        handler: (request) => {
          if (request.method === 'GET') return jsonResponse(current())
          return jsonResponse({ error: 'unexpected write in this test' }, 500)
        },
      },
      {
        match: '/api/v1/memories/101/links',
        handler: () => {
          linked = [12]
          return jsonResponse({ linked_ids: [12] })
        },
      },
    ])
    window.history.replaceState(null, '', '/#/memories/101')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))
    await user.clear(screen.getByLabelText('Content'))
    await user.type(screen.getByLabelText('Content'), 'Unsaved draft that a link must not drop.')

    await user.type(screen.getByLabelText('Link memory ids'), '12')
    await user.click(screen.getByRole('button', { name: 'Review' }))
    await user.click(screen.getByRole('button', { name: 'Add link' }))
    expect(await screen.findByText('Linked 12.')).toBeInTheDocument()

    // The refresh kept the editor mounted: the draft and the link result
    // survived instead of the detail resetting to a loading skeleton.
    expect(screen.getByLabelText('Content')).toHaveValue('Unsaved draft that a link must not drop.')
    expect(screen.getByText('Linked 12.')).toBeInTheDocument()
    expect(screen.getByText('Memory #12')).toBeInTheDocument()
  })

  it('reports which link ids were created and which were skipped', async () => {
    installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101/links',
          handler: () => jsonResponse({ linked_ids: [12] }),
        },
      ]),
    )
    window.history.replaceState(null, '', '/#/memories/101')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Link memory ids'), '12, 34')
    await user.click(screen.getByRole('button', { name: 'Review' }))
    await user.click(screen.getByRole('button', { name: 'Add 2 links' }))

    expect(
      await screen.findByText('Linked 12. Skipped 34: already linked or missing.'),
    ).toBeInTheDocument()
    expect(screen.queryByText('Links saved.')).not.toBeInTheDocument()
  })

  it('blocks archive confirmation on an invalid replacement id', async () => {
    const fetcher = installFetchStub(routes([]))
    window.history.replaceState(null, '', '/#/memories/101')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Mark obsolete' }))
    const confirm = screen.getByRole('form', { name: 'Mark memory obsolete' })
    await user.type(within(confirm).getByLabelText('Reason'), 'Replaced')
    await user.type(within(confirm).getByLabelText(/Superseded by/), '12x')

    expect(
      within(confirm).getByRole('button', { name: 'Mark obsolete', hidden: true }),
    ).toBeDisabled()
    expect(await within(confirm).findByRole('alert')).toHaveTextContent(/must be a memory id/)
    expect(fetcher.requests.some((request) => request.method === 'DELETE')).toBe(false)

    await user.clear(within(confirm).getByLabelText(/Superseded by/))
    await user.type(within(confirm).getByLabelText(/Superseded by/), '12')
    expect(
      within(confirm).getByRole('button', { name: 'Mark obsolete', hidden: true }),
    ).not.toBeDisabled()
  })

  it('sends the typed replacement id instead of silently dropping it', async () => {
    installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(detail)
            if (request.method === 'DELETE') {
              return jsonResponse({ success: true, plugin_warnings: [] })
            }
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    window.history.replaceState(null, '', '/#/memories/101')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Mark obsolete' }))
    const confirm = screen.getByRole('form', { name: 'Mark memory obsolete' })
    await user.type(within(confirm).getByLabelText('Reason'), 'Replaced by #12')
    await user.type(within(confirm).getByLabelText(/Superseded by/), '12')
    await user.click(within(confirm).getByRole('button', { name: 'Mark obsolete' }))

    await waitFor(() => {
      expect(deleteBodies()).toEqual([{ reason: 'Replaced by #12', superseded_by: 12 }])
    })
  })

  it('disables Confirm remove while the unlink runs', async () => {
    let release!: (value: Response) => void
    const gate = new Promise<Response>((resolve) => {
      release = resolve
    })
    const linkedDetail = memory(101, { ...detail, linked_memory_ids: [12] })
    const fetcher = installFetchStub([
      { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
      {
        match: '/api/v1/auth/info',
        handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
      },
      capabilitiesRoute(true),
      {
        match: '/api/v1/projects',
        handler: (request) => pagedResponse([project(7, 'Synthetic project')], request, 'projects'),
      },
      {
        match: '/api/v1/memories',
        handler: () => jsonResponse({ memories: [linkedDetail], total: 1, limit: 20, offset: 0 }),
      },
      {
        match: '/api/v1/memories/101',
        handler: (request) => {
          if (request.method === 'GET') return jsonResponse(linkedDetail)
          return jsonResponse({ error: 'unexpected write in this test' }, 500)
        },
      },
      {
        match: '/api/v1/memories/101/links/12',
        handler: () => gate,
      },
    ])
    window.history.replaceState(null, '', '/#/memories/101')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Remove' }))
    const confirm = screen.getByRole('button', { name: 'Confirm remove' })
    await user.click(confirm)
    expect(await screen.findByRole('button', { name: 'Removing…' })).toBeDisabled()
    // A second click while the first is in flight must not send a second
    // DELETE that errors "Link not found".
    await user.click(screen.getByRole('button', { name: 'Removing…' }))
    release(jsonResponse({ success: true }))
    await waitFor(() => {
      expect(
        fetcher.requests.filter(
          (request) =>
            request.method === 'DELETE' && request.url.pathname === '/api/v1/memories/101/links/12',
        ),
      ).toHaveLength(1)
    })
  })

  it('clears a stale link preview when the input changes', async () => {
    installFetchStub(routes([]))
    window.history.replaceState(null, '', '/#/memories/101')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Link memory ids'), '12')
    await user.click(screen.getByRole('button', { name: 'Review' }))
    expect(screen.getByRole('region', { name: 'Review links' })).toHaveTextContent('12')

    await user.type(screen.getByLabelText('Link memory ids'), '3')
    expect(screen.queryByRole('region', { name: 'Review links' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Review' }))
    const review = screen.getByRole('region', { name: 'Review links' })
    expect(review).toHaveTextContent('123')
    expect(review).not.toHaveTextContent('12, 34')
  })

  it('keeps Turn off working for the session when the store throws', async () => {
    const storage = Object.getPrototypeOf(window.localStorage) as Storage
    vi.spyOn(storage, 'setItem').mockImplementation(() => {
      throw new Error('storage denied')
    })
    installFetchStub(routes([], true))
    window.history.replaceState(null, '', '/#/memories/101')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })
    expect(screen.getByText(/Write mode is on/)).toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Turn off' }))

    await waitFor(() => {
      expect(screen.queryByText(/Write mode is on/)).not.toBeInTheDocument()
    })
    const header = screen.getByRole('banner')
    expect(within(header).getByRole('button', { name: 'Read-only' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
  })

  it('keeps the write indicator on screens without their own write controls', async () => {
    installFetchStub([
      { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
      {
        match: '/api/v1/auth/info',
        handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
      },
      capabilitiesRoute(true),
      {
        match: '/api/v1/projects',
        handler: (request) => pagedResponse([project(7, 'Synthetic project')], request, 'projects'),
      },
    ])
    window.history.replaceState(null, '', '/#/projects')
    render(<App />)
    expect(await screen.findByText(/Write mode is on/)).toBeInTheDocument()
    expect(
      within(screen.getByRole('banner')).getByRole('button', { name: 'Write mode on' }),
    ).toHaveAttribute('aria-pressed', 'true')
  })

  it('says the link is still there when an unlink fails', async () => {
    const linkedDetail = memory(101, { ...detail, linked_memory_ids: [12] })
    installFetchStub([
      { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
      {
        match: '/api/v1/auth/info',
        handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
      },
      capabilitiesRoute(true),
      {
        match: '/api/v1/projects',
        handler: (request) => pagedResponse([project(7, 'Synthetic project')], request, 'projects'),
      },
      {
        match: '/api/v1/memories',
        handler: () => jsonResponse({ memories: [linkedDetail], total: 1, limit: 20, offset: 0 }),
      },
      {
        match: '/api/v1/memories/101',
        handler: (request) => {
          if (request.method === 'GET') return jsonResponse(linkedDetail)
          return jsonResponse({ error: 'unexpected write in this test' }, 500)
        },
      },
      {
        match: '/api/v1/memories/101/links/12',
        handler: () => jsonResponse({ error: 'Link not found' }, 404),
      },
    ])
    window.history.replaceState(null, '', '/#/memories/101')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Remove' }))
    await user.click(screen.getByRole('button', { name: 'Confirm remove' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Link not found')
    expect(alert).toHaveTextContent('The link is still there.')
    expect(alert).not.toHaveTextContent('edits are still in the form')
  })

  it('says the memory is still archived when a restore fails', async () => {
    const archived = memory(101, { ...detail, is_obsolete: true })
    installFetchStub([
      { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
      {
        match: '/api/v1/auth/info',
        handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
      },
      capabilitiesRoute(true),
      {
        match: '/api/v1/projects',
        handler: (request) => pagedResponse([project(7, 'Synthetic project')], request, 'projects'),
      },
      {
        match: '/api/v1/memories',
        handler: () => jsonResponse({ memories: [archived], total: 1, limit: 20, offset: 0 }),
      },
      {
        match: '/api/v1/memories/101',
        handler: (request) => {
          if (request.method === 'GET') return jsonResponse(archived)
          return jsonResponse({ error: 'unexpected write in this test' }, 500)
        },
      },
      {
        match: '/api/v1/memories/101/restore',
        handler: () => jsonResponse({ error: 'Restore refused by policy' }, 400),
      },
    ])
    window.history.replaceState(null, '', '/#/memories/101')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Restore memory' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Restore refused by policy')
    expect(alert).toHaveTextContent('The memory is still archived.')
    expect(alert).not.toHaveTextContent('Nothing was changed')
  })
})
