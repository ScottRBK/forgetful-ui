import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { resetSessionWriteMode } from '../../src/hooks/useWriteMode'
import { installFetchStub, jsonResponse, pagedResponse, type RouteStub } from '../helpers/fetchStub'
import { project } from '../helpers/synthetic'

const artifact = {
  id: 66,
  title: 'Synthetic artifact',
  description: 'A synthetic description.',
  code: 'const x = 1',
  language: 'typescript',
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
      match: '/api/v1/code-artifacts',
      handler: (request) => {
        if (request.method === 'POST') {
          return jsonResponse({ ...artifact, id: 67 }, 201)
        }
        return pagedResponse([artifact], request, 'code_artifacts')
      },
    },
    {
      match: '/api/v1/code-artifacts/67',
      handler: () => jsonResponse({ ...artifact, id: 67 }),
    },
    {
      match: '/api/v1/code-artifacts/66',
      handler: (request) => {
        if (request.method === 'GET') return jsonResponse(artifact)
        if (request.method === 'PUT') return jsonResponse({ ...artifact, title: 'Retitled' })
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

async function openArtifact() {
  window.history.replaceState(null, '', '/#/graph?node=code_artifact_66&browser=code')
  render(<App />)
  expect(await screen.findByRole('heading', { name: artifact.title })).toBeInTheDocument()
}

describe('Code artifact write mode', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetSessionWriteMode()
  })

  it('creates a code artifact posting the full body with no version field', async () => {
    window.history.replaceState(null, '', '/#/code')
    installFetchStub(routes())
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'New code artifact' }))
    screen.getByRole('form', { name: 'New code artifact' })
    await user.type(screen.getByLabelText('Title'), 'Created artifact')
    await user.type(screen.getByLabelText('Description'), 'A created description.')
    await user.type(screen.getByLabelText('Code'), 'const y = 2')
    await user.type(screen.getByLabelText('Language'), 'typescript')
    await user.type(screen.getByLabelText('Project id'), '7')
    await user.click(screen.getByRole('button', { name: 'Create code artifact' }))
    await waitFor(() => expect(bodies('POST')).toHaveLength(1))
    const body = bodies('POST')[0] as Record<string, unknown>
    expect(body).toMatchObject({
      title: 'Created artifact',
      description: 'A created description.',
      code: 'const y = 2',
      language: 'typescript',
      tags: [],
      project_id: 7,
    })
    expect(body).not.toHaveProperty('version')
    expect(await screen.findByRole('heading', { name: artifact.title })).toBeInTheDocument()
  })

  it('saves only changed fields and reports success', async () => {
    installFetchStub(routes())
    await openArtifact()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit code artifact' }))
    await user.clear(screen.getByLabelText('Title'))
    await user.type(screen.getByLabelText('Title'), 'Retitled')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(bodies('PUT')).toEqual([{ title: 'Retitled' }])
  })

  it('deletes only after its own permanent-delete confirmation', async () => {
    const fetcher = installFetchStub(routes())
    await openArtifact()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Delete code artifact' }))
    expect(screen.getByText(/permanently.*cannot be undone/i)).toBeInTheDocument()
    expect(fetcher.requests.filter((r) => r.method === 'DELETE')).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Delete permanently' }))
    await waitFor(() =>
      expect(fetcher.requests.filter((r) => r.method === 'DELETE')).toHaveLength(1),
    )
  })

  it('names an invalid project id before sending anything', async () => {
    installFetchStub(routes())
    await openArtifact()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit code artifact' }))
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
    await openArtifact()
    expect(screen.queryByRole('button', { name: 'Edit code artifact' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete code artifact' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New code artifact' })).not.toBeInTheDocument()
  })

  it('shows a conflict and sends no update when updated_at changed before save', async () => {
    const moved = { ...artifact, updated_at: '2026-01-03T00:00:00Z', title: 'Intervening title.' }
    let serverMoved = false
    installFetchStub(
      routes([
        {
          match: '/api/v1/code-artifacts/66',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(serverMoved ? moved : artifact)
            if (request.method === 'PUT')
              return jsonResponse({ ...artifact, title: 'Stale retitle' })
            return jsonResponse({ error: 'unexpected' }, 500)
          },
        },
      ]),
    )
    await openArtifact()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit code artifact' }))
    await user.clear(screen.getByLabelText('Title'))
    await user.type(screen.getByLabelText('Title'), 'Stale retitle')
    serverMoved = true
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    const conflictAlert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(conflictAlert).toHaveTextContent(
      'Someone else changed this code artifact since you opened it.',
    )
    expect(screen.getByLabelText('Title')).toHaveValue('Stale retitle')
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()
    expect(bodies('PUT')).toEqual([])
  })
})
