import { describe, expect, it } from 'vitest'
import type { GraphNodeRecord } from '../../src/api/types'
import { parseRoute } from '../../src/router'
import { panelFilteredNodes } from '../../src/screens/graph/state'

function node(
  id: string,
  type: GraphNodeRecord['type'],
  label: string,
  data: Record<string, unknown> = {},
): GraphNodeRecord {
  return { id, type, label, data }
}

const corpus: GraphNodeRecord[] = [
  node('memory_1', 'memory', 'Alpha memory', { importance: 3 }),
  node('memory_2', 'memory', 'Beta memory', { importance: 8 }),
  node('project_1', 'project', 'Alpha project', { status: 'active' }),
  node('project_2', 'project', 'Beta project', { status: 'archived' }),
  node('document_1', 'document', 'Alpha doc', { document_type: 'architecture' }),
  node('document_2', 'document', 'Beta doc', { document_type: 'text' }),
  node('code_artifact_1', 'code_artifact', 'Alpha code', { language: 'typescript' }),
  node('code_artifact_2', 'code_artifact', 'Beta code', { language: 'python' }),
  node('file_1', 'file', 'alpha.png', { mime_type: 'image/png' }),
  node('file_2', 'file', 'beta.txt', { mime_type: 'text/plain' }),
  node('skill_1', 'skill', 'Alpha skill', { importance: 3 }),
  node('skill_2', 'skill', 'Beta skill', { importance: 9 }),
  node('entity_1', 'entity', 'Alpha entity', { entity_type: 'Organization' }),
  node('entity_2', 'entity', 'Beta entity', { entity_type: 'Team' }),
]

function filteredIds(hash: string): string[] {
  const route = parseRoute(hash)
  if (route.kind !== 'graph') throw new Error('expected graph route')
  return panelFilteredNodes(route, corpus).map((n) => n.id)
}

describe('panel filters narrow the overview graph', () => {
  it('memories: importance floor, ceiling and substring search', () => {
    expect(filteredIds('#/graph?browser=memories&importance=5')).not.toContain('memory_1')
    expect(filteredIds('#/graph?browser=memories&importance=5')).toContain('memory_2')
    expect(filteredIds('#/graph?browser=memories&importance=1&max=5')).toContain('memory_1')
    expect(filteredIds('#/graph?browser=memories&importance=1&max=5')).not.toContain('memory_2')
    expect(filteredIds('#/graph?browser=memories&q=alpha')).toContain('memory_1')
    expect(filteredIds('#/graph?browser=memories&q=alpha')).not.toContain('memory_2')
    // Other types are context, never filtered by a memories filter.
    expect(filteredIds('#/graph?browser=memories&q=alpha')).toContain('project_2')
  })

  it('memories: date range cannot apply (no updated_at on graph nodes)', () => {
    const ids = filteredIds('#/graph?browser=memories&from=2026-01-01T00:00:00.000Z')
    expect(ids).toHaveLength(corpus.length)
  })

  it('projects: status (incl. completed) and substring search; repo cannot apply', () => {
    expect(filteredIds('#/graph?browser=projects&projectStatus=archived')).toContain('project_2')
    expect(filteredIds('#/graph?browser=projects&projectStatus=archived')).not.toContain(
      'project_1',
    )
    expect(filteredIds('#/graph?browser=projects&projectStatus=completed')).not.toContain(
      'project_1',
    )
    expect(filteredIds('#/graph?browser=projects&projectStatus=completed')).not.toContain(
      'project_2',
    )
    expect(filteredIds('#/graph?browser=projects&q=alpha')).toContain('project_1')
    expect(filteredIds('#/graph?browser=projects&projectRepo=synthetic/repo')).toHaveLength(
      corpus.length,
    )
  })

  it('documents and code: type/language and substring search', () => {
    expect(filteredIds('#/graph?browser=documents&documentType=architecture')).toContain(
      'document_1',
    )
    expect(filteredIds('#/graph?browser=documents&documentType=architecture')).not.toContain(
      'document_2',
    )
    expect(filteredIds('#/graph?browser=documents&q=beta')).toContain('document_2')
    expect(filteredIds('#/graph?browser=code&language=typescript')).toContain('code_artifact_1')
    expect(filteredIds('#/graph?browser=code&language=typescript')).not.toContain('code_artifact_2')
    expect(filteredIds('#/graph?browser=code&q=beta')).toContain('code_artifact_2')
  })

  it('files mime and skills importance and search', () => {
    expect(filteredIds('#/graph?browser=files&mime=image%2Fpng')).toContain('file_1')
    expect(filteredIds('#/graph?browser=files&mime=image%2Fpng')).not.toContain('file_2')
    expect(filteredIds('#/graph?browser=skills&importance=5')).toContain('skill_2')
    expect(filteredIds('#/graph?browser=skills&importance=5')).not.toContain('skill_1')
    expect(filteredIds('#/graph?browser=skills&q=alpha')).toContain('skill_1')
  })

  it('entities type and search', () => {
    expect(filteredIds('#/graph?browser=entities&entityType=Organization')).toContain('entity_1')
    expect(filteredIds('#/graph?browser=entities&entityType=Organization')).not.toContain(
      'entity_2',
    )
    expect(filteredIds('#/graph?browser=entities&q=beta')).toContain('entity_2')
  })

  it('no panel open: nothing is filtered', () => {
    expect(filteredIds('#/graph')).toHaveLength(corpus.length)
  })
})
