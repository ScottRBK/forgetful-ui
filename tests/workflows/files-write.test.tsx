import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { resetSessionWriteMode } from '../../src/hooks/useWriteMode'
import { installFetchStub, jsonResponse, pagedResponse, type RouteStub } from '../helpers/fetchStub'
import { project } from '../helpers/synthetic'

const file = {
  id: 75,
  filename: 'notes.txt',
  description: 'A synthetic file.',
  mime_type: 'text/plain',
  size_bytes: 5,
  tags: ['fixture'],
  project_id: 7,
  confidence: 0.5,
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
      match: '/api/v1/files',
      handler: (request) => {
        if (request.method === 'POST') return jsonResponse({ ...file, id: 76 }, 201)
        return pagedResponse([file], request, 'files')
      },
    },
    {
      match: '/api/v1/files/75',
      handler: (request) => {
        if (request.method === 'GET') return jsonResponse(file)
        if (request.method === 'PUT') return jsonResponse({ ...file, description: 'Retitled file' })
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

async function openFile() {
  window.history.replaceState(null, '', '/#/graph?node=file_75&browser=files')
  render(<App />)
  expect(await screen.findByRole('heading', { name: file.filename })).toBeInTheDocument()
}

describe('File write mode', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetSessionWriteMode()
  })

  it('creates a file from uploaded content encoded as base64', async () => {
    window.history.replaceState(null, '', '/#/files')
    installFetchStub(routes())
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'New file' }))
    await user.type(screen.getByLabelText('Filename'), 'hello.txt')
    await user.type(screen.getByLabelText('Description'), 'A greeting file.')
    await user.clear(screen.getByLabelText('MIME type'))
    await user.type(screen.getByLabelText('MIME type'), 'text/plain')
    const upload = screen.getByLabelText('File content')
    await user.upload(upload, new File(['hello'], 'hello.txt', { type: 'text/plain' }))
    await waitFor(() => expect((upload as HTMLInputElement).files).toHaveLength(1))
    await user.click(screen.getByRole('button', { name: 'Create file' }))
    await waitFor(() => expect(bodies('POST')).toHaveLength(1))
    const body = bodies('POST')[0] as Record<string, unknown>
    expect(body).toMatchObject({
      filename: 'hello.txt',
      description: 'A greeting file.',
      mime_type: 'text/plain',
      data: 'aGVsbG8=',
    })
    expect(body).not.toHaveProperty('version')
  })

  it('sets filename and mime type from the picked file browser type', async () => {
    window.history.replaceState(null, '', '/#/files')
    installFetchStub(routes())
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'New file' }))
    const upload = screen.getByLabelText('File content')
    await user.upload(upload, new File(['# notes'], 'notes.md', { type: 'text/markdown' }))
    await waitFor(() => expect((upload as HTMLInputElement).files).toHaveLength(1))
    await waitFor(() => expect(screen.getByLabelText('Filename')).toHaveValue('notes.md'))
    expect(screen.getByLabelText('MIME type')).toHaveValue('text/markdown')
    await user.type(screen.getByLabelText('Description'), 'Markdown notes.')
    await user.click(screen.getByRole('button', { name: 'Create file' }))
    await waitFor(() => expect(bodies('POST')).toHaveLength(1))
    const body = bodies('POST')[0] as Record<string, unknown>
    expect(body).toMatchObject({ filename: 'notes.md', mime_type: 'text/markdown' })
  })

  it('leaves the mime field alone when the picker reports an empty type', async () => {
    window.history.replaceState(null, '', '/#/files')
    installFetchStub(routes())
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'New file' }))
    const upload = screen.getByLabelText('File content')
    await user.upload(upload, new File(['{}'], 'data.json', { type: '' }))
    await waitFor(() => expect((upload as HTMLInputElement).files).toHaveLength(1))
    await waitFor(() => expect(screen.getByLabelText('Filename')).toHaveValue('data.json'))
    expect(screen.getByLabelText('MIME type')).toHaveValue('')
  })

  it('does not clobber a typed filename when a file is picked', async () => {
    window.history.replaceState(null, '', '/#/files')
    installFetchStub(routes())
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'New file' }))
    await user.type(screen.getByLabelText('Filename'), 'typed.pdf')
    const upload = screen.getByLabelText('File content')
    await user.upload(upload, new File(['# notes'], 'notes.md', { type: 'text/markdown' }))
    await waitFor(() => expect((upload as HTMLInputElement).files).toHaveLength(1))
    await waitFor(() => expect(screen.getByLabelText('MIME type')).toHaveValue('text/markdown'))
    expect(screen.getByLabelText('Filename')).toHaveValue('typed.pdf')
  })

  it('never overwrites a hand-typed mime type when a file is picked', async () => {
    window.history.replaceState(null, '', '/#/files')
    installFetchStub(routes())
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'New file' }))
    await user.type(screen.getByLabelText('MIME type'), 'application/x-custom')
    const upload = screen.getByLabelText('File content')
    await user.upload(upload, new File(['{}'], 'data.json', { type: 'application/json' }))
    await waitFor(() => expect((upload as HTMLInputElement).files).toHaveLength(1))
    await waitFor(() => expect(screen.getByLabelText('Filename')).toHaveValue('data.json'))
    expect(screen.getByLabelText('MIME type')).toHaveValue('application/x-custom')
  })

  it('refuses to create when the mime type is empty at submit time', async () => {
    window.history.replaceState(null, '', '/#/files')
    installFetchStub(routes())
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'New file' }))
    await user.type(screen.getByLabelText('Filename'), 'notes.md')
    await user.type(screen.getByLabelText('Description'), 'Markdown notes.')
    const upload = screen.getByLabelText('File content')
    await user.upload(upload, new File(['# notes'], 'notes.md', { type: '' }))
    await waitFor(() => expect((upload as HTMLInputElement).files).toHaveLength(1))
    await user.click(screen.getByRole('button', { name: 'Create file' }))
    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(alert).toHaveTextContent('MIME type is required')
    expect(alert).toHaveTextContent('Nothing was created')
    expect(bodies('POST')).toEqual([])
  })

  it('saves only changed metadata and sends no content when untouched', async () => {
    installFetchStub(routes())
    await openFile()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit file' }))
    await user.clear(screen.getByLabelText('Description'))
    await user.type(screen.getByLabelText('Description'), 'Retitled file')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(bodies('PUT')).toEqual([{ description: 'Retitled file' }])
  })

  it('deletes only after its own permanent-delete confirmation', async () => {
    const fetcher = installFetchStub(routes())
    await openFile()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Delete file' }))
    expect(screen.getByText(/permanently.*cannot be undone/i)).toBeInTheDocument()
    expect(fetcher.requests.filter((r) => r.method === 'DELETE')).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Delete permanently' }))
    await waitFor(() =>
      expect(fetcher.requests.filter((r) => r.method === 'DELETE')).toHaveLength(1),
    )
  })

  it('offers no write controls when writes are not advertised', async () => {
    installFetchStub(routes([], false))
    await openFile()
    expect(screen.queryByRole('button', { name: 'Edit file' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete file' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New file' })).not.toBeInTheDocument()
  })

  it('shows a conflict and sends no update when updated_at changed before save', async () => {
    const moved = { ...file, updated_at: '2026-01-03T00:00:00Z', filename: 'intervening.txt' }
    let serverMoved = false
    installFetchStub(
      routes([
        {
          match: '/api/v1/files/75',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(serverMoved ? moved : file)
            if (request.method === 'PUT')
              return jsonResponse({ ...file, filename: 'stale-name.txt' })
            return jsonResponse({ error: 'unexpected' }, 500)
          },
        },
      ]),
    )
    await openFile()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit file' }))
    await user.clear(screen.getByLabelText('Filename'))
    await user.type(screen.getByLabelText('Filename'), 'stale-name.txt')
    serverMoved = true
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    const conflictAlert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(conflictAlert).toHaveTextContent('Someone else changed this file since you opened it.')
    expect(screen.getByLabelText('Filename')).toHaveValue('stale-name.txt')
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()
    expect(bodies('PUT')).toEqual([])
  })
})
