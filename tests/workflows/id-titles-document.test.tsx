import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import IdTitleList from '../../src/components/IdTitleList'
import { documentsHref } from '../../src/router'
import {
  installFetchStub,
  jsonResponse,
  pagedResponse,
  type StubRequest,
} from '../helpers/fetchStub'
import { project } from '../helpers/synthetic'

// This file mocks the useIdTitles hook, in a file of its own because
// vi.mock is hoisted over the whole file: the real resolver behaviour is
// covered unmocked in id-titles.test.tsx. Mocking the hook isolates the
// component's link rendering and the Skills screen's href wiring for
// documents from any fetch, so a document title can be present without a
// resolve request. Fetch-backed document resolution is covered in
// id-titles.test.tsx.
vi.mock('../../src/hooks/useIdTitles', () => ({
  useIdTitles: (kind: string, ids: readonly number[]): ReadonlyMap<number, string> => {
    const titles = new Map<number, string>()
    if (kind === 'document') {
      for (const id of ids) titles.set(id, `Document title ${id}`)
    }
    return titles
  },
}))

const connectionRoutes = [
  { match: '/health', handler: () => jsonResponse({ status: 'healthy' }) },
  {
    match: '/api/v1/auth/info',
    handler: () => jsonResponse({ authEnabled: false, authMode: 'disabled' }),
  },
  {
    match: '/api/v1/projects',
    handler: (request: StubRequest) =>
      pagedResponse([project(7, 'Synthetic project')], request, 'projects'),
  },
]

describe('document id titles when a title is present', () => {
  it('links a document title to the document route in IdTitleList', async () => {
    render(
      <IdTitleList
        kind="document"
        ids={[731, 732]}
        hrefForId={(id) => documentsHref({ documentId: id })}
      />,
    )

    const first = await screen.findByRole('link', { name: 'Document title 731' })
    expect(first).toHaveAttribute('href', '#/graph?node=document_731&browser=documents')
    expect(first).toHaveAttribute('title', 'Document title 731')
    expect(first.classList.contains('chip')).toBe(true)
    expect(first.classList.contains('bg-teal-soft')).toBe(true)
    expect(first.classList.contains('text-teal-ink')).toBe(true)
    expect(first.classList.contains('rounded-full')).toBe(false)
    const second = screen.getByRole('link', { name: 'Document title 732' })
    expect(second).toHaveAttribute('href', '#/graph?node=document_732&browser=documents')
    expect(second).toHaveAttribute('title', 'Document title 732')
    expect(second.classList.contains('chip')).toBe(true)
    expect(second.classList.contains('rounded-full')).toBe(false)
    expect(document.querySelector('ul')?.className).toBe('flex flex-wrap gap-1.5')
    expect(screen.queryByText('731, 732')).not.toBeInTheDocument()
  })

  it('links the Linked documents row on the skills screen to the document route', async () => {
    window.history.replaceState(null, '', '/#/graph?node=skill_76&browser=skills')
    installFetchStub([
      ...connectionRoutes,
      {
        match: '/.well-known',
        handler: () =>
          jsonResponse({
            schema_version: 1,
            capabilities: { planning: true, skills: true, files: true, activity_stream: false },
          }),
      },
      {
        match: '/api/v1/skills',
        handler: (request) => pagedResponse([], request, 'skills'),
      },
      {
        match: '/api/v1/skills/76',
        handler: () =>
          jsonResponse({
            id: 76,
            name: 'Synthetic skill',
            description: 'Synthetic skill description.',
            content: 'Do the synthetic steps.',
            importance: 8,
            tags: [],
            project_id: 7,
          }),
      },
      {
        match: '/api/v1/skills/76/links',
        handler: () =>
          jsonResponse({
            memory_ids: [901],
            file_ids: [751],
            code_artifact_ids: [741],
            document_ids: [731, 732],
          }),
      },
    ])

    render(<App />)

    const first = await screen.findByRole('link', { name: 'Document title 731' })
    expect(first).toHaveAttribute('href', '#/graph?node=document_731&browser=documents')
    expect(first.classList.contains('chip')).toBe(true)
    expect(first.classList.contains('rounded-full')).toBe(false)
    const second = screen.getByRole('link', { name: 'Document title 732' })
    expect(second).toHaveAttribute('href', '#/graph?node=document_732&browser=documents')
    expect(second.classList.contains('chip')).toBe(true)
    expect(second.classList.contains('rounded-full')).toBe(false)
    // Kinds the mock gives no title stay plain id chips on the same screen.
    for (const id of ['901', '751', '741']) {
      const chip = screen.getByText(id)
      expect(chip.tagName).toBe('SPAN')
      expect(chip.classList.contains('chip')).toBe(true)
      expect(chip.classList.contains('bg-canvas')).toBe(true)
      expect(chip.classList.contains('text-muted')).toBe(true)
      expect(chip.classList.contains('rounded-full')).toBe(false)
      expect(chip).not.toHaveAttribute('href')
      expect(chip.closest('a')).toBeNull()
    }
  })

  it('caps document chips at eight and reveals the rest on click', async () => {
    const ids = Array.from({ length: 10 }, (_, index) => 731 + index)
    render(
      <IdTitleList
        kind="document"
        ids={ids}
        hrefForId={(id) => documentsHref({ documentId: id })}
      />,
    )

    expect(await screen.findByRole('link', { name: 'Document title 731' })).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /^Document title / })).toHaveLength(8)
    expect(document.querySelectorAll('.chip')).toHaveLength(8)
    expect(screen.queryByRole('link', { name: 'Document title 739' })).not.toBeInTheDocument()
    const expand = screen.getByRole('button', { name: '+2 more' })
    expect(expand).toHaveAttribute('aria-expanded', 'false')

    await userEvent.setup().click(expand)

    expect(screen.getAllByRole('link', { name: /^Document title / })).toHaveLength(10)
    expect(document.querySelectorAll('.chip')).toHaveLength(10)
    expect(screen.getByRole('link', { name: 'Document title 739' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Document title 740' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
  })
})
