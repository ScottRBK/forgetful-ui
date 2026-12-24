import { useEffect, useRef, useState } from 'react'
import { listEntities, listMemories } from '../api/client'
import type { EntityRecord, MemoryRecord } from '../api/types'
import { ErrorPanel } from '../components/Feedback'
import { useApiData } from '../hooks/useApiData'
import { entityListFilterSupported } from '../lib/forgetfulVersion'
import type { SearchRoute } from '../router'
import { entitiesHref, memoriesHref, navigate, searchHref } from '../router'

const RESULT_LIMIT = 10

function applySearchFromInput(searchInput: string): void {
  const q = searchInput === '' ? null : searchInput
  navigate(searchHref({ q }))
}

function MemoryResultRow({ memory, q }: { memory: MemoryRecord; q: string }) {
  return (
    <li>
      <a
        href={memoriesHref({ memoryId: memory.id, q })}
        className={`
          block rounded px-3 py-2 hover:bg-canvas/70
          focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-300
        `}
      >
        <span className="block text-[12.5px] font-medium text-ink [overflow-wrap:anywhere]">
          {memory.title}
        </span>
        <span className="mt-0.5 flex items-center gap-1.5 text-[10px] text-muted">
          <span>{memory.importance}</span>
          <span>importance</span>
        </span>
      </a>
    </li>
  )
}

function EntityResultRow({ entity, q }: { entity: EntityRecord; q: string }) {
  return (
    <li>
      <a
        href={entitiesHref({ entityId: entity.id, q })}
        className={`
          block rounded px-3 py-2 hover:bg-canvas/70
          focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-300
        `}
      >
        <span className="block text-[12.5px] font-medium text-ink [overflow-wrap:anywhere]">
          {entity.name}
        </span>
        <span className="mt-0.5 text-[10px] text-muted">{entity.entity_type}</span>
      </a>
    </li>
  )
}

export default function SearchScreen({
  route,
  forgetfulVersion = null,
}: {
  route: SearchRoute
  forgetfulVersion?: string | null
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [searchInput, setSearchInput] = useState(route.q ?? '')

  useEffect(() => {
    setSearchInput(route.q ?? '')
  }, [route.q])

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

  const searchForm = (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        applySearchFromInput(searchInput)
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
        className="field min-w-0 flex-1 sm:max-w-lg"
      />
      <button type="submit" aria-label="Apply search" className="btn-compact">
        Apply
      </button>
    </form>
  )

  const memoryItems = memories.state.status === 'ready' ? memories.state.data.memories : []
  const memoryTotal = memories.state.status === 'ready' ? memories.state.data.total : null

  const entityItems = entities.state.status === 'ready' ? entities.state.data.entities : []
  const entityTotal = entities.state.status === 'ready' ? entities.state.data.total : null

  const showEntityFilterNotice = q !== null && !entityListFilterSupported(forgetfulVersion)

  return (
    <div className="p-4 sm:p-6">
      <div className="max-w-3xl space-y-6">
        <div className="rounded-md border border-line bg-panel p-5">
          {q === null ? (
            <>
              <h2 className="text-[15px] font-semibold text-ink">Search</h2>
              <p className="mt-2 text-[12px] text-muted">Type to search memories and entities</p>
            </>
          ) : null}
          <div className={q === null ? 'mt-4' : undefined}>{searchForm}</div>
        </div>

        {showEntityFilterNotice ? (
          <p className="text-[11px] leading-relaxed text-muted">
            This Forgetful instance is older than v0.8.2 and may ignore entity search filters.
            Update the backend for reliable entity matches.
          </p>
        ) : null}

        {q !== null ? (
          <>
            <section aria-labelledby="search-memories-heading">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id="search-memories-heading" className="text-[14px] font-semibold text-ink">
                  Memories{memoryTotal === null ? '' : ` (${memoryTotal.toLocaleString()})`}
                </h2>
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
                    <MemoryResultRow key={memory.id} memory={memory} q={q} />
                  ))}
                </ul>
              )}
            </section>

            <section aria-labelledby="search-entities-heading">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id="search-entities-heading" className="text-[14px] font-semibold text-ink">
                  Entities{entityTotal === null ? '' : ` (${entityTotal.toLocaleString()})`}
                </h2>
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
                    <EntityResultRow key={entity.id} entity={entity} q={q} />
                  ))}
                </ul>
              )}
            </section>
          </>
        ) : null}
      </div>
    </div>
  )
}
