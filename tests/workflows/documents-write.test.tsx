import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { resetSessionWriteMode } from '../../src/hooks/useWriteMode'
import { installFetchStub, jsonResponse, pagedResponse, type RouteStub } from '../helpers/fetchStub'
import { project } from '../helpers/synthetic'

const document = {
  id: 55,
  title: 'Synthetic document',
  description: 'A synthetic description.',
  content: 'Original content.',
  document_type: 'markdown',
  filename: 'notes.md',
  size_bytes: 17,
  tags: ['fixture'],
  project_id: 7,
  source_repo: 'owner/repo',
  confidence: 0.85,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
}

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
    ...extra,
    { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
    {
      match: '/api/v1/auth/info',
      handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
    },
    capabilitiesRoute(restWrites),
    {
      match: '/api/v1/projects',
      handler: (request) => pagedResponse([project(7, 'Synthetic project')], request, 'projects'),
    },
    {
      match: '/api/v1/documents',
      handler: (request) => {
        if (request.method === 'POST') {
          return jsonResponse({ ...document, id: 56 }, 201)
        }
        return pagedResponse([document], request, 'documents')
      },
    },
    {
      match: '/api/v1/documents/56',
      handler: () => jsonResponse({ ...document, id: 56 }),
    },
    {
      match: '/api/v1/documents/55',
      handler: (request) => {
        if (request.method === 'GET') return jsonResponse(document)
        if (request.method === 'PUT') return jsonResponse({ ...document, title: 'Retitled' })
        if (request.method === 'DELETE') return jsonResponse({ success: true, plugin_warnings: [] })
        return jsonResponse({ error: 'unexpected' }, 500)
      },
    },
  ]
}

function bodies(method: string): unknown[] {
  return vi
    .mocked(globalThis.fetch)
    .mock.calls.filter((call) => (call[1] as RequestInit | undefined)?.method === method)
    .map((call) => {
      const body = (call[1] as RequestInit | undefined)?.body
      return typeof body === 'string' ? (JSON.parse(body) as unknown) : undefined
    })
}

async function openDocument() {
  window.history.replaceState(null, '', '/#/graph?node=document_55&browser=documents')
  render(<App />)
  expect(await screen.findByRole('heading', { name: document.title })).toBeInTheDocument()
}

describe('Document write mode', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetSessionWriteMode()
  })

  it('creates a document posting the full body with no version field', async () => {
    window.history.replaceState(null, '', '/#/documents')
    installFetchStub(routes())
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'New document' }))
    screen.getByRole('form', { name: 'New document' })
    await user.type(screen.getByLabelText('Title'), 'Created document')
    await user.type(screen.getByLabelText('Description'), 'A created description.')
    await user.type(screen.getByLabelText('Content'), 'Created content.')
    await user.type(screen.getByLabelText('Project id'), '7')
    await user.click(screen.getByRole('button', { name: 'Create document' }))
    await waitFor(() => expect(bodies('POST')).toHaveLength(1))
    const body = bodies('POST')[0] as Record<string, unknown>
    expect(body).toMatchObject({
      title: 'Created document',
      description: 'A created description.',
      content: 'Created content.',
      tags: [],
      project_id: 7,
    })
    expect(body).not.toHaveProperty('version')
    expect(await screen.findByRole('heading', { name: document.title })).toBeInTheDocument()
  })

  it('saves only changed fields and reports success', async () => {
    installFetchStub(routes())
    await openDocument()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit document' }))
    await user.clear(screen.getByLabelText('Title'))
    await user.type(screen.getByLabelText('Title'), 'Retitled')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(bodies('PUT')).toEqual([{ title: 'Retitled' }])
  })

  it('deletes only after its own permanent-delete confirmation', async () => {
    const fetcher = installFetchStub(routes())
    await openDocument()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Delete document' }))
    expect(screen.getByText(/permanently.*cannot be undone/i)).toBeInTheDocument()
    expect(fetcher.requests.filter((r) => r.method === 'DELETE')).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Delete permanently' }))
    await waitFor(() =>
      expect(fetcher.requests.filter((r) => r.method === 'DELETE')).toHaveLength(1),
    )
  })

  it('names an invalid project id before sending anything', async () => {
    installFetchStub(routes())
    await openDocument()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit document' }))
    await user.clear(screen.getByLabelText('Project id'))
    await user.type(screen.getByLabelText('Project id'), '1e3')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(alert).toHaveTextContent(/1e3/)
    expect(bodies('PUT')).toEqual([])
  })

  it('offers no write controls when the instance does not advertise writes', async () => {
    installFetchStub(routes([], false))
    await openDocument()
    expect(screen.queryByRole('button', { name: 'Edit document' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete document' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New document' })).not.toBeInTheDocument()
  })

  it('shows a conflict and sends no update when updated_at changed before save', async () => {
    const moved = { ...document, updated_at: '2026-01-03T00:00:00Z', title: 'Intervening title.' }
    let serverMoved = false
    installFetchStub(
      routes([
        {
          match: '/api/v1/documents/55',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(serverMoved ? moved : document)
            if (request.method === 'PUT')
              return jsonResponse({ ...document, title: 'Stale retitle' })
            return jsonResponse({ error: 'unexpected' }, 500)
          },
        },
      ]),
    )
    await openDocument()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit document' }))
    await user.clear(screen.getByLabelText('Title'))
    await user.type(screen.getByLabelText('Title'), 'Stale retitle')
    serverMoved = true
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    const conflictAlert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(conflictAlert).toHaveTextContent(
      'Someone else changed this document since you opened it.',
    )
    expect(screen.getByLabelText('Title')).toHaveValue('Stale retitle')
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()
    expect(bodies('PUT')).toEqual([])
  })
})
