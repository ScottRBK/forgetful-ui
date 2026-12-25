import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { resetSessionWriteMode } from '../../src/hooks/useWriteMode'
import { installFetchStub, jsonResponse, pagedResponse, type RouteStub } from '../helpers/fetchStub'
import { project } from '../helpers/synthetic'

const projectRecord = {
  ...project(7, 'Synthetic project'),
  description: 'A synthetic description.',
  notes: 'Synthetic notes.',
  project_type: 'development',
  status: 'active',
  repo_name: 'synthetic/repo',
  last_encoding_point: '2026-01-01T00:00:00Z',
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
      handler: (request) => {
        if (request.method === 'POST') return jsonResponse({ ...projectRecord, id: 8 }, 201)
        return pagedResponse([projectRecord], request, 'projects')
      },
    },
    {
      match: '/api/v1/projects/7',
      handler: (request) => {
        if (request.method === 'GET') return jsonResponse(projectRecord)
        if (request.method === 'PUT')
          return jsonResponse({ ...projectRecord, name: 'Renamed project' })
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

async function openProject() {
  window.history.replaceState(null, '', '/#/graph?node=project_7&browser=projects')
  render(<App />)
  expect(await screen.findByRole('heading', { name: projectRecord.name })).toBeInTheDocument()
}

describe('Project write mode', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetSessionWriteMode()
  })

  it('creates a project posting name and only the set optional fields', async () => {
    window.history.replaceState(null, '', '/#/projects')
    installFetchStub(routes())
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'New project' }))
    await user.type(screen.getByLabelText('Name'), 'Created project')
    await user.type(screen.getByLabelText('Description'), 'A created description.')
    await user.type(screen.getByLabelText('Repository name'), 'owner/repo')
    await user.selectOptions(screen.getByLabelText('Project type'), 'work')
    await user.click(screen.getByRole('button', { name: 'Create project' }))
    await waitFor(() => expect(bodies('POST')).toHaveLength(1))
    const body = bodies('POST')[0] as Record<string, unknown>
    expect(body).toMatchObject({
      name: 'Created project',
      description: 'A created description.',
      repo_name: 'owner/repo',
      project_type: 'work',
    })
    expect(body).not.toHaveProperty('status')
    expect(body).not.toHaveProperty('notes')
    expect(body).not.toHaveProperty('memory_count')
    expect(body).not.toHaveProperty('last_encoding_point')
    expect(body).not.toHaveProperty('updated_at')
  })

  it('refuses to create a project without a project type', async () => {
    window.history.replaceState(null, '', '/#/projects')
    installFetchStub(routes())
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'New project' }))
    await user.type(screen.getByLabelText('Name'), 'Created project')
    await user.click(screen.getByRole('button', { name: 'Create project' }))
    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(alert).toHaveTextContent('Project type is required')
    expect(alert).toHaveTextContent('Nothing was created')
    expect(bodies('POST')).toEqual([])
    const select = screen.getByLabelText('Project type') as HTMLSelectElement
    expect(Array.from(select.options).map((option) => option.value)).toContain('personal')
    expect(Array.from(select.options).map((option) => option.value)).toContain('open-source')
  })

  it('edits only changed fields', async () => {
    installFetchStub(routes())
    await openProject()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit project' }))
    await user.clear(screen.getByLabelText('Name'))
    await user.type(screen.getByLabelText('Name'), 'Renamed project')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(bodies('PUT')).toEqual([{ name: 'Renamed project' }])
  })

  it('shows a conflict and sends no update when updated_at changed before save', async () => {
    const moved = {
      ...projectRecord,
      updated_at: '2026-01-03T00:00:00Z',
      name: 'Intervening name.',
    }
    let serverMoved = false
    installFetchStub(
      routes([
        {
          match: '/api/v1/projects/7',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(serverMoved ? moved : projectRecord)
            if (request.method === 'PUT')
              return jsonResponse({ ...projectRecord, name: 'Renamed project' })
            return jsonResponse({ error: 'unexpected' }, 500)
          },
        },
      ]),
    )
    await openProject()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit project' }))
    await user.clear(screen.getByLabelText('Name'))
    await user.type(screen.getByLabelText('Name'), 'Renamed project')
    serverMoved = true
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    const conflictAlert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(conflictAlert).toHaveTextContent(
      'Someone else changed this project since you opened it.',
    )
    expect(screen.getByLabelText('Name')).toHaveValue('Renamed project')
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()
    expect(bodies('PUT')).toEqual([])
  })

  it('reloads the latest record on request after a conflict and then saves', async () => {
    const moved = {
      ...projectRecord,
      updated_at: '2026-01-03T00:00:00Z',
      name: 'Intervening name.',
    }
    let serverMoved = false
    installFetchStub(
      routes([
        {
          match: '/api/v1/projects/7',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(serverMoved ? moved : projectRecord)
            if (request.method === 'PUT')
              return jsonResponse({ ...moved, name: 'Reloaded and saved' })
            return jsonResponse({ error: 'unexpected' }, 500)
          },
        },
      ]),
    )
    await openProject()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit project' }))
    await user.clear(screen.getByLabelText('Name'))
    await user.type(screen.getByLabelText('Name'), 'My unsaved name.')
    serverMoved = true
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(
      await within(
        await screen.findByRole('complementary', { name: 'Collections dock' }),
      ).findByRole('alert'),
    ).toHaveTextContent('Someone else changed this project')
    await user.click(screen.getByRole('button', { name: /Discard my edits and reload/ }))
    expect(await screen.findByLabelText('Name')).toHaveValue('Intervening name.')
    await user.clear(screen.getByLabelText('Name'))
    await user.type(screen.getByLabelText('Name'), 'Reloaded and saved')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(bodies('PUT')).toEqual([{ name: 'Reloaded and saved' }])
  })

  it('reports honestly when a save outcome cannot be confirmed', async () => {
    installFetchStub(
      routes([
        {
          match: '/api/v1/projects/7',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(projectRecord)
            if (request.method === 'PUT') return jsonResponse({ error: 'boom' }, 500)
            return jsonResponse({ error: 'unexpected' }, 500)
          },
        },
      ]),
    )
    await openProject()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit project' }))
    await user.clear(screen.getByLabelText('Name'))
    await user.type(screen.getByLabelText('Name'), 'Renamed project')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(alert).toHaveTextContent('boom')
    expect(alert).toHaveTextContent('We could not confirm whether this was saved')
    expect(screen.getByLabelText('Name')).toHaveValue('Renamed project')
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()
  })

  it('deletes only after a confirmation that names the project', async () => {
    const fetcher = installFetchStub(routes())
    await openProject()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Delete project' }))
    expect(
      screen.getByText(/Delete project “Synthetic project” permanently\? This cannot be undone\./),
    ).toBeInTheDocument()
    expect(fetcher.requests.filter((r) => r.method === 'DELETE')).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Delete permanently' }))
    await waitFor(() =>
      expect(fetcher.requests.filter((r) => r.method === 'DELETE')).toHaveLength(1),
    )
  })

  it('offers no write controls when the instance does not advertise writes', async () => {
    installFetchStub(routes([], false))
    await openProject()
    expect(screen.queryByRole('button', { name: 'New project' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit project' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete project' })).not.toBeInTheDocument()
  })

  it('warns before unloading or navigating away from unsaved edits', async () => {
    window.history.replaceState(null, '', '/#/projects')
    installFetchStub(routes())
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'New project' }))
    await user.type(screen.getByLabelText('Name'), 'Unsaved project')

    const unload = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(unload)
    expect(unload.defaultPrevented).toBe(true)

    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)
    window.location.hash = '#/dashboard'
    await waitFor(() => expect(window.location.hash).toContain('#/projects'))
    expect(confirmSpy).toHaveBeenCalled()
    expect(screen.getByLabelText('Name')).toHaveValue('Unsaved project')
  })
})
