import { SEMANTIC_SEARCH_K } from '../../api/client'
import type { ProjectRecord } from '../../api/types'
import { BrowserControlsBar } from '../../components/BrowserControlsBar'
import { RefreshIcon } from '../../components/Icons'
import type { useProjectOptions } from '../../hooks/useProjectOptions'
import { pluralMemories } from '../../lib/format'
import { hasActiveMemoryFilters } from '../../lib/memoryFilters'
import type { MemoryRoute, MemorySearchMode, MemorySortBy } from '../../router'
import { memoriesHref, navigate } from '../../router'
import type { ListState } from './detail'

export function SortHeader({
  label,
  shortLabel,
  column,
  route,
  onSort,
  className,
  sortable = true,
}: {
  label: string
  shortLabel: string
  column: MemorySortBy
  route: MemoryRoute
  onSort: (column: MemorySortBy) => void
  className: string
  sortable?: boolean
}) {
  if (!sortable) {
    // Semantic results are relevance-ordered by the server scores, so a
    // column sort control would promise an order the screen does not apply.
    return (
      <th aria-sort="none" className={className}>
        <span className="sort-label-full">{label}</span>
        <span className="sort-label-short" aria-hidden="true">
          {shortLabel}
        </span>
      </th>
    )
  }
  const active = route.sortBy === column
  const ariaSort = active ? (route.sortOrder === 'asc' ? 'ascending' : 'descending') : 'none'
  const indicator = active ? (route.sortOrder === 'asc' ? '↑' : '↓') : '↕'
  return (
    <th aria-sort={ariaSort} className={className}>
      <button
        type="button"
        onClick={() => onSort(column)}
        className="sort-button"
        aria-label={label}
        title={`Sort by ${label.toLowerCase()}`}
      >
        <span className="sort-label-full">{label}</span>
        <span className="sort-label-short" aria-hidden="true">
          {shortLabel}
        </span>
        <span aria-hidden="true" className="sort-indicator">
          {indicator}
        </span>
      </button>
    </th>
  )
}

