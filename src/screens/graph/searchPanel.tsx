import { useEffect, useRef, useState } from 'react'
import { listEntities, listMemories } from '../../api/client'
import type { EntityRecord, GraphNodeType, MemoryRecord } from '../../api/types'
import { ErrorPanel } from '../../components/Feedback'
import { useApiData } from '../../hooks/useApiData'
import { entityListFilterSupported } from '../../lib/forgetfulVersion'
import {
  entitiesHref,
  type GraphRoute,
  graphHref,
  graphRouteHref,
  memoriesHref,
  navigate,
} from '../../router'

const RESULT_LIMIT = 10

function ResultButton({
  title,
  meta,
  onSelect,
}: {
  title: string
  meta: string
  onSelect: () => void
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        className="block w-full rounded px-3 py-2 text-left hover:bg-canvas/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-300"
      >
        <span className="block text-[12.5px] font-medium text-ink [overflow-wrap:anywhere]">
          {title}
        </span>
        <span className="mt-0.5 block text-[10px] text-muted">{meta}</span>
      </button>
    </li>
  )
}

/**
 * Cross-type search in the left column (restored PR #9 behaviour as
 * graph state): parallel memory/entity queries grouped by type with
 * totals. Selecting a result pans the graph to that node and opens
 * its detail; See all opens the corresponding panel filtered by q.
 */
export function SearchPanel({
  route,
  forgetfulVersion,
  onSelectResult,
}: {
  route: GraphRoute
  forgetfulVersion: string | null
  onSelectResult?: (type: GraphNodeType, id: number, label?: string) => void
}) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [searchInput, setSearchInput] = useState(route.q ?? '')
  useEffect(() => setSearchInput(route.q ?? ''), [route.q])
  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const q = route.q
  const memories = useApiData(
    `search-memories-${q ?? ''}`,
    (signal) =>
      listMemories(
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
        },
        signal,
      ),
    q !== null,
  )
  const entities = useApiData(
    `search-entities-${q ?? ''}`,
    (signal) => listEntities({ q, entityType: null, limit: RESULT_LIMIT, offset: 0 }, signal),
    q !== null,
  )

  const memoryItems: MemoryRecord[] =
    memories.state.status === 'ready' ? memories.state.data.memories : []
  const memoryTotal =
    memories.state.status === 'ready' && typeof memories.state.data.total === 'number'
      ? memories.state.data.total
      : null
  const entityItems: EntityRecord[] =
    entities.state.status === 'ready' ? entities.state.data.entities : []
  const entityTotal =
    entities.state.status === 'ready' && typeof entities.state.data.total === 'number'
      ? entities.state.data.total
      : null
  const showEntityFilterNotice = q !== null && !entityListFilterSupported(forgetfulVersion)

  return (
    <div className="space-y-5 p-3">
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          navigate(graphRouteHref(route, { browser: 'search', q: searchInput.trim() || null }))
        }}
      >
        <label htmlFor="global-search-input" className="sr-only">
          Search memories and entities
        </label>
        <input
          id="global-search-input"
          ref={inputRef}
          aria-label="Search memories and entities"
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
          placeholder="Search across memories and entities"
          className="field min-w-0 flex-1"
        />
        <button type="submit" aria-label="Apply search" className="btn-compact">
          Apply
        </button>
      </form>

      {q === null ? (
        <p className="text-[12px] text-muted">Type to search memories and entities</p>
      ) : null}

      {showEntityFilterNotice ? (
        <p className="text-[11px] leading-relaxed text-muted">
          This Forgetful instance is older than v0.8.2 and may ignore entity search filters. Update
          the backend for reliable entity matches.
        </p>
      ) : null}

      {q !== null ? (
        <>
          <section aria-labelledby="search-memories-heading">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 id="search-memories-heading" className="text-[13px] font-semibold text-ink">
                Memories{memoryTotal === null ? '' : ` (${memoryTotal.toLocaleString()})`}
              </h3>
              {memoryTotal !== null && memoryTotal > RESULT_LIMIT && (
                <a
                  href={memoriesHref({ q })}
                  className="text-[11px] font-medium text-teal hover:underline"
                >
                  See all {memoryTotal.toLocaleString()}
                </a>
              )}
            </div>
            {memories.state.status === 'loading' && (
              <p className="mt-3 text-[12px] text-muted">Loading memories…</p>
            )}
            {memories.state.status === 'error' && (
              <div className="mt-3">
                <ErrorPanel
                  title="Could not load memories"
                  message={memories.state.message}
                  onRetry={memories.retry}
                />
              </div>
            )}
            {memories.state.status === 'ready' && memoryItems.length === 0 && (
              <p className="mt-3 text-[12px] text-muted">No memories match</p>
            )}
            {memories.state.status === 'ready' && memoryItems.length > 0 && (
              <ul className="mt-3 divide-y divide-line rounded-md border border-line bg-panel">
                {memoryItems.map((memory) => (
                  <ResultButton
                    key={memory.id}
                    title={memory.title}
                    meta={`${memory.importance} importance`}
                    onSelect={() =>
                      onSelectResult
                        ? onSelectResult('memory', memory.id, memory.title)
                        : navigate(graphHref({ focus: { type: 'memory', id: memory.id } }))
                    }
                  />
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="search-entities-heading">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 id="search-entities-heading" className="text-[13px] font-semibold text-ink">
                Entities{entityTotal === null ? '' : ` (${entityTotal.toLocaleString()})`}
              </h3>
              {entityTotal !== null && entityTotal > RESULT_LIMIT && (
                <a
                  href={entitiesHref({ q })}
                  className="text-[11px] font-medium text-teal hover:underline"
                >
                  See all {entityTotal.toLocaleString()}
                </a>
              )}
            </div>
            {entities.state.status === 'loading' && (
              <p className="mt-3 text-[12px] text-muted">Loading entities…</p>
            )}
            {entities.state.status === 'error' && (
              <div className="mt-3">
                <ErrorPanel
                  title="Could not load entities"
                  message={entities.state.message}
                  onRetry={entities.retry}
                />
              </div>
            )}
            {entities.state.status === 'ready' && entityItems.length === 0 && (
              <p className="mt-3 text-[12px] text-muted">No entities match</p>
            )}
            {entities.state.status === 'ready' && entityItems.length > 0 && (
              <ul className="mt-3 divide-y divide-line rounded-md border border-line bg-panel">
                {entityItems.map((entity) => (
                  <ResultButton
                    key={entity.id}
                    title={entity.name}
                    meta={entity.entity_type}
                    onSelect={() =>
                      onSelectResult
                        ? onSelectResult('entity', entity.id, entity.name)
                        : navigate(graphHref({ focus: { type: 'entity', id: entity.id } }))
                    }
                  />
                ))}
              </ul>
            )}
          </section>
        </>
      ) : null}
    </div>
  )
}
