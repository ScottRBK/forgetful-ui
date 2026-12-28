import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import type { CapabilityState } from '../../src/hooks/useCapabilities'
import CodeScreen from '../../src/screens/CodeScreen'
import DocumentsScreen from '../../src/screens/DocumentsScreen'
import EntitiesScreen from '../../src/screens/EntitiesScreen'
import FilesScreen from '../../src/screens/FilesScreen'
import { MemoriesScreen } from '../../src/screens/MemoriesScreen'
import ProjectsScreen from '../../src/screens/ProjectsScreen'
import { PlansList } from '../../src/screens/plans/list'
import SkillsScreen from '../../src/screens/SkillsScreen'
import { installFetchStub, jsonResponse, type RouteStub } from '../helpers/fetchStub'

// Every left-column type browser shares one create-form contract
// (task 1191), with the memories browser as the reference:
// the form opens BELOW the filters and ABOVE the results list,
// the "New <type>" button stays visible while the form is open
// (clicking it again toggles the form closed), and the form
// itself carries a close button that dismisses it to the list.

const capabilities: CapabilityState = {
  status: 'ready',
  capabilities: {
    schemaVersion: 1,
    planning: true,
    skills: true,
    files: true,
    activityStream: false,
    sessions: true,
    restWrites: true,
  },
}

function pageOf(key: string, rows: unknown[] = []) {
  return (request: import('../helpers/fetchStub').StubRequest) =>
    jsonResponse({
      [key]: rows,
      total: rows.length,
      limit: Number(request.url.searchParams.get('limit') ?? 20),
      offset: Number(request.url.searchParams.get('offset') ?? 0),
    })
}

function commonRoutes(): RouteStub[] {
  return [
    { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
    {
      match: '/api/v1/auth/info',
      handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
    },
    {
      match: '/.well-known',
      handler: () =>
        jsonResponse({
          schema_version: 1,
          capabilities: {
            planning: true,
            skills: true,
            files: true,
            activity_stream: false,
            sessions: true,
            rest_writes: true,
          },
        }),
    },
    { match: '/api/v1/projects', handler: pageOf('projects') },
    { match: '/api/v1/documents', handler: pageOf('documents') },
    { match: '/api/v1/code-artifacts', handler: pageOf('code_artifacts') },
    { match: '/api/v1/files', handler: pageOf('files') },
    { match: '/api/v1/skills', handler: pageOf('skills') },
    { match: '/api/v1/entities', handler: pageOf('entities') },
    { match: '/api/v1/plans', handler: pageOf('plans') },
    { match: '/api/v1/graph', handler: pageOf('nodes') },
    { match: '/api/v1/memories', handler: pageOf('memories') },
  ]
}

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true })
  window.localStorage.clear()
  window.history.replaceState(null, '', '/#/graph')
})

async function assertCreateFormContract(buttonName: string, formLabel: string) {
  const user = userEvent.setup()
  const button = await screen.findByRole('button', { name: buttonName })
  await user.click(button)
  const form = await screen.findByRole('form', { name: formLabel })
  // Placement: below the filters bar, above the results.
  const controls = document.querySelector('[data-browser-controls]')
  expect(controls).not.toBeNull()
  const position = controls ? controls.compareDocumentPosition(form) : 0
  expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  // The New button stays visible while the form is open.
  expect(screen.getByRole('button', { name: buttonName })).toBeVisible()
  // The form's close button dismisses it and returns to the list.
  const close = within(form.parentElement as HTMLElement).getByRole('button', {
    name: /close/i,
  })
  await user.click(close)
  expect(screen.queryByRole('form', { name: formLabel })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: buttonName })).toBeVisible()
}

