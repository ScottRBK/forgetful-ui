import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { resetSessionWriteMode } from '../../src/hooks/useWriteMode'
import { installFetchStub, jsonResponse, pagedResponse, type RouteStub } from '../helpers/fetchStub'
import { project } from '../helpers/synthetic'

const paddedContent = '  # Heading\n\nBody with trailing spaces   \n'
const skill = {
  id: 9,
  name: 'synthetic-skill',
  description: 'A synthetic skill.',
  content: paddedContent,
  license: 'MIT',
  compatibility: 'Requires Python 3.14+',
  allowed_tools: ['Read'],
  metadata: { author: 'fixture' },
  tags: ['fixture'],
  importance: 6,
  project_id: 7,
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
      match: '/api/v1/projects/7',
      handler: () => jsonResponse(project(7, 'Synthetic project')),
    },
    {
      match: '/api/v1/skills',
      handler: (request) => {
        if (request.method === 'POST') return jsonResponse({ ...skill, id: 10 }, 201)
        return pagedResponse([skill], request, 'skills')
      },
    },
    {
      match: '/api/v1/skills/9',
      handler: (request) => {
        if (request.method === 'GET') return jsonResponse(skill)
        if (request.method === 'PUT') return jsonResponse({ ...skill, name: 'renamed-skill' })
        if (request.method === 'DELETE') return jsonResponse({ success: true, plugin_warnings: [] })
        return jsonResponse({ error: 'unexpected' }, 500)
      },
    },
    {
      match: '/api/v1/skills/9/links',
      handler: () =>
        jsonResponse({ memory_ids: [], file_ids: [], code_artifact_ids: [], document_ids: [] }),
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

async function openSkill() {
  window.history.replaceState(null, '', '/#/graph?node=skill_9&browser=skills')
  render(<App />)
  expect(await screen.findByRole('heading', { name: skill.name })).toBeInTheDocument()
}

describe('Skill write mode', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetSessionWriteMode()
  })

  it('creates a skill posting the measured fields with content byte-identical', async () => {
    window.history.replaceState(null, '', '/#/skills')
    installFetchStub(routes())
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'New skill' }))
    await user.type(screen.getByLabelText('Name'), 'created-skill')
    await user.type(screen.getByLabelText('Description'), 'A created skill.')
    const content = screen.getByLabelText('Content')
    await user.type(content, paddedContent)
    expect(content).toHaveValue(paddedContent)
    await user.type(screen.getByLabelText('License'), 'MIT')
    await user.type(screen.getByLabelText('Allowed tools'), 'Read, Bash')
    fireEvent.change(screen.getByLabelText('Metadata'), { target: { value: '{"author":"me"}' } })
    await user.type(screen.getByLabelText('Tags'), 'fixture, skill')
    await user.click(screen.getByRole('button', { name: 'Create skill' }))
    await waitFor(() => expect(bodies('POST')).toHaveLength(1))
    const body = bodies('POST')[0] as Record<string, unknown>
    expect(body).toMatchObject({
      name: 'created-skill',
      description: 'A created skill.',
      content: paddedContent,
      license: 'MIT',
      allowed_tools: ['Read', 'Bash'],
      metadata: { author: 'me' },
      tags: ['fixture', 'skill'],
      importance: 7,
    })
    expect(body).not.toHaveProperty('updated_at')
  })

  it('edits only changed fields and leaves untouched content unsent', async () => {
    installFetchStub(routes())
    await openSkill()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit skill' }))
    expect(screen.getByLabelText('Content')).toHaveValue(paddedContent)
    await user.clear(screen.getByLabelText('Name'))
    await user.type(screen.getByLabelText('Name'), 'renamed-skill')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(bodies('PUT')).toEqual([{ name: 'renamed-skill' }])
  })

  it('sends edited content byte-identical, padding included', async () => {
    installFetchStub(routes())
    await openSkill()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit skill' }))
    const content = screen.getByLabelText('Content')
    const edited = '  changed\n\nbody with trailing spaces   '
    await user.clear(content)
    await user.type(content, edited)
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(bodies('PUT')).toEqual([{ content: edited }])
  })

  it('shows a conflict and sends no update when updated_at changed before save', async () => {
    const moved = {
      ...skill,
      updated_at: '2026-01-03T00:00:00Z',
      name: 'intervening-skill',
    }
    let serverMoved = false
    installFetchStub(
      routes([
        {
          match: '/api/v1/skills/9',
          handler: (request) => {
            if (request.method === 'GET') return jsonResponse(serverMoved ? moved : skill)
            if (request.method === 'PUT') return jsonResponse({ ...skill, name: 'renamed-skill' })
            return jsonResponse({ error: 'unexpected' }, 500)
          },
        },
      ]),
    )
    await openSkill()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit skill' }))
    await user.clear(screen.getByLabelText('Name'))
    await user.type(screen.getByLabelText('Name'), 'renamed-skill')
    serverMoved = true
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    const conflictAlert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(conflictAlert).toHaveTextContent('Someone else changed this skill since you opened it.')
    expect(screen.getByLabelText('Name')).toHaveValue('renamed-skill')
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()
    expect(bodies('PUT')).toEqual([])
  })

  it('refuses invalid metadata JSON before sending anything', async () => {
    window.history.replaceState(null, '', '/#/skills')
    installFetchStub(routes())
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'New skill' }))
    await user.type(screen.getByLabelText('Name'), 'created-skill')
    await user.type(screen.getByLabelText('Description'), 'A created skill.')
    await user.type(screen.getByLabelText('Content'), 'Body.')
    await user.type(screen.getByLabelText('Metadata'), 'not json')
    await user.click(screen.getByRole('button', { name: 'Create skill' }))
    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(alert).toHaveTextContent(/Metadata/)
    expect(bodies('POST')).toEqual([])
  })

  it('deletes only after a confirmation that names the skill', async () => {
    const fetcher = installFetchStub(routes())
    await openSkill()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Delete skill' }))
    expect(
      screen.getByText(/Delete skill “synthetic-skill” permanently\? This cannot be undone\./),
    ).toBeInTheDocument()
    expect(fetcher.requests.filter((r) => r.method === 'DELETE')).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Delete permanently' }))
    await waitFor(() =>
      expect(fetcher.requests.filter((r) => r.method === 'DELETE')).toHaveLength(1),
    )
  })

  it('offers no write controls when the instance does not advertise writes', async () => {
    installFetchStub(routes([], false))
    await openSkill()
    expect(screen.queryByRole('button', { name: 'New skill' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit skill' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete skill' })).not.toBeInTheDocument()
  })

  it('imports a skill and reports the created item outcome', async () => {
    installFetchStub(
      routes([
        {
          match: '/api/v1/skills/import',
          handler: () =>
            jsonResponse(
              {
                ...skill,
                id: 11,
                name: 'imported-skill',
                plugin_warnings: [
                  { outcome: 'warn', message: 'Imported with a warning.', code: null },
                ],
              },
              201,
            ),
        },
      ]),
    )
    window.history.replaceState(null, '', '/#/skills')
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Import skill' }))
    const markdown = fireEvent.change(screen.getByLabelText('Skill markdown'), {
      target: { value: '---\nname: imported-skill\n---\n# Body' },
    })
    void markdown
    await user.click(screen.getByRole('button', { name: 'Import skill' }))
    expect(await screen.findByText(/Imported imported-skill/)).toBeInTheDocument()
    expect(screen.getByText('Imported with a warning.')).toBeInTheDocument()
    const posts = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls.filter(
      (call: unknown[]) => (call[1] as RequestInit | undefined)?.method === 'POST',
    )
    expect(posts).toHaveLength(1)
    const firstPost = posts[0]
    if (!firstPost) throw new Error('expected one import POST')
    expect(JSON.parse(String((firstPost[1] as RequestInit).body))).toMatchObject({
      skill_md: '---\nname: imported-skill\n---\n# Body',
      importance: 7,
    })
  })

  it('reports an import failure for the item and keeps the form entries', async () => {
    installFetchStub(
      routes([
        {
          match: '/api/v1/skills/import',
          handler: () => jsonResponse({ error: 'Invalid SKILL.md: missing frontmatter' }, 400),
        },
      ]),
    )
    window.history.replaceState(null, '', '/#/skills')
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Import skill' }))
    fireEvent.change(screen.getByLabelText('Skill markdown'), {
      target: { value: 'not frontmatter' },
    })
    await user.click(screen.getByRole('button', { name: 'Import skill' }))
    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(alert).toHaveTextContent('Invalid SKILL.md: missing frontmatter')
    expect(screen.getByLabelText('Skill markdown')).toHaveValue('not frontmatter')
    expect(screen.queryByText(/Imported /)).not.toBeInTheDocument()
  })

  it('reads a picked markdown file into the import field and imports it', async () => {
    installFetchStub(
      routes([
        {
          match: '/api/v1/skills/import',
          handler: () =>
            jsonResponse({ ...skill, id: 11, name: 'picked-skill', plugin_warnings: [] }, 201),
        },
      ]),
    )
    window.history.replaceState(null, '', '/#/skills')
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Import skill' }))
    const picker = screen.getByLabelText('Skill markdown file')
    await user.upload(
      picker,
      new File(['# Picked body'], 'picked-skill.md', { type: 'text/markdown' }),
    )
    await waitFor(() =>
      expect(screen.getByLabelText('Skill markdown')).toHaveValue('# Picked body'),
    )
    await user.click(screen.getByRole('button', { name: 'Import skill' }))
    expect(await screen.findByText(/Imported picked-skill/)).toBeInTheDocument()
    const posts = bodies('POST')
    expect(posts).toHaveLength(1)
    expect(posts[0]).toMatchObject({ skill_md: '# Picked body' })
  })

  it('refuses a non-markdown pick and keeps typed text intact', async () => {
    installFetchStub(routes())
    window.history.replaceState(null, '', '/#/skills')
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Import skill' }))
    const field = screen.getByLabelText('Skill markdown')
    await user.type(field, 'typed body')
    await user.upload(
      screen.getByLabelText('Skill markdown file'),
      new File(['plain'], 'notes.txt', { type: 'text/plain' }),
    )
    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(alert).toHaveTextContent(/Skill markdown file/)
    expect(alert).toHaveTextContent(/markdown/)
    expect(field).toHaveValue('typed body')
    expect(bodies('POST')).toEqual([])
  })

  it('never submits an import while the markdown body is empty', async () => {
    installFetchStub(routes())
    window.history.replaceState(null, '', '/#/skills')
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Import skill' }))
    await user.click(screen.getByRole('button', { name: 'Import skill' }))
    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(alert).toHaveTextContent('Skill markdown is required')
    expect(bodies('POST')).toEqual([])
  })

  it('imports with license, tools, metadata, tags and project merged into the frontmatter', async () => {
    installFetchStub(
      routes([
        {
          match: '/api/v1/skills/import',
          handler: () =>
            jsonResponse({ ...skill, id: 11, name: 'imported-skill', plugin_warnings: [] }, 201),
        },
      ]),
    )
    window.history.replaceState(null, '', '/#/skills')
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Import skill' }))
    fireEvent.change(screen.getByLabelText('Skill markdown'), {
      target: {
        value: '---\nname: imported-skill\ndescription: Imported skill.\n---\n# Imported body',
      },
    })
    await user.type(screen.getByLabelText('License'), 'Apache-2.0')
    await user.type(screen.getByLabelText('Compatibility'), 'Requires Python 3.14+')
    await user.type(screen.getByLabelText('Allowed tools'), 'Read, Bash')
    fireEvent.change(screen.getByLabelText('Metadata'), { target: { value: '{"author":"me"}' } })
    await user.type(screen.getByLabelText('Tags'), 'fixture, skill')
    await user.type(screen.getByLabelText('Project id'), '7')
    await user.click(screen.getByRole('button', { name: 'Import skill' }))
    expect(await screen.findByText(/Imported imported-skill/)).toBeInTheDocument()
    const posts = bodies('POST')
    expect(posts).toHaveLength(1)
    const body = posts[0] as Record<string, unknown>
    expect(body.project_id).toBe(7)
    expect(body.importance).toBe(7)
    const sent = String(body.skill_md)
    expect(sent).toContain('license:')
    expect(sent).toContain('Apache-2.0')
    expect(sent).toContain('compatibility:')
    expect(sent).toContain('allowed-tools:')
    expect(sent).toContain('"Read"')
    expect(sent).toContain('tags:')
    expect(sent).toContain('"author"')
    expect(sent).toContain('# Imported body')
    expect(sent).toContain('name: imported-skill')
  })

  it('omitting every optional import field sends exactly the pasted markdown', async () => {
    installFetchStub(
      routes([
        {
          match: '/api/v1/skills/import',
          handler: () => jsonResponse({ ...skill, id: 11, name: 'imported-skill' }, 201),
        },
      ]),
    )
    window.history.replaceState(null, '', '/#/skills')
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Import skill' }))
    const pasted = '---\nname: imported-skill\ndescription: Imported skill.\n---\n# Body'
    fireEvent.change(screen.getByLabelText('Skill markdown'), { target: { value: pasted } })
    await user.click(screen.getByRole('button', { name: 'Import skill' }))
    expect(await screen.findByText(/Imported imported-skill/)).toBeInTheDocument()
    expect(bodies('POST')).toEqual([{ skill_md: pasted, importance: 7 }])
  })

  it('names the offending field on a rejected import and keeps what was entered', async () => {
    installFetchStub(
      routes([
        {
          match: '/api/v1/skills/import',
          handler: () =>
            jsonResponse({ error: [{ loc: ['name'], msg: 'must be kebab-case' }] }, 400),
        },
      ]),
    )
    window.history.replaceState(null, '', '/#/skills')
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Import skill' }))
    fireEvent.change(screen.getByLabelText('Skill markdown'), {
      target: { value: '---\nname: BAD NAME\ndescription: Broken.\n---\n# Body' },
    })
    await user.type(screen.getByLabelText('License'), 'MIT')
    await user.click(screen.getByRole('button', { name: 'Import skill' }))
    const alert = await within(
      await screen.findByRole('complementary', { name: 'Collections dock' }),
    ).findByRole('alert')
    expect(alert).toHaveTextContent('name')
    expect(alert).toHaveTextContent('must be kebab-case')
    expect(screen.getByLabelText('License')).toHaveValue('MIT')
    expect(screen.getByLabelText('Skill markdown')).toHaveValue(
      '---\nname: BAD NAME\ndescription: Broken.\n---\n# Body',
    )
    expect(screen.queryByText(/Imported /)).not.toBeInTheDocument()
  })

  it('exports a skill as a download without altering the record', async () => {
    const fetcher = installFetchStub(
      routes([
        {
          match: '/api/v1/skills/9/export',
          handler: () => jsonResponse({ skill_md: '# Synthetic skill\n\nExported body.' }),
        },
      ]),
    )
    const objectUrls: Blob[] = []
    const createObjectURL = vi.fn((blob: Blob) => {
      objectUrls.push(blob)
      return 'blob:mock-export'
    })
    const revokeObjectURL = vi.fn()
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL })
    await openSkill()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Export skill' }))
    await waitFor(() => expect(createObjectURL).toHaveBeenCalledTimes(1))
    expect(await objectUrls[0]?.text()).toBe('# Synthetic skill\n\nExported body.')
    expect(fetcher.requests.filter((r) => ['POST', 'PUT', 'DELETE'].includes(r.method))).toEqual([])
    expect(screen.getByRole('heading', { name: skill.name })).toBeInTheDocument()
  })

  it('issues no file title resolve requests when the files capability is off', async () => {
    const fetcher = installFetchStub(
      routes([
        {
          match: '/.well-known',
          handler: () =>
            jsonResponse({
              schema_version: 1,
              capabilities: {
                planning: true,
                skills: true,
                files: false,
                activity_stream: false,
                rest_writes: true,
              },
            }),
        },
        {
          match: '/api/v1/skills/9/links',
          handler: () =>
            jsonResponse({
              memory_ids: [],
              file_ids: [33],
              code_artifact_ids: [],
              document_ids: [],
            }),
        },
        {
          match: '/api/v1/files/resolve',
          handler: () => jsonResponse({ files: [{ id: 33, title: 'Should not be fetched' }] }),
        },
      ]),
    )
    await openSkill()
    expect(await screen.findByText('33')).toBeInTheDocument()
    expect(screen.queryByText('Should not be fetched')).not.toBeInTheDocument()
    expect(fetcher.requests.filter((r) => r.url.pathname === '/api/v1/files/resolve')).toHaveLength(
      0,
    )
  })

  it('issues no resolve requests at all when the skills capability is off', async () => {
    const fetcher = installFetchStub(
      routes([
        {
          match: '/.well-known',
          handler: () =>
            jsonResponse({
              schema_version: 1,
              capabilities: {
                planning: true,
                skills: false,
                files: true,
                activity_stream: false,
                rest_writes: true,
              },
            }),
        },
      ]),
    )
    window.history.replaceState(null, '', '/#/graph?node=skill_9&browser=skills')
    render(<App />)
    expect(
      await screen.findByText(/Skill graph is not available on this instance/),
    ).toBeInTheDocument()
    expect(fetcher.requests.filter((r) => r.url.pathname.endsWith('/resolve'))).toHaveLength(0)
  })

  it('warns before unloading from unsaved edits', async () => {
    window.history.replaceState(null, '', '/#/skills')
    installFetchStub(routes())
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'New skill' }))
    await user.type(screen.getByLabelText('Name'), 'unsaved-skill')
    const unload = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(unload)
    expect(unload.defaultPrevented).toBe(true)
  })
})
