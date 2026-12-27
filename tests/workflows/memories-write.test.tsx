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

function titlesFromIds(idsParam: string | null) {
  return (idsParam ?? '')
    .split(',')
    .filter(Boolean)
    .map((part) => {
      const id = Number(part)
      return { id, title: `Linked memory title ${id}` }
    })
}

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

function capabilitiesRoute(restWrites: boolean | null, onDelivered?: () => void) {
  return {
    match: '/.well-known',
    handler: () => {
      onDelivered?.()
      return jsonResponse({
        schema_version: 1,
        capabilities: {
          planning: true,
          skills: true,
          files: true,
          activity_stream: false,
          ...(restWrites === null ? {} : { rest_writes: restWrites }),
        },
      })
    },
  }
}

function routes(
  extra: RouteStub[] = [],
  restWrites: boolean | null = true,
  onDiscoveryDelivered?: () => void,
): RouteStub[] {
  return [
    ...connectionRoutes,
    capabilitiesRoute(restWrites, onDiscoveryDelivered),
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

function postBodies(): unknown[] {
  return vi
    .mocked(globalThis.fetch)
    .mock.calls.filter((call) => (call[1] as RequestInit | undefined)?.method === 'POST')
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
  window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
  render(<App />)
  // Order explicitly on the detail request: the heading can only
  // render once that fetch lands, and under load the mount-to-fetch
  // chain alone can exceed findByRole's default budget.
  await waitFor(() =>
    expect(fetcher.requests.some((r) => r.url.pathname === '/api/v1/memories/101')).toBe(true),
  )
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
    let discoveryDelivered = false
    const fetcher = installFetchStub(
      routes([], false, () => {
        discoveryDelivered = true
      }),
    )
    await openDetail(fetcher)
    // Settled-false, not merely not-yet-arrived: the discovery handler ran.
    await waitFor(() => expect(discoveryDelivered).toBe(true))

    // Only reads went out, including the discovery document that carries the ceiling.
    // The detail surface is showing, so the hosted memories list
    // (and its project options) never mount: reads are the focused
    // graph, the one detail fetch, and connection discovery.
    expect(requestLines(fetcher)).toEqual([
      'GET /.well-known',
      'GET /api/v1/auth/info',
      'GET /api/v1/graph/subgraph?node_id=memory_101&depth=1&max_nodes=100000',
      'GET /api/v1/memories/101',
      'GET /health',
    ])
    expect(screen.queryByRole('button', { name: 'Edit memory' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mark obsolete' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Link memory ids')).not.toBeInTheDocument()
    expect(screen.queryByText(/Write mode is on/)).not.toBeInTheDocument()
    // No toggle is offered, only a label: the browser cannot raise this ceiling.
    expect(screen.queryByRole('button', { name: 'Turn off write mode' })).not.toBeInTheDocument()
    expect(screen.getByText(/Read-only preview/)).toBeInTheDocument()
    expect(screen.getByText(/Nothing is written/)).toBeInTheDocument()
  })

  it('fails closed when discovery has no rest_writes key', async () => {
    window.localStorage.setItem('forgetful-ui.write-mode', 'on')
    let discoveryDelivered = false
    const fetcher = installFetchStub(
      routes([], null, () => {
        discoveryDelivered = true
      }),
    )
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')

    render(<App />)
    await waitFor(() => expect(discoveryDelivered).toBe(true))
    await waitFor(() =>
      expect(fetcher.requests.some((r) => r.url.pathname === '/api/v1/memories/101')).toBe(true),
    )
    await screen.findByRole('heading', { name: detail.title })

    expect(screen.queryByRole('button', { name: 'Edit memory' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Turn off write mode' })).not.toBeInTheDocument()
    expect(screen.getByText(/Read-only preview/)).toBeInTheDocument()
  })

  it('shows no controls when the browser has opted out, and offers the way back', async () => {
    window.localStorage.setItem('forgetful-ui.write-mode', 'off')
    installFetchStub(routes([], true))
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')

    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    expect(screen.queryByRole('button', { name: 'Edit memory' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Write mode is on/)).not.toBeInTheDocument()
    const toggle = screen.getByRole('button', { name: 'Turn on write mode' })
    expect(toggle).toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(toggle)
    expect(screen.getByRole('button', { name: 'Edit memory' })).toBeInTheDocument()
    expect(screen.getByText(/Write mode is on/)).toBeInTheDocument()
  })

  it('offers writes when the instance advertises them and the browser has not opted out', async () => {
    installFetchStub(routes([], true))
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')

    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    expect(screen.getByRole('button', { name: 'Edit memory' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mark obsolete' })).toBeInTheDocument()
    expect(screen.getByText(/Write mode is on/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Turn off write mode' })).toBeInTheDocument()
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

    expect(
      await within(
        await screen.findByRole('complementary', { name: 'Collections dock' }),
      ).findByRole('alert'),
    ).toHaveTextContent(rejection)
    expect(
      within(await screen.findByRole('complementary', { name: 'Collections dock' })).getByRole(
        'alert',
      ),
    ).toHaveTextContent('Nothing was changed. Your edits are still in the form.')
    expect(screen.getByLabelText('Content')).toHaveValue(
      'Edited prose that must survive a rejection.',
    )
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()

    const puts = fetcher.requests.filter((request) => request.method === 'PUT')
    expect(puts).toHaveLength(1)
    expect(puts[0]?.url.pathname).toBe('/api/v1/memories/101')
  })

  it('shows a conflict when updated_at changed before save, sends no update, and keeps the draft', async () => {
    const opened = { ...detail, updated_at: '2026-01-03T11:00:00Z' }
    const moved = {
      ...opened,
      updated_at: '2026-01-04T11:00:00Z',
      content: 'Intervening content.',
    }
    let serverMoved = false
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(serverMoved ? moved : opened)
            if (request.method === 'PUT')
              return jsonResponse({ ...opened, content: 'My unsaved wording.' })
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
    await user.type(content, 'My unsaved wording.')
    serverMoved = true
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(alert).toHaveTextContent('Someone else changed this memory since you opened it.')
    expect(alert).toHaveTextContent('Your text is still here')
    expect(screen.getByLabelText('Content')).toHaveValue('My unsaved wording.')
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()
    expect(putBodies()).toEqual([])
  })

  it('reloads the latest record on request and then saves', async () => {
    const opened = { ...detail, updated_at: '2026-01-03T11:00:00Z' }
    const fresh = {
      ...opened,
      updated_at: '2026-01-04T11:00:00Z',
      content: 'Server-side new content.',
    }
    let gets = 0
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') {
              gets += 1
              return jsonResponse(gets === 1 ? opened : fresh)
            }
            if (request.method === 'PUT') {
              return jsonResponse({ ...fresh, title: 'Reloaded and saved' })
            }
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    await openDetail(fetcher)

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))
    await user.clear(screen.getByLabelText('Content'))
    await user.type(screen.getByLabelText('Content'), 'My unsaved wording.')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(
      await within(
        await screen.findByRole('complementary', { name: 'Collections dock' }),
      ).findByRole('alert'),
    ).toHaveTextContent('Someone else changed this memory')
    expect(putBodies()).toEqual([])

    await user.click(screen.getByRole('button', { name: /Discard my edits and reload/ }))
    expect(await screen.findByLabelText('Content')).toHaveValue('Server-side new content.')

    await user.clear(screen.getByLabelText('Title'))
    await user.type(screen.getByLabelText('Title'), 'Reloaded and saved')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(putBodies()).toEqual([{ title: 'Reloaded and saved' }])
  })

  it('reports success on a save and sends no version field', async () => {
    const opened = { ...detail, version: 3 }
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(opened)
            if (request.method === 'PUT') {
              return jsonResponse({ ...opened, title: 'Saved cleanly' })
            }
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    await openDetail(fetcher)

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))
    await user.clear(screen.getByLabelText('Title'))
    await user.type(screen.getByLabelText('Title'), 'Saved cleanly')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(
      within(await screen.findByRole('complementary', { name: 'Collections dock' })).queryByRole(
        'alert',
      ),
    ).not.toBeInTheDocument()
    expect(putBodies()).toEqual([{ title: 'Saved cleanly' }])
  })

  it('re-syncs a clean editor when the record refreshes, then saves against the refreshed record', async () => {
    const opened = { ...detail, updated_at: '2026-01-03T11:00:00Z' }
    const refreshed = {
      ...opened,
      updated_at: '2026-01-04T11:00:00Z',
      content: 'Refreshed content.',
    }
    let gets = 0
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') {
              gets += 1
              return jsonResponse(gets === 1 ? opened : refreshed)
            }
            if (request.method === 'PUT')
              return jsonResponse({ ...refreshed, title: 'Retitled after refresh' })
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    await openDetail(fetcher)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))
    expect(screen.getByLabelText('Content')).toHaveValue(detail.content)

    await user.click(screen.getByRole('button', { name: 'Refresh graph' }))
    await waitFor(() => expect(screen.getByLabelText('Content')).toHaveValue('Refreshed content.'))

    await user.clear(screen.getByLabelText('Title'))
    await user.type(screen.getByLabelText('Title'), 'Retitled after refresh')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(putBodies()).toEqual([{ title: 'Retitled after refresh' }])
  })

  it('does not overwrite a refreshed record over unsaved edits', async () => {
    const opened = { ...detail, updated_at: '2026-01-03T11:00:00Z' }
    const refreshed = {
      ...opened,
      updated_at: '2026-01-04T11:00:00Z',
      content: 'Refreshed content.',
    }
    let gets = 0
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') {
              gets += 1
              return jsonResponse(gets === 1 ? opened : refreshed)
            }
            if (request.method === 'PUT')
              return jsonResponse({ ...refreshed, content: 'My in-progress draft.' })
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    await openDetail(fetcher)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))
    await user.clear(screen.getByLabelText('Content'))
    await user.type(screen.getByLabelText('Content'), 'My in-progress draft.')

    await user.click(screen.getByRole('button', { name: 'Refresh graph' }))
    await waitFor(() => expect(gets).toBeGreaterThan(1))
    // The draft survives the refresh untouched…
    expect(screen.getByLabelText('Content')).toHaveValue('My in-progress draft.')

    // …and saving it surfaces the conflict instead of silently winning.
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(
      await within(
        await screen.findByRole('complementary', { name: 'Collections dock' }),
      ).findByRole('alert'),
    ).toHaveTextContent('Someone else changed this memory')
    expect(screen.getByLabelText('Content')).toHaveValue('My in-progress draft.')
    expect(putBodies()).toEqual([])
  })

  it('saves a record whose confidence is 0.85 with only the title changed', async () => {
    const withConfidence = { ...detail, version: 2, confidence: 0.85 }
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(withConfidence)
            if (request.method === 'PUT') {
              return jsonResponse({ ...withConfidence, version: 3, title: 'Only title changed' })
            }
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    await openDetail(fetcher)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))
    const confidence = screen.getByLabelText('Confidence')
    expect(confidence).toHaveAttribute('step', 'any')
    await user.clear(screen.getByLabelText('Title'))
    await user.type(screen.getByLabelText('Title'), 'Only title changed')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(putBodies()).toEqual([{ title: 'Only title changed' }])
  })

  it('does not resend a comma-containing keyword that was only reformatted', async () => {
    const tricky = { ...detail, version: 2, keywords: ['London, UK', 'fixture'] }
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(tricky)
            if (request.method === 'PUT') {
              return jsonResponse({ ...tricky, version: 3, title: 'Retitled' })
            }
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    await openDetail(fetcher)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))
    const keywords = screen.getByLabelText('Keywords')
    await user.type(keywords, ' ')
    await user.clear(screen.getByLabelText('Title'))
    await user.type(screen.getByLabelText('Title'), 'Retitled')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(putBodies()).toEqual([{ title: 'Retitled' }])
  })

  it('rejects invalid association ids by name before sending anything', async () => {
    const fetcher = installFetchStub(routes())
    await openDetail(fetcher)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))
    await user.type(screen.getByLabelText('Project ids'), '7, abc, 12x')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(alert).toHaveTextContent(/abc/)
    expect(alert).toHaveTextContent(/12x/)
    expect(putBodies()).toEqual([])
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()
  })

  it('re-syncs an open clean editor after archiving in the same panel', async () => {
    const live = { ...detail, updated_at: '2026-01-03T11:00:00Z' }
    const archived = { ...live, updated_at: '2026-01-04T11:00:00Z', is_obsolete: true }
    let archivedNow = false
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(archivedNow ? archived : live)
            if (request.method === 'DELETE') {
              archivedNow = true
              return jsonResponse({ success: true, plugin_warnings: [] })
            }
            if (request.method === 'PUT') {
              return jsonResponse({ ...archived, title: 'Edited after archiving' })
            }
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    await openDetail(fetcher)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))

    await user.click(screen.getByRole('button', { name: 'Mark obsolete' }))
    const confirm = screen.getByRole('form', { name: 'Mark memory obsolete' })
    await user.type(within(confirm).getByLabelText('Reason'), 'Replaced by a newer note')
    await user.click(within(confirm).getByRole('button', { name: 'Mark obsolete' }))
    // The archived-success text is transient by design: it renders from local
    // state until the refetched record (is_obsolete) lands and the panel
    // switches to the restore view. Wait on that persistent completion
    // state — the Restore button only exists once the archived record is
    // the prop — not on text that may be gone before the next poll.
    expect(await screen.findByRole('button', { name: 'Restore memory' })).toBeInTheDocument()
    await user.clear(screen.getByLabelText('Title'))
    await user.type(screen.getByLabelText('Title'), 'Edited after archiving')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(putBodies()).toEqual([{ title: 'Edited after archiving' }])
  })

  it('re-syncs an open clean editor after restoring in the same panel', async () => {
    const archived = {
      ...detail,
      updated_at: '2026-01-03T11:00:00Z',
      is_obsolete: true,
    }
    const restored = { ...archived, updated_at: '2026-01-04T11:00:00Z', is_obsolete: false }
    let restoredNow = false
    let gets = 0
    installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101/restore',
          handler: () => {
            restoredNow = true
            return jsonResponse({ success: true, plugin_warnings: [] })
          },
        },
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') {
              gets += 1
              return jsonResponse(restoredNow ? restored : archived)
            }
            if (request.method === 'PUT') {
              return jsonResponse({ ...restored, title: 'Edited after restoring' })
            }
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))
    await user.click(screen.getByRole('button', { name: 'Restore memory' }))
    await waitFor(() => expect(gets).toBeGreaterThanOrEqual(2))
    expect(await screen.findByRole('button', { name: 'Mark obsolete' })).toBeInTheDocument()

    await user.clear(screen.getByLabelText('Title'))
    await user.type(screen.getByLabelText('Title'), 'Edited after restoring')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(putBodies()).toEqual([{ title: 'Edited after restoring' }])
  })

  it('refuses to re-split a comma-containing keyword on a genuine edit', async () => {
    const tricky = { ...detail, version: 2, keywords: ['London, UK', 'Paris, FR'] }
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(tricky)
            if (request.method === 'PUT') return jsonResponse({ ...tricky, version: 3 })
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    await openDetail(fetcher)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))
    const keywords = screen.getByLabelText('Keywords')
    await user.clear(keywords)
    await user.type(keywords, 'Paris, FR, London, UK')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(alert).toHaveTextContent(/London, UK/)
    expect(putBodies()).toEqual([])
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()
  })

  it('names confidence when it is cleared instead of silently keeping the old value', async () => {
    const withConfidence = { ...detail, version: 2, confidence: 0.85 }
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(withConfidence)
            if (request.method === 'PUT') {
              return jsonResponse({ ...withConfidence, version: 3, title: 'Retitled' })
            }
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    await openDetail(fetcher)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))
    await user.clear(screen.getByLabelText('Confidence'))
    await user.clear(screen.getByLabelText('Title'))
    await user.type(screen.getByLabelText('Title'), 'Retitled')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(alert).toHaveTextContent(/Confidence/)
    expect(putBodies()).toEqual([])
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()
  })

  it('re-syncs a whitespace-only touch on refresh instead of manufacturing a conflict', async () => {
    const opened = { ...detail, updated_at: '2026-01-03T11:00:00Z' }
    const refreshed = {
      ...opened,
      updated_at: '2026-01-04T11:00:00Z',
      content: 'Refreshed content.',
    }
    let gets = 0
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') {
              gets += 1
              return jsonResponse(gets === 1 ? opened : refreshed)
            }
            if (request.method === 'PUT') {
              return jsonResponse({ ...refreshed, title: 'Retitled' })
            }
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    await openDetail(fetcher)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))
    const title = screen.getByLabelText('Title')
    await user.type(title, ' ')
    await user.click(screen.getByRole('button', { name: 'Refresh graph' }))
    await waitFor(() => expect(screen.getByLabelText('Content')).toHaveValue('Refreshed content.'))
    await user.clear(screen.getByLabelText('Title'))
    await user.type(screen.getByLabelText('Title'), 'Retitled')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(putBodies()).toEqual([{ title: 'Retitled' }])
  })

  it('clears the conflict alert when a reverted draft re-syncs on refresh', async () => {
    const opened = { ...detail, updated_at: '2026-01-03T11:00:00Z' }
    const refreshed = {
      ...opened,
      updated_at: '2026-01-04T11:00:00Z',
      content: 'Refreshed content.',
    }
    let gets = 0
    let puts = 0
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') {
              gets += 1
              return jsonResponse(gets === 1 ? opened : refreshed)
            }
            if (request.method === 'PUT') {
              puts += 1
              return jsonResponse({ ...refreshed, content: 'Draft that will conflict.' })
            }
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
    await user.type(content, 'Draft that will conflict.')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(
      await within(
        await screen.findByRole('complementary', { name: 'Collections dock' }),
      ).findByRole('alert'),
    ).toHaveTextContent('Someone else changed this memory')
    await user.clear(content)
    await user.type(content, detail.content)
    await user.click(screen.getByRole('button', { name: 'Refresh graph' }))
    await waitFor(() => expect(screen.getByLabelText('Content')).toHaveValue('Refreshed content.'))
    expect(
      within(await screen.findByRole('complementary', { name: 'Collections dock' })).queryByRole(
        'alert',
      ),
    ).not.toBeInTheDocument()
    expect(puts).toBe(0)
  })

  it('conflicts instead of overwriting when updated_at changed since the editor opened', async () => {
    const opened = { ...detail, updated_at: '2026-01-01T00:00:00Z' }
    const moved = {
      ...opened,
      updated_at: '2026-01-02T00:00:00Z',
      content: 'Intervening content.',
    }
    let gets = 0
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') {
              gets += 1
              return jsonResponse(gets === 1 ? opened : moved)
            }
            if (request.method === 'PUT')
              return jsonResponse({ ...moved, title: 'Should not save' })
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
    await user.type(content, 'Draft on a moved record.')
    await user.click(screen.getByRole('button', { name: 'Refresh graph' }))
    await waitFor(() => expect(gets).toBeGreaterThanOrEqual(2))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(alert).toHaveTextContent('Someone else changed this memory')
    expect(putBodies()).toEqual([])
  })

  it('keeps updated_at byte-identical in editor state, microseconds included', async () => {
    // The server sends microseconds, which a JavaScript Date cannot hold:
    // parsing and re-writing this stamp would truncate it to .112Z and make
    // the save-time re-read look like a conflict on every save. The editor
    // must carry the opened record's string through untouched.
    const microsecondStamp = '2025-12-26T09:23:17.112629Z'
    const opened = { ...detail, updated_at: microsecondStamp }
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(opened)
            if (request.method === 'PUT')
              return jsonResponse({ ...opened, title: 'Retitled with microseconds intact' })
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    await openDetail(fetcher)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))
    await user.clear(screen.getByLabelText('Title'))
    await user.type(screen.getByLabelText('Title'), 'Retitled with microseconds intact')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(
      within(await screen.findByRole('complementary', { name: 'Collections dock' })).queryByRole(
        'alert',
      ),
    ).not.toBeInTheDocument()
    expect(putBodies()).toEqual([{ title: 'Retitled with microseconds intact' }])
  })

  it('refuses non-decimal link ids by name instead of linking the converted value', async () => {
    const fetcher = installFetchStub(routes())
    await openDetail(fetcher)
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Link memory ids'), '1e3, abc, 2147483648')
    await user.click(screen.getByRole('button', { name: 'Review' }))
    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(alert).toHaveTextContent(/1e3/)
    expect(alert).toHaveTextContent(/abc/)
    expect(alert).toHaveTextContent(/2147483648/)
    const posts = fetcher.requests.filter((request) => request.method === 'POST')
    expect(posts).toEqual([])
  })

  it('blocks an out-of-range superseded-by id instead of enabling confirm', async () => {
    const fetcher = installFetchStub(routes())
    await openDetail(fetcher)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Mark obsolete' }))
    const confirm = screen.getByRole('form', { name: 'Mark memory obsolete' })
    await user.type(within(confirm).getByLabelText('Reason'), 'Replaced')
    await user.type(
      within(confirm).getByLabelText('Superseded by memory id (optional)'),
      '2147483648',
    )
    expect(within(confirm).getByRole('button', { name: 'Mark obsolete' })).toBeDisabled()
  })

  it('keeps the saved confirmation after the refetch settles and clears it on the next edit', async () => {
    const versioned = { ...detail, version: 3 }
    const savedRecord = { ...versioned, version: 4, title: 'Saved once' }
    let gets = 0
    let puts = 0
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') {
              gets += 1
              return jsonResponse(puts === 0 ? versioned : savedRecord)
            }
            if (request.method === 'PUT') {
              puts += 1
              return jsonResponse(savedRecord)
            }
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    await openDetail(fetcher)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))
    await user.clear(screen.getByLabelText('Title'))
    await user.type(screen.getByLabelText('Title'), 'Saved once')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    // The save-triggered refetch has landed and the editor survived it.
    await waitFor(() => expect(gets).toBeGreaterThanOrEqual(2))
    expect(screen.getByText('Saved.')).toBeInTheDocument()
    // Editing again clears the stale confirmation immediately.
    await user.type(screen.getByLabelText('Title'), 'x')
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()
  })

  it('shows resolved titles in linked rows and the pending-review list', async () => {
    const withLinks = { ...detail, linked_memory_ids: [12] }
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/memories/resolve',
          handler: (request) =>
            jsonResponse({
              memories: titlesFromIds(request.url.searchParams.get('ids')),
            }),
        },
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(withLinks)
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    await openDetail(fetcher)

    expect((await screen.findAllByText(/Linked memory title 12/)).length).toBeGreaterThanOrEqual(1)
    // Both the read-only linked field and the write link panel render #12.
    expect(screen.getAllByText('#12')).toHaveLength(2)
    expect(screen.queryByText('Memory #12')).not.toBeInTheDocument()
    expect(
      fetcher.requests.filter((r) => r.url.pathname === '/api/v1/memories/resolve'),
    ).toHaveLength(1)

    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Link memory ids'), '34')
    await user.click(screen.getByRole('button', { name: 'Review' }))
    expect(await screen.findByText('Linked memory title 34')).toBeInTheDocument()
    expect(screen.getByText('#34')).toBeInTheDocument()
  })

  it('shows the new title after a server-side rename when the user refreshes', async () => {
    const linkedDetail = memory(101, { ...detail, linked_memory_ids: [12] })
    let serverTitle = 'Old title 12'
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/memories/resolve',
          handler: (request) =>
            jsonResponse({
              memories: titlesFromIds(request.url.searchParams.get('ids')).map((entry) => ({
                ...entry,
                title: entry.id === 12 ? serverTitle : entry.title,
              })),
            }),
        },
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(linkedDetail)
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    await openDetail(fetcher)
    expect((await screen.findAllByText('Old title 12')).length).toBeGreaterThanOrEqual(1)
    const resolveCount = () =>
      fetcher.requests.filter((r) => r.url.pathname === '/api/v1/memories/resolve').length
    const resolvesBefore = resolveCount()
    expect(resolvesBefore).toBeGreaterThanOrEqual(1)

    serverTitle = 'New title 12'
    await userEvent.setup().click(screen.getByRole('button', { name: 'Refresh graph' }))

    expect((await screen.findAllByText('New title 12')).length).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText('Old title 12')).not.toBeInTheDocument()
    expect(resolveCount()).toBeGreaterThan(resolvesBefore)
  })

  it('refreshes the selected detail from the Refresh graph control', async () => {
    const fetcher = installFetchStub(routes())
    await openDetail(fetcher)
    const detailCount = () =>
      fetcher.requests.filter(
        (r) => r.url.pathname === '/api/v1/memories/101' && r.method === 'GET',
      ).length
    const detailsBefore = detailCount()
    expect(detailsBefore).toBeGreaterThanOrEqual(1)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Refresh graph' }))
    await waitFor(() => expect(detailCount()).toBeGreaterThan(detailsBefore))
  })

  it('shows a visible scope label on the refresh control at any width', async () => {
    const fetcher = installFetchStub(routes())
    await openDetail(fetcher)
    const button = screen.getByRole('button', { name: 'Refresh graph' })
    expect(button).toHaveAttribute('aria-label', 'Refresh graph')
    expect(button).toHaveAttribute('title', 'Refresh graph')
  })

  it('keeps the numeric id in linked rows when the title lookup fails', async () => {
    const withLinks = { ...detail, linked_memory_ids: [12] }
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/memories/resolve',
          handler: () => jsonResponse({ error: 'boom' }, 500),
        },
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(withLinks)
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    await openDetail(fetcher)
    expect(await screen.findByText('Memory #12')).toBeInTheDocument()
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

    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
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

  it('keeps the restore confirmation and warnings after the refetch unmounts the archived panel', async () => {
    const archived = memory(101, { ...detail, is_obsolete: true })
    const live = memory(101, { ...detail, is_obsolete: false })
    let restoredNow = false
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
          if (request.method === 'GET') return jsonResponse(restoredNow ? live : archived)
          return jsonResponse({ error: 'unexpected write in this test' }, 500)
        },
      },
      {
        match: '/api/v1/memories/101/restore',
        handler: () => {
          restoredNow = true
          return jsonResponse({
            success: true,
            plugin_warnings: [{ outcome: 'warn', message: 'Restored with a warning.', code: null }],
          })
        },
      },
    ])
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Restore memory' }))
    // The refetched record is live again, so the archived panel is gone;
    // the confirmation and its warnings must survive that switch.
    expect(await screen.findByRole('button', { name: 'Mark obsolete' })).toBeInTheDocument()
    expect(await screen.findByText('Restored with a warning.')).toBeInTheDocument()
    expect(screen.getByText('Restored.')).toBeInTheDocument()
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

    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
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
    expect(within(review).getByText(/#12/)).toBeInTheDocument()
    expect(within(review).getByText(/#34/)).toBeInTheDocument()
    expect(within(review).getByRole('button', { name: 'Add 2 links' })).toBeInTheDocument()
    expect(fetcher.requests.some((request) => request.method === 'POST')).toBe(false)

    await user.click(within(review).getByRole('button', { name: 'Add 2 links' }))
    await waitFor(() => {
      expect(fetcher.requests.some((request) => request.method === 'POST')).toBe(true)
    })
    expect(postBodies()).toEqual([{ related_ids: [12, 34] }])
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
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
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
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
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
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))
    await user.clear(screen.getByLabelText('Title'))
    await user.type(screen.getByLabelText('Title'), 'x')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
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
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })
    expect(screen.getByText(/Write mode is on/)).toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))
    await user.clear(screen.getByLabelText('Content'))
    await user.type(screen.getByLabelText('Content'), 'Draft that must survive a lock.')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(alert).toHaveTextContent(WRITES_DISABLED_MESSAGE)
    expect(alert).toHaveTextContent('Nothing was changed. Your edits are still in the form.')
    // The gate lowered instead of replacing the app: the banner and toggle
    // are gone, the draft is intact, and no access error took the screen.
    await waitFor(() => {
      expect(screen.queryByText(/Write mode is on/)).not.toBeInTheDocument()
    })
    expect(screen.queryByText(/Access denied/)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Content')).toHaveValue('Draft that must survive a lock.')
    expect(screen.queryByRole('button', { name: 'Turn off write mode' })).not.toBeInTheDocument()
    expect(screen.getByText(/Read-only preview/)).toBeInTheDocument()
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
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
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
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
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
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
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
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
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
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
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
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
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

  it('shows plugin warnings from a successful unlink', async () => {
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
        handler: () =>
          jsonResponse({
            success: true,
            plugin_warnings: [{ outcome: 'warn', message: 'Unlinked with a warning.', code: null }],
          }),
      },
    ])
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Remove' }))
    await user.click(screen.getByRole('button', { name: 'Confirm remove' }))
    expect(await screen.findByText('Unlinked with a warning.')).toBeInTheDocument()
  })

  it('clears a stale link preview when the input changes', async () => {
    installFetchStub(routes([]))
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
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
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })
    expect(screen.getByText(/Write mode is on/)).toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Turn off write mode' }))

    await waitFor(() => {
      expect(screen.queryByText(/Write mode is on/)).not.toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Turn on write mode' })).toBeInTheDocument()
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
    expect(screen.getByRole('button', { name: 'Turn off write mode' })).toBeInTheDocument()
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
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Remove' }))
    await user.click(screen.getByRole('button', { name: 'Confirm remove' }))

    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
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
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Restore memory' }))

    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(alert).toHaveTextContent('Restore refused by policy')
    expect(alert).toHaveTextContent('The memory is still archived.')
    expect(alert).not.toHaveTextContent('Nothing was changed')
  })

  it('does not claim nothing changed when a save fails without a response', async () => {
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(detail)
            if (request.method === 'PUT') throw new TypeError('Failed to fetch')
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    await openDetail(fetcher)

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))
    await user.clear(screen.getByLabelText('Content'))
    await user.type(screen.getByLabelText('Content'), 'Edited prose lost in transit.')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(alert).toHaveTextContent('Failed to fetch')
    expect(alert).toHaveTextContent('could not confirm whether this was saved')
    expect(alert).toHaveTextContent('may have been saved before the response was lost')
    expect(alert).toHaveTextContent('still in the form')
    expect(alert).not.toHaveTextContent('Nothing was changed')
    expect(screen.getByLabelText('Content')).toHaveValue('Edited prose lost in transit.')
  })

  it('does not claim nothing changed when a save response cannot be read', async () => {
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(detail)
            if (request.method === 'PUT') {
              return new Response('not json', {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
              })
            }
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    await openDetail(fetcher)

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))
    await user.clear(screen.getByLabelText('Content'))
    await user.type(screen.getByLabelText('Content'), 'Edited prose with an unreadable reply.')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(alert).toHaveTextContent('could not confirm whether this was saved')
    expect(alert).toHaveTextContent('may have been saved before the response was lost')
    expect(alert).not.toHaveTextContent('Nothing was changed')
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Content')).toHaveValue('Edited prose with an unreadable reply.')
  })

  it('says the memory was not archived when the server refuses an archive', async () => {
    installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(detail)
            if (request.method === 'DELETE') {
              return jsonResponse({ error: 'Archive refused by policy' }, 400)
            }
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Mark obsolete' }))
    const confirm = screen.getByRole('form', { name: 'Mark memory obsolete' })
    await user.type(within(confirm).getByLabelText('Reason'), 'Replaced by a newer note')
    await user.click(within(confirm).getByRole('button', { name: 'Mark obsolete' }))

    const alert = await within(confirm).findByRole('alert')
    expect(alert).toHaveTextContent('Archive refused by policy')
    expect(alert).toHaveTextContent(
      'The memory was not archived. Your reason is still in the form.',
    )
    expect(within(confirm).getByLabelText('Reason')).toHaveValue('Replaced by a newer note')
  })

  it('does not claim an archive was refused when it fails without a response', async () => {
    installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(detail)
            if (request.method === 'DELETE') throw new TypeError('Failed to fetch')
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Mark obsolete' }))
    const confirm = screen.getByRole('form', { name: 'Mark memory obsolete' })
    await user.type(within(confirm).getByLabelText('Reason'), 'Replaced by a newer note')
    await user.click(within(confirm).getByRole('button', { name: 'Mark obsolete' }))

    const alert = await within(confirm).findByRole('alert')
    expect(alert).toHaveTextContent('could not confirm whether the memory was archived')
    expect(alert).toHaveTextContent('may have been archived before the response was lost')
    expect(alert).toHaveTextContent('still in the form')
    expect(alert).not.toHaveTextContent('The memory was not archived.')
    expect(within(confirm).getByLabelText('Reason')).toHaveValue('Replaced by a newer note')
  })

  it('does not claim a memory is still archived when a restore fails without a response', async () => {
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
        handler: () => {
          throw new TypeError('Failed to fetch')
        },
      },
    ])
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Restore memory' }))

    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(alert).toHaveTextContent('could not confirm whether the memory was restored')
    expect(alert).toHaveTextContent('may have been restored before the response was lost')
    expect(alert).not.toHaveTextContent('The memory is still archived.')
  })

  it('says nothing was linked when the server refuses a link', async () => {
    installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101/links',
          handler: () => jsonResponse({ error: 'Link refused by policy' }, 400),
        },
      ]),
    )
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Link memory ids'), '12')
    await user.click(screen.getByRole('button', { name: 'Review' }))
    await user.click(screen.getByRole('button', { name: 'Add link' }))

    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(alert).toHaveTextContent('Link refused by policy')
    expect(alert).toHaveTextContent('Nothing was linked. Your ids are still in the input.')
    expect(screen.getByLabelText('Link memory ids')).toHaveValue('12')
  })

  it('does not claim nothing was linked when a link fails without a response', async () => {
    installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101/links',
          handler: () => {
            throw new TypeError('Failed to fetch')
          },
        },
      ]),
    )
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Link memory ids'), '12')
    await user.click(screen.getByRole('button', { name: 'Review' }))
    await user.click(screen.getByRole('button', { name: 'Add link' }))

    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(alert).toHaveTextContent('could not confirm whether any links were created')
    expect(alert).toHaveTextContent('may have been created before the response was lost')
    expect(alert).toHaveTextContent('still in the input')
    expect(alert).not.toHaveTextContent('Nothing was linked.')
    expect(screen.getByLabelText('Link memory ids')).toHaveValue('12')
  })

  it('does not claim a link is still there when an unlink fails without a response', async () => {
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
        handler: () => {
          throw new TypeError('Failed to fetch')
        },
      },
    ])
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Remove' }))
    await user.click(screen.getByRole('button', { name: 'Confirm remove' }))

    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(alert).toHaveTextContent('could not confirm whether the link was removed')
    expect(alert).toHaveTextContent('may have been removed before the response was lost')
    expect(alert).not.toHaveTextContent('The link is still there.')
  })

  it('creates a memory posting every create field including provenance and associations', async () => {
    const created = memory(202, { title: 'Created memory' })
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
        handler: (request) => {
          if (request.method === 'POST') {
            return jsonResponse({ id: 202, title: 'Created memory', plugin_warnings: [] }, 201)
          }
          return jsonResponse({ memories: [detail], total: 1, limit: 20, offset: 0 })
        },
      },
      {
        match: '/api/v1/memories/202',
        handler: () => jsonResponse(created),
      },
    ])
    window.history.replaceState(null, '', '/#/memories')
    render(<App />)
    expect(await screen.findByRole('link', { name: detail.title })).toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'New memory' }))
    const form = screen.getByRole('form', { name: 'New memory' })
    await user.type(within(form).getByLabelText('Title'), 'Created memory')
    await user.type(within(form).getByLabelText('Content'), 'Created content.')
    await user.type(within(form).getByLabelText('Context'), 'Why it matters.')
    await user.selectOptions(within(form).getByLabelText('Importance'), '8')
    await user.type(within(form).getByLabelText('Keywords'), 'alpha, beta')
    await user.type(within(form).getByLabelText('Tags'), 'fixture, write')
    await user.type(within(form).getByLabelText('Project ids'), '7')
    await user.type(within(form).getByLabelText('Code artifact ids'), '21')
    await user.type(within(form).getByLabelText('Document ids'), '22')
    await user.type(within(form).getByLabelText('File ids'), '23')
    await user.type(within(form).getByLabelText('Skill ids'), '24')
    await user.type(within(form).getByLabelText('Source repo'), 'owner/repo')
    await user.type(within(form).getByLabelText('Source files'), 'src/a.ts, src/b.ts')
    await user.type(within(form).getByLabelText('Source URL'), 'https://example.com/spec')
    await user.type(within(form).getByLabelText('Confidence'), '0.8')
    await user.type(within(form).getByLabelText('Encoding agent'), 'test-agent')
    await user.type(within(form).getByLabelText('Encoding version'), '3')
    await user.type(within(form).getByLabelText('Agent id'), 'agent-1')
    await user.type(within(form).getByLabelText('Agent version'), '1.2')
    await user.type(within(form).getByLabelText('Agent model'), 'test-model')
    await user.click(within(form).getByRole('button', { name: 'Create memory' }))

    expect(await screen.findByRole('heading', { name: 'Created memory' })).toBeInTheDocument()
    const posts = fetcher.requests.filter((request) => request.method === 'POST')
    expect(posts).toHaveLength(1)
    expect(posts[0]?.url.pathname).toBe('/api/v1/memories')
    // The whole create body, asserted literally field by field: dropping any
    // provenance or association field on the floor fails this test.
    expect(postBodies()).toEqual([
      {
        title: 'Created memory',
        content: 'Created content.',
        context: 'Why it matters.',
        keywords: ['alpha', 'beta'],
        tags: ['fixture', 'write'],
        importance: 8,
        project_ids: [7],
        code_artifact_ids: [21],
        document_ids: [22],
        file_ids: [23],
        skill_ids: [24],
        source_repo: 'owner/repo',
        source_files: ['src/a.ts', 'src/b.ts'],
        source_url: 'https://example.com/spec',
        confidence: 0.8,
        encoding_agent: 'test-agent',
        encoding_version: '3',
        agent_id: 'agent-1',
        agent_version: '1.2',
        agent_model: 'test-model',
      },
    ])
  })

  it('omits empty optional fields on create instead of sending blank strings', async () => {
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
        handler: (request) => {
          if (request.method === 'POST') {
            return jsonResponse({ id: 203, title: 'Bare memory', plugin_warnings: [] }, 201)
          }
          return jsonResponse({ memories: [detail], total: 1, limit: 20, offset: 0 })
        },
      },
      {
        match: '/api/v1/memories/203',
        handler: () => jsonResponse(memory(203, { title: 'Bare memory' })),
      },
    ])
    window.history.replaceState(null, '', '/#/memories')
    render(<App />)
    expect(await screen.findByRole('link', { name: detail.title })).toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'New memory' }))
    const form = screen.getByRole('form', { name: 'New memory' })
    await user.type(within(form).getByLabelText('Title'), 'Bare memory')
    await user.type(within(form).getByLabelText('Content'), 'Bare content.')
    await user.click(within(form).getByRole('button', { name: 'Create memory' }))

    expect(await screen.findByRole('heading', { name: 'Bare memory' })).toBeInTheDocument()
    // Context, keywords and tags are required by the server validator, so
    // they are sent (empty validates, missing does not). Every optional
    // field is absent instead of an empty string or an empty list.
    expect(postBodies()).toEqual([
      {
        title: 'Bare memory',
        content: 'Bare content.',
        context: '',
        keywords: [],
        tags: [],
        importance: 7,
      },
    ])
    const body = postBodies()[0] as Record<string, unknown>
    // A create has nothing to conflict against yet: no version token is sent.
    expect(body).not.toHaveProperty('version')
    for (const field of [
      'project_ids',
      'code_artifact_ids',
      'document_ids',
      'file_ids',
      'skill_ids',
      'source_repo',
      'source_files',
      'source_url',
      'confidence',
      'encoding_agent',
      'encoding_version',
      'agent_id',
      'agent_version',
      'agent_model',
    ]) {
      expect(body).not.toHaveProperty(field)
    }
  })

  it('reports the archive outcome as marking obsolete', async () => {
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
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
    render(<App />)
    await screen.findByRole('heading', { name: detail.title })

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Mark obsolete' }))
    const confirm = screen.getByRole('form', { name: 'Mark memory obsolete' })
    expect(within(confirm).getByText(/stays in the database/)).toBeVisible()
    await user.type(within(confirm).getByLabelText('Reason'), 'Replaced by a newer note')
    await user.click(within(confirm).getByRole('button', { name: 'Mark obsolete' }))

    await waitFor(() => {
      expect(deleteBodies()).toEqual([{ reason: 'Replaced by a newer note', superseded_by: null }])
    })
  })

  it('shows skill associations on edit and sends changed skill_ids', async () => {
    const withSkills = { ...detail, skill_ids: [24] }
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(withSkills)
            if (request.method === 'PUT')
              return jsonResponse({ ...withSkills, title: 'Retitled', skill_ids: [25] })
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    await openDetail(fetcher)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))
    const skillIds = screen.getByLabelText('Skill ids')
    expect(skillIds).toHaveValue('24')
    await user.clear(skillIds)
    await user.type(skillIds, '25')
    await user.clear(screen.getByLabelText('Title'))
    await user.type(screen.getByLabelText('Title'), 'Retitled')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(putBodies()).toEqual([{ title: 'Retitled', skill_ids: [25] }])
  })

  it('shows a field-named error and keeps the draft when the server rejects skill_ids', async () => {
    const withSkills = { ...detail, skill_ids: [24] }
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/memories/101',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(withSkills)
            if (request.method === 'PUT') {
              return jsonResponse({ error: [{ loc: ['skill_ids'], msg: 'Unknown skill id' }] }, 400)
            }
            return jsonResponse({ error: 'unexpected write in this test' }, 500)
          },
        },
      ]),
    )
    await openDetail(fetcher)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))
    const skillIds = screen.getByLabelText('Skill ids')
    await user.clear(skillIds)
    await user.type(skillIds, '999')
    await user.clear(screen.getByLabelText('Title'))
    await user.type(screen.getByLabelText('Title'), 'Retitled')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(alert).toHaveTextContent('skill_ids')
    expect(alert).toHaveTextContent('Unknown skill id')
    expect(alert).toHaveTextContent('Nothing was changed')
    expect(screen.getByLabelText('Title')).toHaveValue('Retitled')
    expect(screen.getByLabelText('Skill ids')).toHaveValue('999')
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()
    expect(putBodies()).toEqual([{ title: 'Retitled', skill_ids: [999] }])
  })

  it('round-trips provenance and associations through the editor', async () => {
    const sourced = memory(101, {
      title: 'Sourced memory',
      content: 'Sourced content.',
      context: null,
      keywords: ['alpha'],
      tags: ['fixture'],
      importance: 6,
      project_ids: [7],
      code_artifact_ids: [21],
      document_ids: [],
      file_ids: [23],
      skill_ids: [],
      source_repo: 'owner/repo',
      source_files: ['src/a.ts'],
      source_url: 'https://example.com/spec',
      confidence: 0.4,
      encoding_agent: 'old-agent',
      encoding_version: '1',
      agent_id: 'agent-1',
      agent_version: '0.9',
      agent_model: 'old-model',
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
        handler: () => jsonResponse({ memories: [sourced], total: 1, limit: 20, offset: 0 }),
      },
      {
        match: '/api/v1/memories/101',
        handler: (request) => {
          if (request.method === 'GET') return jsonResponse(sourced)
          if (request.method === 'PUT') {
            return jsonResponse({
              ...sourced,
              source_repo: 'owner/new-repo',
              agent_model: 'new-model',
              project_ids: [7, 9],
              confidence: 0.9,
              source_files: ['src/z.ts'],
            })
          }
          return jsonResponse({ error: 'unexpected write in this test' }, 500)
        },
      },
    ])
    window.history.replaceState(null, '', '/#/graph?node=memory_101&browser=memories')
    render(<App />)
    await screen.findByRole('heading', { name: sourced.title })

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit memory' }))
    expect(screen.getByLabelText('Source repo')).toHaveValue('owner/repo')
    expect(screen.getByLabelText('Source files')).toHaveValue('src/a.ts')
    expect(screen.getByLabelText('Source URL')).toHaveValue('https://example.com/spec')
    expect(screen.getByLabelText('Confidence')).toHaveValue(0.4)
    expect(screen.getByLabelText('Encoding agent')).toHaveValue('old-agent')
    expect(screen.getByLabelText('Encoding version')).toHaveValue('1')
    expect(screen.getByLabelText('Agent id')).toHaveValue('agent-1')
    expect(screen.getByLabelText('Agent version')).toHaveValue('0.9')
    expect(screen.getByLabelText('Agent model')).toHaveValue('old-model')
    expect(screen.getByLabelText('Project ids')).toHaveValue('7')
    expect(screen.getByLabelText('Code artifact ids')).toHaveValue('21')
    expect(screen.getByLabelText('File ids')).toHaveValue('23')

    await user.clear(screen.getByLabelText('Source repo'))
    await user.type(screen.getByLabelText('Source repo'), 'owner/new-repo')
    await user.clear(screen.getByLabelText('Agent model'))
    await user.type(screen.getByLabelText('Agent model'), 'new-model')
    await user.clear(screen.getByLabelText('Project ids'))
    await user.type(screen.getByLabelText('Project ids'), '7, 9')
    await user.clear(screen.getByLabelText('Confidence'))
    await user.type(screen.getByLabelText('Confidence'), '0.9')
    await user.clear(screen.getByLabelText('Source files'))
    await user.type(screen.getByLabelText('Source files'), 'src/z.ts')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    // Untouched provenance is not resent; only the fields the author changed.
    expect(putBodies()).toEqual([
      {
        project_ids: [7, 9],
        source_repo: 'owner/new-repo',
        source_files: ['src/z.ts'],
        confidence: 0.9,
        agent_model: 'new-model',
      },
    ])
  })
})