describe('unified browser create forms', () => {
  it('memories (reference): form below filters, button persists, close dismisses', async () => {
    installFetchStub(commonRoutes())
    render(
      <MemoriesScreen
        route={{
          kind: 'memories',
          page: 1,
          memoryId: null,
          projectId: null,
          sortBy: 'updated_at',
          sortOrder: 'desc',
          importanceMin: null,
          importanceMax: null,
          q: null,
          mode: 'substring',
          updatedFrom: null,
          updatedTo: null,
          obsolete: null,
        }}
        writesAdvertised={true}
        listOnly={true}
      />,
    )
    await assertCreateFormContract('New memory', 'New memory')
  })

  it('projects: form below filters, button persists, close dismisses', async () => {
    installFetchStub(commonRoutes())
    render(
      <ProjectsScreen
        route={{
          kind: 'projects',
          page: 1,
          projectId: null,
          status: null,
          repoName: null,
          q: null,
        }}
        writesAdvertised={true}
        listOnly={true}
      />,
    )
    await assertCreateFormContract('New project', 'New project')
  })

  it('documents: form below filters, button persists, close dismisses', async () => {
    installFetchStub(commonRoutes())
    render(
      <DocumentsScreen
        route={{
          kind: 'documents',
          page: 1,
          documentId: null,
          projectId: null,
          documentType: null,
          q: null,
        }}
        writesAdvertised={true}
        listOnly={true}
      />,
    )
    await assertCreateFormContract('New document', 'New document')
  })

  it('code: form below filters, button persists, close dismisses', async () => {
    installFetchStub(commonRoutes())
    render(
      <CodeScreen
        route={{
          kind: 'code',
          page: 1,
          artifactId: null,
          projectId: null,
          language: null,
          q: null,
        }}
        writesAdvertised={true}
        listOnly={true}
      />,
    )
    await assertCreateFormContract('New code artifact', 'New code artifact')
  })

  it('files: form below filters, button persists, close dismisses', async () => {
    installFetchStub(commonRoutes())
    render(
      <FilesScreen
        route={{
          kind: 'files',
          page: 1,
          fileId: null,
          projectId: null,
          mimeType: null,
          q: null,
        }}
        capabilities={capabilities}
        retryCapabilities={() => undefined}
        writesAdvertised={true}
        listOnly={true}
      />,
    )
    await assertCreateFormContract('New file', 'New file')
  })

  it('skills: form below filters, button persists, close dismisses', async () => {
    installFetchStub(commonRoutes())
    render(
      <SkillsScreen
        route={{
          kind: 'skills',
          page: 1,
          skillId: null,
          projectId: null,
          importanceMin: null,
          q: null,
        }}
        capabilities={capabilities}
        retryCapabilities={() => undefined}
        writesAdvertised={true}
        listOnly={true}
      />,
    )
    await assertCreateFormContract('New skill', 'New skill')
  })

  it('skills import: opener persists while open, submit has a distinct name, close dismisses', async () => {
    installFetchStub(commonRoutes())
    const user = userEvent.setup()
    render(
      <SkillsScreen
        route={{
          kind: 'skills',
          page: 1,
          skillId: null,
          projectId: null,
          importanceMin: null,
          q: null,
        }}
        capabilities={capabilities}
        retryCapabilities={() => undefined}
        writesAdvertised={true}
        listOnly={true}
      />,
    )
    const opener = await screen.findByRole('button', { name: 'Import skill' })
    await user.click(opener)
    const form = await screen.findByRole('form', { name: 'Import skill' })
    // Opener stays visible and expanded; submit is unambiguously named.
    expect(screen.getByRole('button', { name: 'Import skill' })).toBeVisible()
    expect(opener).toHaveAttribute('aria-expanded', 'true')
    expect(within(form).getByRole('button', { name: 'Import' })).toBeInTheDocument()
    expect(within(form).queryByRole('button', { name: 'Import skill' })).not.toBeInTheDocument()
    await user.click(
      within(form.parentElement as HTMLElement).getByRole('button', { name: /close/i }),
    )
    expect(screen.queryByRole('form', { name: 'Import skill' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Import skill' })).toBeVisible()
  })

  it('entities: form below filters, button persists, close dismisses', async () => {
    installFetchStub(commonRoutes())
    render(
      <EntitiesScreen
        route={{ kind: 'entities', page: 1, entityId: null, entityType: null, q: null }}
        writesAdvertised={true}
        listOnly={true}
      />,
    )
    await assertCreateFormContract('New entity', 'New entity')
  })

  it('plans: form below filters, button persists, close dismisses', async () => {
    installFetchStub(commonRoutes())
    render(
      <PlansList
        route={{
          kind: 'plans',
          page: 1,
          planId: null,
          taskId: null,
          projectId: null,
          status: null,
          view: 'board',
        }}
        canRead={true}
        unknownPlanning={false}
        retryCapabilities={() => undefined}
        writesAdvertised={true}
      />,
    )
    await assertCreateFormContract('New plan', 'New plan')
  })
})
