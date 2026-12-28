import { useEffect, useRef, useState } from 'react'
import {
  listCodeArtifacts,
  listDocuments,
  listEntities,
  listFiles,
  listMemories,
  listPlans,
  listProjects,
  listSkills,
  listTasks,
} from '../../api/client'
import type { GraphNodeType } from '../../api/types'
import { ErrorPanel } from '../../components/Feedback'
import { useApiData } from '../../hooks/useApiData'
import type { CapabilityState } from '../../hooks/useCapabilities'
import { entityListFilterSupported } from '../../lib/forgetfulVersion'
import { GRAPH_NODE_TYPES, nodeTypeLabel } from '../../lib/graphStyle'
import { collectResourcePages } from '../../lib/resourcePages'
import {
  codeHref,
  documentsHref,
  entitiesHref,
  filesHref,
  type GraphRoute,
  graphHref,
  graphRouteHref,
  memoriesHref,
  navigate,
  projectsHref,
  skillsHref,
} from '../../router'
import { HoverTooltipText, typeDisabledByCapability } from './clusters'

const RESULT_LIMIT = 10

interface SearchHit {
  id: number
  title: string
  meta: string
  obsolete?: boolean
}

interface SearchSection {
  items: SearchHit[]
  total: number
}

interface SearchResults {
  sections: Partial<Record<GraphNodeType, SearchSection>>
  errors: Partial<Record<GraphNodeType, string>>
}

function ResultButton({
  type,
  title,
  meta,
  obsolete = false,
  onSelect,
}: {
  type: GraphNodeType
  title: string
  meta: string
  obsolete?: boolean
  onSelect: () => void
}) {
  // The same flat row anatomy as the in-view and activity lists:
  // type dot, truncating primary label, right-aligned meta.
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-surface-raised/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-300"
      >
        <span
          aria-hidden="true"
          className="h-2 w-2 shrink-0 rounded-full"
          style={{ backgroundColor: `var(--node-${type})` }}
        />
        <HoverTooltipText text={title} className="flex-1 text-[12px] font-medium text-ink" />
        {obsolete && <span className="shrink-0 text-[10px] font-medium text-copper">Obsolete</span>}
        <span className="shrink-0 text-[10px] text-muted-dark normal-case">{meta}</span>
      </button>
    </li>
  )
}

const SECTION_LABELS: Record<GraphNodeType, string> = {
  memory: 'Memories',
  project: 'Projects',
  entity: 'Entities',
  document: 'Documents',
  code_artifact: 'Code artifacts',
  file: 'Files',
  skill: 'Skills',
  plan: 'Plans',
  task: 'Tasks',
}

function seeAllHref(type: GraphNodeType, q: string, route: GraphRoute): string | null {
  switch (type) {
    case 'memory':
      return memoriesHref({ q })
    case 'entity':
      return entitiesHref({ q })
    case 'project':
      return projectsHref({ q })
    case 'document':
      return documentsHref({ q })
    case 'code_artifact':
      return codeHref({ q })
    case 'file':
      return filesHref({ q })
    case 'skill':
      return skillsHref({ q })
    case 'plan':
      return graphRouteHref(route, { browser: 'plans', q })
    case 'task':
      return null
  }
}

/**
 * Cross-type search in the left column: one parallel query per
 * node type selected in the graph's Node types control (capability
 * permitting), grouped by type with totals. Selecting a result
 * pans the graph to that node and opens its detail; See all opens
 * the corresponding browser filtered by q. Browser list state is
 * untouched: search reads and writes its own `sq` parameter only,
 * never a browser's `q`.
 */