export function MemoriesFilters({
  route,
  projectOptions,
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
  retry,
  handleObsoleteChange,
  handleProjectChange,
  handleImportanceMinChange,
  handleImportanceMaxChange,
  applySearch,
  applyUpdatedRange,
  projects,
  projectNames,
  clearFiltersHref,
  listState,
  createRefused,
  listNotice,
  readyMode,
  semanticTruncated,
  semanticLimitReached,
}: {
  route: MemoryRoute
  projectOptions: ReturnType<typeof useProjectOptions>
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
  retry: () => void
  handleObsoleteChange: (value: string) => void
  handleProjectChange: (value: string) => void
  handleImportanceMinChange: (value: string) => void
  handleImportanceMaxChange: (value: string) => void
  applySearch: () => void
  applyUpdatedRange: () => void
  projects: ProjectRecord[]
  projectNames: Map<number, string>
  clearFiltersHref: () => string
  listState: ListState
  createRefused: boolean
  listNotice: string | null
  readyMode: MemorySearchMode
  semanticTruncated: boolean
  semanticLimitReached: boolean
}) {
  const clearSearch = () => {
    setSearchInput('')
    navigate(
      memoriesHref({
        page: 1,
        sortBy: route.sortBy,
        sortOrder: route.sortOrder,
        importanceMin: route.importanceMin,
        importanceMax: route.importanceMax,
        q: null,
        mode: 'substring',
        updatedFrom: route.updatedFrom,
        updatedTo: route.updatedTo,
        projectId: route.projectId,
      }),
    )
  }
  const activeSummaryParts: string[] = []
  if (route.projectId !== null) {
    const match = projects.find((project) => project.id === route.projectId)
    activeSummaryParts.push(match ? `Project: ${match.name}` : `Project #${route.projectId}`)
  }
  if (route.obsolete === 'all') activeSummaryParts.push('Include obsolete')
  if (route.obsolete === 'only') activeSummaryParts.push('Obsolete only')
  if (route.importanceMin !== null && route.importanceMax !== null) {
    activeSummaryParts.push(`Importance ${route.importanceMin}-${route.importanceMax}`)
  } else if (route.importanceMin !== null) {
    activeSummaryParts.push(`Importance ${route.importanceMin}+`)
  } else if (route.importanceMax !== null) {
    activeSummaryParts.push(`Up to importance ${route.importanceMax}`)
  }
  if (route.updatedFrom !== null || route.updatedTo !== null) {
    activeSummaryParts.push('Updated range')
  }
  return (
    <div className="flex flex-col gap-2 border-b border-line px-3 py-3 sm:px-4">
      <BrowserControlsBar
        search={{
          inputId: 'memory-search',
          shortcutSearch: true,
          value: searchInput,
          onChange: setSearchInput,
          placeholder: 'Search title, content, context',
          label: 'Search memories',
          onSubmit: applySearch,
          onClear: clearSearch,
        }}
        controls={[
          {
            id: 'search-mode',
            width: 115,
            node: (
              <>
                <label htmlFor="memory-search-mode" className="sr-only">
                  Search mode
                </label>
                <select
                  id="memory-search-mode"
                  aria-label="Search mode"
                  value={searchModeInput}
                  onChange={(event) =>
                    setSearchModeInput(event.target.value === 'semantic' ? 'semantic' : 'substring')
                  }
                  className="field"
                >
                  <option value="substring">Substring</option>
                  <option value="semantic">Semantic</option>
                </select>
              </>
            ),
          },
          {
            id: 'project',
            width: 140,
            node: (
              <>
                <label htmlFor="project-filter" className="sr-only">
                  Project filter
                </label>
                <select
                  id="project-filter"
                  aria-label="Project filter"
                  value={route.projectId ?? ''}
                  onChange={(event) => handleProjectChange(event.target.value)}
                  className="field"
                >
                  <option value="">All projects</option>
                  {projects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                    </option>
                  ))}
                  {route.projectId !== null && !projectNames.has(route.projectId) && (
                    <option value={route.projectId}>Project {route.projectId}</option>
                  )}
                </select>
              </>
            ),
          },
          {
            id: 'obsolete',
            width: 160,
            node: (
              <>
                <label htmlFor="obsolete-filter" className="sr-only">
                  Obsolete
                </label>
                <select
                  id="obsolete-filter"
                  aria-label="Obsolete filter"
                  value={route.obsolete ?? ''}
                  onChange={(event) => handleObsoleteChange(event.target.value)}
                  className="field max-w-[170px]"
                >
                  <option value="">Not obsolete</option>
                  <option value="all">Include obsolete</option>
                  <option value="only">Obsolete only</option>
                </select>
              </>
            ),
          },
          {
            id: 'importance-min',
            width: 150,
            node: (
              <>
                <label htmlFor="importance-min-filter" className="sr-only">
                  Minimum importance
                </label>
                <select
                  id="importance-min-filter"
                  aria-label="Minimum importance"
                  value={route.importanceMin ?? ''}
                  onChange={(event) => handleImportanceMinChange(event.target.value)}
                  className="field max-w-[150px]"
                >
                  <option value="">Any importance</option>
                  {Array.from({ length: 10 }, (_, index) => index + 1).map((value) => (
                    <option key={value} value={value}>
                      Importance {value}+
                    </option>
                  ))}
                </select>
              </>
            ),
          },
          {
            id: 'importance-max',
            width: 150,
            node: (
              <>
                <label htmlFor="importance-max-filter" className="sr-only">
                  Maximum importance
                </label>
                <select
                  id="importance-max-filter"
                  aria-label="Maximum importance"
                  value={route.importanceMax ?? ''}
                  onChange={(event) => handleImportanceMaxChange(event.target.value)}
                  className="field max-w-[150px]"
                >
                  <option value="">Any ceiling</option>
                  {Array.from({ length: 10 }, (_, index) => index + 1).map((value) => (
                    <option key={value} value={value}>
                      Up to {value}
                    </option>
                  ))}
                </select>
              </>
            ),
          },
          {
            id: 'updated-range',
            width: 360,
            node: (
              <form
                className="flex flex-wrap items-end gap-1.5"
                onSubmit={(event) => {
                  event.preventDefault()
                  applyUpdatedRange()
                }}
              >
                <div>
                  <label
                    htmlFor="updated-from-filter"
                    className="mb-0.5 block text-[10px] font-medium uppercase tracking-wide text-muted"
                  >
                    Updated from
                  </label>
                  <input
                    id="updated-from-filter"
                    aria-label="Updated from"
                    type="datetime-local"
                    value={updatedFromInput}
                    onChange={(event) => setUpdatedFromInput(event.target.value)}
                    className="field"
                  />
                </div>
                <div>
                  <label
                    htmlFor="updated-to-filter"
                    className="mb-0.5 block text-[10px] font-medium uppercase tracking-wide text-muted"
                  >
                    Updated to
                  </label>
                  <input
                    id="updated-to-filter"
                    aria-label="Updated to"
                    type="datetime-local"
                    value={updatedToInput}
                    onChange={(event) => setUpdatedToInput(event.target.value)}
                    className="field"
                  />
                </div>
                <button type="submit" aria-label="Apply updated range" className="btn-compact">
                  Apply
                </button>
              </form>
            ),
          },
          ...(hasActiveMemoryFilters(route)
            ? [
                {
                  id: 'clear-filters',
                  width: 90,
                  node: (
                    <a
                      href={clearFiltersHref()}
                      className="text-[11px] font-medium text-teal hover:underline"
                    >
                      Clear filters
                    </a>
                  ),
                },
              ]
            : []),
        ]}
        count={{
          value: listState.status === 'ready' ? total : null,
          text: listState.status === 'ready' ? pluralMemories(total) : 'Loading',
        }}
        activeSummary={activeSummaryParts.length > 0 ? activeSummaryParts.join(' · ') : null}
        trailing={
          <>
            {(createWriteMode || createRefused) && (
              <button
                type="button"
                onClick={() => setShowCreate((value) => !value)}
                aria-expanded={showCreate}
                className="btn-secondary"
              >
                New memory
              </button>
            )}
            <button
              type="button"
              onClick={retry}
              aria-label="Refresh memories and detail"
              title="Refresh memories and detail"
              className="btn-secondary"
            >
              <RefreshIcon className="h-3.5 w-3.5" />
              <span>Refresh all</span>
            </button>
          </>
        }
      />
      {projectOptions.state.status === 'error' && (
        <span className="inline-flex items-center gap-1.5 text-[10px] text-copper">
          <span title={projectOptions.state.message}>Project filter unavailable</span>
          <button
            type="button"
            onClick={projectOptions.retry}
            className="font-medium text-teal"
            aria-label="Retry project options"
          >
            Retry
          </button>
        </span>
      )}
      {rangeError && (
        <p className="text-[11px] text-copper" role="alert">
          {rangeError}
        </p>
      )}
      {listNotice && (
        <p className="text-[11px] text-teal" role="status">
          {listNotice}
        </p>
      )}
      {readyMode === 'semantic' && (
        <p className="text-[11px] text-muted" role="status">
          Semantic results ordered by relevance score.
          {semanticTruncated ? ' The server truncated the result set.' : ''}
          {semanticLimitReached
            ? ` Showing ${SEMANTIC_SEARCH_K} results, the maximum requested for one search; more may exist beyond this limit.`
            : ''}
        </p>
      )}
    </div>
  )
}
