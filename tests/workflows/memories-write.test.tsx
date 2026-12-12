import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import App from '../../src/App'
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
})