export function SearchPanel({
  route,
  capabilities,
  forgetfulVersion,
  onSelectResult,
}: {
  route: GraphRoute
  capabilities: CapabilityState
  forgetfulVersion: string | null
  onSelectResult?: (type: GraphNodeType, id: number, label?: string) => void
}) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [searchInput, setSearchInput] = useState(route.searchQ ?? '')
  useEffect(() => setSearchInput(route.searchQ ?? ''), [route.searchQ])
  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const q = route.searchQ
  const selectedTypes = GRAPH_NODE_TYPES.filter(
    (type) => route.nodeTypes.includes(type) && !typeDisabledByCapability(type, capabilities),
  )
  const selectedKey = selectedTypes.join(',')
  const results = useApiData<SearchResults>(
    `search-${q ?? ''}-${selectedKey}-${route.graphObsolete ?? ''}`,
    async (signal) => {
      const needle = (q ?? '').toLowerCase()
      const sections: SearchResults['sections'] = {}
      const errors: SearchResults['errors'] = {}
      const run = async (
        type: GraphNodeType,
        load: () => Promise<SearchSection>,
      ): Promise<void> => {
        try {
          sections[type] = await load()
        } catch (error) {
          errors[type] = error instanceof Error ? error.message : 'Search failed.'
        }
      }
      const jobs: Promise<void>[] = []
      for (const type of selectedTypes) {
        if (type === 'memory') {
          jobs.push(
            run(type, async () => {
              const data = await listMemories(
                {
                  limit: RESULT_LIMIT,
                  offset: 0,
                  projectId: null,
                  sortBy: 'updated_at',
                  sortOrder: 'desc',
                  importanceMin: null,
                  importanceMax: null,
                  q,
                  updatedFrom: null,
                  updatedTo: null,
                  includeObsolete: route.graphObsolete !== null,
                  obsolete: route.graphObsolete,
                },
                signal,
              )
              // The graph obsolete mode governs search hits too: only
              // mode shows flagged obsolete memories, all shows both,
              // and the default drops flagged obsolete rows a stub or
              // an older server might still return.
              const visibleMemories =
                route.graphObsolete === 'only'
                  ? data.memories.filter((m) => m.is_obsolete === true)
                  : route.graphObsolete === 'all'
                    ? data.memories
                    : data.memories.filter((m) => m.is_obsolete !== true)
              return {
                items: visibleMemories.map((m) => ({
                  id: m.id,
                  title: m.title,
                  meta: `${m.importance} importance`,
                  obsolete: m.is_obsolete ?? false,
                })),
                total: route.graphObsolete === 'only' ? visibleMemories.length : data.total,
              }
            }),
          )
        } else if (type === 'entity') {
          jobs.push(
            run(type, async () => {
              const data = await listEntities(
                { q, entityType: null, limit: RESULT_LIMIT, offset: 0 },
                signal,
              )
              return {
                items: data.entities.map((e) => ({
                  id: e.id,
                  title: e.name,
                  meta: e.entity_type,
                })),
                total: data.total,
              }
            }),
          )
        } else if (type === 'project') {
          jobs.push(
            run(type, async () => {
              const all = await collectResourcePages(async (limit, offset, pageSignal) => {
                const page = await listProjects(
                  { status: null, repoName: null, limit, offset },
                  pageSignal,
                )
                return {
                  items: page.projects,
                  total: page.total,
                  limit: page.limit,
                  offset: page.offset,
                }
              }, signal)
              const filtered = all.items.filter((pr) => pr.name.toLowerCase().includes(needle))
              return {
                items: filtered.slice(0, RESULT_LIMIT).map((pr) => ({
                  id: pr.id,
                  title: pr.name,
                  meta: pr.status ?? '',
                })),
                total: filtered.length,
              }
            }),
          )
        } else if (type === 'document') {
          jobs.push(
            run(type, async () => {
              const all = await collectResourcePages(async (limit, offset, pageSignal) => {
                const page = await listDocuments(
                  { projectId: null, documentType: null, limit, offset },
                  pageSignal,
                )
                return {
                  items: page.documents,
                  total: page.total,
                  limit: page.limit,
                  offset: page.offset,
                }
              }, signal)
              const filtered = all.items.filter((d) => d.title.toLowerCase().includes(needle))
              return {
                items: filtered.slice(0, RESULT_LIMIT).map((d) => ({
                  id: d.id,
                  title: d.title,
                  meta: d.document_type ?? '',
                })),
                total: filtered.length,
              }
            }),
          )
        } else if (type === 'code_artifact') {
          jobs.push(
            run(type, async () => {
              const all = await collectResourcePages(async (limit, offset, pageSignal) => {
                const page = await listCodeArtifacts(
                  { projectId: null, language: null, limit, offset },
                  pageSignal,
                )
                return {
                  items: page.code_artifacts,
                  total: page.total,
                  limit: page.limit,
                  offset: page.offset,
                }
              }, signal)
              const filtered = all.items.filter((c) => c.title.toLowerCase().includes(needle))
              return {
                items: filtered.slice(0, RESULT_LIMIT).map((c) => ({
                  id: c.id,
                  title: c.title,
                  meta: c.language ?? '',
                })),
                total: filtered.length,
              }
            }),
          )
        } else if (type === 'file') {
          jobs.push(
            run(type, async () => {
              const all = await collectResourcePages(async (limit, offset, pageSignal) => {
                const page = await listFiles(
                  { projectId: null, mimeType: null, limit, offset },
                  pageSignal,
                )
                return {
                  items: page.files,
                  total: page.total,
                  limit: page.limit,
                  offset: page.offset,
                }
              }, signal)
              const filtered = all.items.filter((f) => f.filename.toLowerCase().includes(needle))
              return {
                items: filtered.slice(0, RESULT_LIMIT).map((f) => ({
                  id: f.id,
                  title: f.filename,
                  meta: f.mime_type ?? '',
                })),
                total: filtered.length,
              }
            }),
          )
        } else if (type === 'skill') {
          jobs.push(
            run(type, async () => {
              const all = await collectResourcePages(async (limit, offset, pageSignal) => {
                const page = await listSkills(
                  { projectId: null, importanceThreshold: null, limit, offset },
                  pageSignal,
                )
                return {
                  items: page.skills,
                  total: page.total,
                  limit: page.limit,
                  offset: page.offset,
                }
              }, signal)
              const filtered = all.items.filter((s) => s.name.toLowerCase().includes(needle))
              return {
                items: filtered.slice(0, RESULT_LIMIT).map((s) => ({
                  id: s.id,
                  title: s.name,
                  meta: `${s.importance} importance`,
                })),
                total: filtered.length,
              }
            }),
          )
        } else if (type === 'plan') {
          jobs.push(
            run(type, async () => {
              const all = await collectResourcePages(async (limit, offset, pageSignal) => {
                const page = await listPlans(
                  { projectId: null, status: null, limit, offset },
                  pageSignal,
                )
                return {
                  items: page.plans,
                  total: page.total,
                  limit: page.limit,
                  offset: page.offset,
                }
              }, signal)
              const filtered = all.items.filter((p) => p.title.toLowerCase().includes(needle))
              return {
                items: filtered.slice(0, RESULT_LIMIT).map((p) => ({
                  id: p.id,
                  title: p.title,
                  meta: p.status ?? '',
                })),
                total: filtered.length,
              }
            }),
          )
        } else if (type === 'task') {
          jobs.push(
            run(type, async () => {
              const plans = await collectResourcePages(async (limit, offset, pageSignal) => {
                const page = await listPlans(
                  { projectId: null, status: null, limit, offset },
                  pageSignal,
                )
                return {
                  items: page.plans,
                  total: page.total,
                  limit: page.limit,
                  offset: page.offset,
                }
              }, signal)
              const perPlan = await Promise.all(
                plans.items.map(async (plan) => {
                  const tasks = await collectResourcePages(async (limit, offset, pageSignal) => {
                    const page = await listTasks({ planId: plan.id, limit, offset }, pageSignal)
                    return {
                      items: page.tasks,
                      total: page.total,
                      limit: page.limit,
                      offset: page.offset,
                    }
                  }, signal)
                  return tasks.items
                }),
              )
              const filtered = perPlan
                .flat()
                .filter((task) => task.title.toLowerCase().includes(needle))
              return {
                items: filtered.slice(0, RESULT_LIMIT).map((task) => ({
                  id: task.id,
                  title: task.title,
                  meta: task.state ?? '',
                })),
                total: filtered.length,
              }
            }),
          )
        }
      }
      await Promise.all(jobs)
      return { sections, errors }
    },
    q !== null && selectedTypes.length > 0,
  )

  const ready = results.state.status === 'ready' ? results.state.data : null
  const showEntityFilterNotice =
    q !== null && selectedTypes.includes('entity') && !entityListFilterSupported(forgetfulVersion)

  return (
    <div>
      {/* The hosted-browser flush zeroes padding on this root's
          direct children; the inner wrapper carries the inset. */}
      <div className="space-y-5 px-3 pb-3 pt-3">
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            navigate(
              graphRouteHref(route, { browser: 'search', searchQ: searchInput.trim() || null }),
            )
          }}
        >
          <label htmlFor="global-search-input" className="sr-only">
            Search selected node types
          </label>
          <input
            id="global-search-input"
            ref={inputRef}
            aria-label="Search selected node types"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search selected node types"
            title="Search selected node types"
            className="field min-w-0 max-w-none flex-1"
          />
          <button type="submit" aria-label="Apply search" className="btn-compact">
            Apply
          </button>
        </form>

        {q === null ? (
          <p className="text-[12px] text-muted">
            Type to search {selectedTypes.map((t) => nodeTypeLabel(t).toLowerCase()).join(', ')}
          </p>
        ) : null}

        {showEntityFilterNotice ? (
          <p className="text-[11px] leading-relaxed text-muted">
            This Forgetful instance is older than v0.8.2 and may ignore entity search filters.
            Update the backend for reliable entity matches.
          </p>
        ) : null}

        {q !== null && results.state.status === 'loading' && (
          <p className="text-[12px] text-muted">Searching…</p>
        )}
        {q !== null && results.state.status === 'error' && (
          <ErrorPanel
            title="Could not search"
            message={results.state.message}
            onRetry={results.retry}
          />
        )}

        {q !== null &&
          ready !== null &&
          selectedTypes.map((type) => {
            const section = ready.sections[type]
            const error = ready.errors[type]
            const label = SECTION_LABELS[type]
            const seeAll =
              section && section.total > RESULT_LIMIT && q !== null
                ? seeAllHref(type, q, route)
                : null
            return (
              <section key={type} aria-labelledby={`search-${type}-heading`}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 id={`search-${type}-heading`} className="text-[13px] font-semibold text-ink">
                    {label}
                    {section ? ` (${section.total.toLocaleString()})` : ''}
                  </h3>
                  {seeAll && (
                    <a href={seeAll} className="text-[11px] font-medium text-teal hover:underline">
                      See all {section?.total.toLocaleString()}
                    </a>
                  )}
                </div>
                {error !== undefined && (
                  <div className="mt-3">
                    <ErrorPanel
                      title={`Could not load ${label}`}
                      message={error}
                      onRetry={results.retry}
                    />
                  </div>
                )}
                {error === undefined && section && section.items.length === 0 && (
                  <p className="mt-3 text-[12px] text-muted">No {label.toLowerCase()} match</p>
                )}
                {error === undefined && section && section.items.length > 0 && (
                  <ul className="mt-2 divide-y divide-line">
                    {section.items.map((hit) => (
                      <ResultButton
                        key={hit.id}
                        type={type}
                        title={hit.title}
                        meta={hit.meta}
                        obsolete={hit.obsolete}
                        onSelect={() =>
                          onSelectResult
                            ? onSelectResult(type, hit.id, hit.title)
                            : navigate(graphHref({ focus: { type, id: hit.id } }))
                        }
                      />
                    ))}
                  </ul>
                )}
              </section>
            )
          })}
      </div>
    </div>
  )
}
