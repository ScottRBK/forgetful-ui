import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { resetSessionWriteMode } from '../../src/hooks/useWriteMode'
import { installFetchStub, jsonResponse, pagedResponse, type RouteStub } from '../helpers/fetchStub'
import { project } from '../helpers/synthetic'

const entity = {
  id: 9,
  name: 'Synthetic Entity',
  entity_type: 'Organization',
  custom_type: null,
  notes: 'Synthetic notes.',
  tags: ['fixture'],
  aka: ['SE'],
  project_ids: [7],
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
}

const existingRelationship = {
  id: 77,
  source_entity_id: 9,
  target_entity_id: 12,
  relationship_type: 'works_at',
  strength: 0.5,
  confidence: 0.9,
  metadata: { role: 'old' },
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

interface MutableState {
  linked: number[]
  relationships: (typeof existingRelationship)[]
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
      match: '/api/v1/projects/7',
      handler: () => jsonResponse(project(7, 'Synthetic project')),
    },
    {
      match: '/api/v1/entities',
      handler: (request) => {
        if (request.method === 'POST') return jsonResponse({ ...entity, id: 10 }, 201)
        return pagedResponse([entity], request, 'entities')
      },
    },
    {
      match: '/api/v1/entities/9',
      handler: (request) => {
        if (request.method === 'GET') return jsonResponse(entity)
        if (request.method === 'PUT') return jsonResponse({ ...entity, name: 'Renamed Entity' })
        if (request.method === 'DELETE') return jsonResponse({ success: true, plugin_warnings: [] })
        return jsonResponse({ error: 'unexpected' }, 500)
      },
    },
    {
      match: '/api/v1/entities/9/memories',
      handler: () => jsonResponse({ memory_ids: [], count: 0, memories: [] }),
    },
    {
      match: '/api/v1/entities/9/relationships',
      handler: () => jsonResponse({ relationships: [existingRelationship], total: 1 }),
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

async function openEntity() {
  window.history.replaceState(null, '', '/#/graph?node=entity_9&browser=entities')
  render(<App />)
  expect(await screen.findByRole('heading', { name: entity.name })).toBeInTheDocument()
}

describe('Entity write mode', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetSessionWriteMode()
  })

  it('creates an entity posting name, type and only the set optional fields', async () => {
    window.history.replaceState(null, '', '/#/entities')
    installFetchStub(routes())
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'New entity' }))
    await user.type(screen.getByLabelText('Name'), 'Created Entity')
    await user.selectOptions(screen.getByLabelText('Entity type'), 'Organization')
    await user.type(screen.getByLabelText('Tags'), 'fixture, entity')
    await user.type(screen.getByLabelText('Also known as'), 'CE')
    await user.type(screen.getByLabelText('Project ids'), '7')
    await user.click(screen.getByRole('button', { name: 'Create entity' }))
    await waitFor(() => expect(bodies('POST')).toHaveLength(1))
    const body = bodies('POST')[0] as Record<string, unknown>
    expect(body).toMatchObject({
      name: 'Created Entity',
      entity_type: 'Organization',
      tags: ['fixture', 'entity'],
      aka: ['CE'],
      project_ids: [7],
    })
    expect(body).not.toHaveProperty('custom_type')
    expect(body).not.toHaveProperty('updated_at')
  })

  it('refuses to create an Other entity without a custom type', async () => {
    window.history.replaceState(null, '', '/#/entities')
    installFetchStub(routes())
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'New entity' }))
    await user.type(screen.getByLabelText('Name'), 'Custom Thing')
    await user.selectOptions(screen.getByLabelText('Entity type'), 'Other')
    await user.click(screen.getByRole('button', { name: 'Create entity' }))
    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(alert).toHaveTextContent('Custom type is required')
    expect(bodies('POST')).toEqual([])
  })

  it('edits only changed fields', async () => {
    installFetchStub(routes())
    await openEntity()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit entity' }))
    await user.clear(screen.getByLabelText('Name'))
    await user.type(screen.getByLabelText('Name'), 'Renamed Entity')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(bodies('PUT')).toEqual([{ name: 'Renamed Entity' }])
  })

  it('shows a conflict and sends no update when updated_at changed before save', async () => {
    const moved = { ...entity, updated_at: '2026-01-03T00:00:00Z', name: 'Intervening Entity' }
    let serverMoved = false
    installFetchStub(
      routes([
        {
          match: '/api/v1/entities/9',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(serverMoved ? moved : entity)
            if (request.method === 'PUT') return jsonResponse({ ...entity, name: 'Renamed Entity' })
            return jsonResponse({ error: 'unexpected' }, 500)
          },
        },
      ]),
    )
    await openEntity()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit entity' }))
    await user.clear(screen.getByLabelText('Name'))
    await user.type(screen.getByLabelText('Name'), 'Renamed Entity')
    serverMoved = true
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    const conflictAlert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(conflictAlert).toHaveTextContent('Someone else changed this entity since you opened it.')
    expect(screen.getByLabelText('Name')).toHaveValue('Renamed Entity')
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()
    expect(bodies('PUT')).toEqual([])
  })

  it('deletes only after a confirmation that names the entity', async () => {
    const fetcher = installFetchStub(routes())
    await openEntity()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Delete entity' }))
    expect(
      screen.getByText(/Delete entity “Synthetic Entity” permanently\? This cannot be undone\./),
    ).toBeInTheDocument()
    expect(fetcher.requests.filter((r) => r.method === 'DELETE')).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Delete permanently' }))
    await waitFor(() =>
      expect(
        fetcher.requests.filter(
          (r) => r.method === 'DELETE' && r.url.pathname === '/api/v1/entities/9',
        ),
      ).toHaveLength(1),
    )
  })

  it('links and unlinks a memory from the entity detail', async () => {
    const state: MutableState = { linked: [], relationships: [existingRelationship] }
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/memories/resolve',
          handler: () => jsonResponse({ memories: [{ id: 55, title: 'Memory fifty-five' }] }),
        },
        {
          match: '/api/v1/entities/9/memories',
          handler: (request) => {
            if (request.method === 'POST') {
              state.linked = [55]
              return jsonResponse({ success: true })
            }
            return jsonResponse({
              memory_ids: state.linked,
              count: state.linked.length,
              memories: state.linked.map((id) => ({ id, title: 'Memory fifty-five' })),
            })
          },
        },
        {
          match: '/api/v1/entities/9/memories/55',
          handler: () => {
            state.linked = []
            return jsonResponse({ success: true })
          },
        },
        {
          match: '/api/v1/entities/9/relationships',
          handler: () =>
            jsonResponse({ relationships: state.relationships, total: state.relationships.length }),
        },
      ]),
    )
    await openEntity()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Memory id'), '55')
    expect(await screen.findByText(/Memory fifty-five/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Link memory' }))
    await waitFor(() =>
      expect(
        fetcher.requests.filter(
          (r) => r.method === 'POST' && r.url.pathname === '/api/v1/entities/9/memories',
        ),
      ).toHaveLength(1),
    )
    const linkBody = JSON.parse(
      fetcher.requests.find(
        (r) => r.method === 'POST' && r.url.pathname === '/api/v1/entities/9/memories',
      )?.body ?? '{}',
    ) as unknown
    expect(linkBody).toEqual({ memory_id: 55 })
    const remove = await screen.findByRole('button', { name: /Remove linked memory/ })
    await user.click(remove)
    await user.click(screen.getByRole('button', { name: 'Confirm remove' }))
    await waitFor(() =>
      expect(
        fetcher.requests.filter(
          (r) => r.method === 'DELETE' && r.url.pathname === '/api/v1/entities/9/memories/55',
        ),
      ).toHaveLength(1),
    )
    await waitFor(() => expect(screen.queryByText(/Memory fifty-five/)).not.toBeInTheDocument())
  })

  it('creates, edits and deletes relationships from the entity detail', async () => {
    const state: MutableState = { linked: [], relationships: [existingRelationship] }
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/entities/9/memories',
          handler: () => jsonResponse({ memory_ids: [], count: 0, memories: [] }),
        },
        {
          match: '/api/v1/entities/9/relationships',
          handler: (request) => {
            if (request.method === 'POST') {
              const created = {
                ...existingRelationship,
                id: 78,
                target_entity_id: 12,
                relationship_type: 'manages',
                strength: 0.9,
              }
              state.relationships = [...state.relationships, created]
              return jsonResponse(created, 201)
            }
            return jsonResponse({
              relationships: state.relationships,
              total: state.relationships.length,
            })
          },
        },
        {
          match: '/api/v1/entities/relationships/77',
          handler: (request) => {
            if (request.method === 'PUT') {
              state.relationships = state.relationships.map((r) =>
                r.id === 77 ? { ...r, relationship_type: 'manages' } : r,
              )
              return jsonResponse({ ...existingRelationship, relationship_type: 'manages' })
            }
            return jsonResponse({ error: 'unexpected' }, 500)
          },
        },
        {
          match: '/api/v1/entities/relationships/78',
          handler: () => {
            state.relationships = state.relationships.filter((r) => r.id !== 78)
            return jsonResponse({ success: true, plugin_warnings: [] })
          },
        },
      ]),
    )
    await openEntity()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Target entity id'), '12')
    await user.type(screen.getByLabelText('Relationship type'), 'manages')
    await user.type(screen.getByLabelText('Strength'), '0.9')
    await user.click(screen.getByRole('button', { name: 'Add relationship' }))
    await waitFor(() =>
      expect(
        fetcher.requests.filter(
          (r) => r.method === 'POST' && r.url.pathname === '/api/v1/entities/9/relationships',
        ),
      ).toHaveLength(1),
    )
    const createBody = JSON.parse(
      fetcher.requests.find(
        (r) => r.method === 'POST' && r.url.pathname === '/api/v1/entities/9/relationships',
      )?.body ?? '{}',
    ) as Record<string, unknown>
    expect(createBody).toMatchObject({
      target_entity_id: 12,
      relationship_type: 'manages',
      strength: 0.9,
    })
    expect(createBody).not.toHaveProperty('source_entity_id')

    const existingRow = screen.getByText('works_at').closest('li') as HTMLElement
    await user.click(within(existingRow).getByRole('button', { name: 'Edit relationship' }))
    const typeInput = within(existingRow).getByLabelText('Relationship type')
    await user.clear(typeInput)
    await user.type(typeInput, 'manages')
    await user.click(within(existingRow).getByRole('button', { name: 'Save relationship' }))
    await waitFor(() =>
      expect(
        fetcher.requests.filter(
          (r) => r.method === 'PUT' && r.url.pathname === '/api/v1/entities/relationships/77',
        ),
      ).toHaveLength(1),
    )
    const putBody = JSON.parse(
      fetcher.requests.find(
        (r) => r.method === 'PUT' && r.url.pathname === '/api/v1/entities/relationships/77',
      )?.body ?? '{}',
    ) as unknown
    expect(putBody).toEqual({ relationship_type: 'manages' })

    const managesRows = (await screen.findAllByText('manages'))
      .map((el) => el.closest('li'))
      .filter((li): li is HTMLLIElement => li !== null)
    const createdRow = managesRows[managesRows.length - 1] as HTMLElement
    await user.click(within(createdRow).getByRole('button', { name: 'Delete relationship' }))
    await user.click(within(createdRow).getByRole('button', { name: 'Confirm delete' }))
    await waitFor(() =>
      expect(
        fetcher.requests.filter(
          (r) => r.method === 'DELETE' && r.url.pathname === '/api/v1/entities/relationships/78',
        ),
      ).toHaveLength(1),
    )
  })

  it('offers no write controls when the instance does not advertise writes', async () => {
    installFetchStub(routes([], false))
    await openEntity()
    expect(screen.queryByRole('button', { name: 'New entity' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit entity' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete entity' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Memory id')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Target entity id')).not.toBeInTheDocument()
  })
})
