import type { MemoryCreateResult } from '../../api/client'
import type { LinkedMemoryRecord, ProjectRecord } from '../../api/types'
import { CreateFormCloseButton } from '../../components/BrowserControlsBar'
import { EmptyPanel, ErrorPanel, LoadingRows } from '../../components/Feedback'
import { ArrowLeftIcon, ArrowRightIcon } from '../../components/Icons'
import { MemoryCreate } from '../../components/MemoryCreate'
import type { useProjectOptions } from '../../hooks/useProjectOptions'
import { formatDate, formatShortDate } from '../../lib/format'
import { hasActiveMemoryFilters } from '../../lib/memoryFilters'
import type { PageItem } from '../../lib/pagination'
import type { semanticScoreById } from '../../lib/semanticSearch'
import type { MemoryRoute, MemorySearchMode, MemorySortBy } from '../../router'
import { memoriesHref, navigate } from '../../router'
import type { RecordCreatedHandler } from '../graph/state'
import type { ListState } from './detail'
import { MemoriesFilters, SortHeader } from './filters'

export function MemoriesListPanel({
  route,
  projectOptions,
  listState,
  searchInput,
  setSearchInput,
  searchModeInput,
  setSearchModeInput,
  updatedFromInput,
  setUpdatedFromInput,
  updatedToInput,
  setUpdatedToInput,
  rangeError,
  showCreate,
  setShowCreate,
  createWriteMode,
  total,
  totalPages,
  pages,
  linkedMemories,
  semanticScoresById,
  semanticTruncated,
  semanticLimitReached,
  listNotice,
  projects,
  projectNames,
  writeNotice,
  retry,
  listRef,
  handleObsoleteChange,
  handleProjectChange,
  handleImportanceMinChange,
  handleImportanceMaxChange,
  readyMode,
  createRefused,
  setCreateRefused,
  onSort,
  clearFiltersHref,
  applySearch,
  applyUpdatedRange,
  setWriteNotice,
  onRecordCreated,
  flush = false,
}: {
  route: MemoryRoute
  onRecordCreated?: RecordCreatedHandler
  /** Hosted flush in the shared shell: no card chrome. */
  flush?: boolean
  projectOptions: ReturnType<typeof useProjectOptions>
  listState: ListState
  searchInput: string
  setSearchInput: React.Dispatch<React.SetStateAction<string>>
  searchModeInput: MemorySearchMode
  setSearchModeInput: React.Dispatch<React.SetStateAction<MemorySearchMode>>
  updatedFromInput: string
  setUpdatedFromInput: React.Dispatch<React.SetStateAction<string>>
  updatedToInput: string
  setUpdatedToInput: React.Dispatch<React.SetStateAction<string>>
  rangeError: string | null
  showCreate: boolean
  setShowCreate: React.Dispatch<React.SetStateAction<boolean>>
  createWriteMode: boolean
  total: number
  totalPages: number
  pages: PageItem[]
  linkedMemories: LinkedMemoryRecord[]
  semanticScoresById: ReturnType<typeof semanticScoreById>
  semanticTruncated: boolean
  semanticLimitReached: boolean
  listNotice: string | null
  projects: ProjectRecord[]
  projectNames: Map<number, string>
  writeNotice: string | null
  retry: () => void
  listRef: React.RefObject<HTMLElement | null>
  handleObsoleteChange: (value: string) => void
  handleProjectChange: (value: string) => void
  handleImportanceMinChange: (value: string) => void
  handleImportanceMaxChange: (value: string) => void
  readyMode: MemorySearchMode
  createRefused: boolean
  setCreateRefused: React.Dispatch<React.SetStateAction<boolean>>
  onSort: (sortBy: MemorySortBy) => void
  clearFiltersHref: () => string
  applySearch: () => void
  applyUpdatedRange: () => void
  setWriteNotice: React.Dispatch<React.SetStateAction<string | null>>
}) {
  const semanticActive = route.mode === 'semantic'
  const emptyState =
    listState.status === 'ready' && listState.memories.length === 0
      ? listState.total > 0
        ? 'page-empty'
        : hasActiveMemoryFilters(route)
          ? 'filter-empty'
          : 'instance-empty'
      : null
  function queryContext() {
    return {
      sortBy: route.sortBy,
      sortOrder: route.sortOrder,
      importanceMin: route.importanceMin,
      importanceMax: route.importanceMax,
      q: route.q,
      mode: route.mode,
      updatedFrom: route.updatedFrom,
      updatedTo: route.updatedTo,
      projectId: route.projectId,
    }
  }
  return (
    <section
      ref={listRef}
      className={`memories-list min-w-0 overflow-hidden${flush ? '' : ' panel-raised'}`}
    >
      <MemoriesFilters
        route={route}
        projectOptions={projectOptions}
        searchInput={searchInput}
        setSearchInput={setSearchInput}
        searchModeInput={searchModeInput}
        setSearchModeInput={setSearchModeInput}
        updatedFromInput={updatedFromInput}
        setUpdatedFromInput={setUpdatedFromInput}
        updatedToInput={updatedToInput}
        setUpdatedToInput={setUpdatedToInput}
        rangeError={rangeError}
        showCreate={showCreate}
        setShowCreate={setShowCreate}
        createWriteMode={createWriteMode}
        total={total}
        retry={retry}
        handleObsoleteChange={handleObsoleteChange}
        handleProjectChange={handleProjectChange}
        handleImportanceMinChange={handleImportanceMinChange}
        handleImportanceMaxChange={handleImportanceMaxChange}
        applySearch={applySearch}
        applyUpdatedRange={applyUpdatedRange}
        projects={projects}
        projectNames={projectNames}
        clearFiltersHref={clearFiltersHref}
        listState={listState}
        createRefused={createRefused}
        listNotice={listNotice}
        readyMode={readyMode}
        semanticTruncated={semanticTruncated}
        semanticLimitReached={semanticLimitReached}
      />

      {writeNotice !== null && (
        <p className="border-b border-line px-4 py-2 text-[11px] text-teal-ink" role="status">
          {writeNotice}
        </p>
      )}

      {(createWriteMode || createRefused) && showCreate && (
        <div className="relative border-b border-line px-3 py-3 sm:px-4">
          <CreateFormCloseButton
            label="Close new memory form"
            onClose={() => setShowCreate(false)}
          />
          <MemoryCreate
            onCreated={(result: MemoryCreateResult) => {
              const warningText = (result.plugin_warnings ?? [])
                .map((warning) => warning.message)
                .join(' ')
              setWriteNotice(
                warningText === ''
                  ? `Created memory #${result.id}.`
                  : `Created memory #${result.id}. Saved with warnings: ${warningText}`,
              )
              setShowCreate(false)
              setCreateRefused(false)
              retry()
              if (onRecordCreated) {
                onRecordCreated('memory', result.id, result.title)
              } else {
                navigate(memoriesHref({ memoryId: result.id, page: route.page, ...queryContext() }))
              }
            }}
            onWriteRefused={() => setCreateRefused(true)}
          />
        </div>
      )}

      {listState.status === 'loading' && <LoadingRows />}

      {listState.status === 'error' && (
        <ErrorPanel title="Could not load memories" message={listState.message} onRetry={retry} />
      )}

      {emptyState === 'page-empty' && (
        <EmptyPanel title="No memories on this page">
          <p>
            {route.page > totalPages
              ? `Page ${route.page} is outside the available range (1–${totalPages}).`
              : `Page ${route.page} returned no memories.`}
          </p>
          <p className="mt-3 flex flex-wrap items-center justify-center gap-3">
            <a
              href={memoriesHref({ page: 1, ...queryContext() })}
              className="font-medium text-teal hover:underline"
            >
              First page
            </a>
            <a
              href={memoriesHref({ page: totalPages, ...queryContext() })}
              className="font-medium text-teal hover:underline"
            >
              Last page ({totalPages})
            </a>
            {route.projectId !== null && (
              <a
                href={memoriesHref({ ...queryContext(), projectId: null })}
                className="font-medium text-teal hover:underline"
              >
                Clear project filter
              </a>
            )}
          </p>
        </EmptyPanel>
      )}

      {emptyState === 'filter-empty' && (
        <EmptyPanel title="No memories found">
          {route.importanceMin !== null ||
          route.importanceMax !== null ||
          route.q !== null ||
          route.updatedFrom !== null ||
          route.updatedTo !== null ? (
            <p>
              No memories match the current filters.{' '}
              <a href={clearFiltersHref()} className="font-medium text-teal hover:underline">
                Clear all filters
              </a>
              .
            </p>
          ) : (
            <p>
              This project has no memories in the current view.{' '}
              <a
                href={memoriesHref({ ...queryContext(), projectId: null })}
                className="font-medium text-teal hover:underline"
              >
                Clear the project filter
              </a>
              .
            </p>
          )}
        </EmptyPanel>
      )}

      {emptyState === 'instance-empty' && (
        <EmptyPanel title="No memories found">
          <p>This instance has no memories available.</p>
        </EmptyPanel>
      )}

      {listState.status === 'ready' && listState.memories.length > 0 && (
        <>
          <div className="min-w-0">
            <table className="w-full table-fixed border-collapse" aria-label="Memories">
              <thead>
                <tr className="border-b border-line bg-canvas/70 text-left">
                  <SortHeader
                    label="Memory"
                    shortLabel="Mem."
                    column="title"
                    route={route}
                    onSort={onSort}
                    sortable={!semanticActive}
                    className="th-label memory-col px-3 sm:px-4"
                  />
                  <SortHeader
                    label="Project"
                    shortLabel="Proj."
                    column="project_name"
                    route={route}
                    onSort={onSort}
                    sortable={!semanticActive}
                    className="th-label project-col hidden md:table-cell"
                  />
                  <SortHeader
                    label="Importance"
                    shortLabel="Imp."
                    column="importance"
                    route={route}
                    onSort={onSort}
                    sortable={!semanticActive}
                    className="th-label importance-col"
                  />
                  <SortHeader
                    label="Updated"
                    shortLabel="Upd."
                    column="updated_at"
                    route={route}
                    onSort={onSort}
                    sortable={!semanticActive}
                    className="th-label updated-col hidden sm:table-cell sm:px-4"
                  />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {listState.memories.map((memory) => {
                  const selected = route.memoryId === memory.id
                  const projectLabel = (memory.project_ids ?? [])
                    .map((id) => projectNames.get(id))
                    .filter((name): name is string => Boolean(name))
                    .join(', ')
                  const semanticScore = semanticScoresById.get(memory.id)
                  return (
                    <tr
                      key={memory.id}
                      className={selected ? 'bg-teal-soft/50' : 'hover:bg-canvas/70'}
                    >
                      <td className="memory-cell px-3 py-2.5 align-middle sm:px-4">
                        <a
                          href={memoriesHref({
                            memoryId: memory.id,
                            page: route.page,
                            ...queryContext(),
                          })}
                          className="row-link"
                          data-memory-id={memory.id}
                          aria-current={selected ? 'true' : undefined}
                        >
                          {memory.title}
                        </a>
                        <span className="mt-0.5 flex items-center gap-1.5">
                          {(memory.tags ?? []).slice(0, 2).map((tag) => (
                            <span key={tag} className="text-[10px] text-muted">
                              {tag}
                            </span>
                          ))}
                          {memory.is_obsolete && (
                            <span className="text-[10px] font-medium text-copper">Obsolete</span>
                          )}
                          {readyMode === 'semantic' &&
                            semanticScore !== undefined &&
                            typeof semanticScore.rerank_score === 'number' && (
                              <span className="text-[10px] text-muted">
                                Relevance {semanticScore.rerank_score.toFixed(3)}
                              </span>
                            )}
                        </span>
                      </td>
                      <td
                        className="project-cell hidden truncate py-2.5 text-[11px]
                          text-muted md:table-cell"
                      >
                        {projectLabel || '—'}
                      </td>
                      <td className="importance-cell py-2.5">
                        <span
                          className="chip min-w-7 justify-center bg-canvas text-ink-soft"
                          title={`Importance ${memory.importance} of 10`}
                        >
                          {memory.importance}
                        </span>
                      </td>
                      <td
                        className="updated-cell hidden truncate py-2.5 text-[10px]
                          text-muted sm:table-cell"
                      >
                        <span title={formatDate(memory.updated_at)}>
                          {formatShortDate(memory.updated_at)}
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {readyMode === 'semantic' && linkedMemories.length > 0 && (
            <div className="border-t border-line px-3 py-3 sm:px-4">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                Linked memories
              </h3>
              <ul className="mt-2 space-y-1">
                {linkedMemories.map((linked) => (
                  <li key={`${linked.link_source_id}:${linked.memory.id}`}>
                    <a
                      href={memoriesHref({
                        memoryId: linked.memory.id,
                        page: route.page,
                        ...queryContext(),
                      })}
                      className="row-link"
                      data-linked-memory-id={linked.memory.id}
                      aria-current={route.memoryId === linked.memory.id ? 'true' : undefined}
                    >
                      {linked.memory.title}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {readyMode !== 'semantic' && (
            <div className="pagination-bar">
              <p className="text-[11px] text-muted">
                Page {route.page} of {totalPages}
              </p>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <nav aria-label="Memory pages" className="page-nav">
                  {pages.map((item, index) => {
                    const previous = pages[index - 1]
                    return item === 'gap' ? (
                      <span
                        key={`gap-after-${String(previous)}`}
                        className="page-gap"
                        aria-hidden="true"
                      >
                        …
                      </span>
                    ) : item === route.page ? (
                      <span key={item} className="page-current" aria-current="page">
                        {item}
                      </span>
                    ) : (
                      <a
                        key={item}
                        href={memoriesHref({ page: item, ...queryContext() })}
                        aria-label={`Page ${item}`}
                        className="page-link"
                      >
                        {item}
                      </a>
                    )
                  })}
                </nav>
                <div className="flex items-center gap-1.5">
                  {route.page > 1 ? (
                    <a
                      href={memoriesHref({ page: route.page - 1, ...queryContext() })}
                      className="btn-compact"
                    >
                      <ArrowLeftIcon className="h-3 w-3" />
                      Previous
                    </a>
                  ) : (
                    <span className="btn-disabled">
                      <ArrowLeftIcon className="h-3 w-3" />
                      Previous
                    </span>
                  )}
                  {route.page < totalPages ? (
                    <a
                      href={memoriesHref({ page: route.page + 1, ...queryContext() })}
                      aria-label="Next page"
                      className="btn-compact"
                    >
                      Next
                      <ArrowRightIcon className="h-3 w-3" />
                    </a>
                  ) : (
                    <span className="btn-disabled">
                      Next
                      <ArrowRightIcon className="h-3 w-3" />
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  )
}
