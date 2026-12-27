import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ApiError,
  errorNamesField,
  getMemory,
  isAbortError,
  listMemories,
  SEMANTIC_SEARCH_K,
  searchMemoriesSemantic,
} from '../api/client'
import { useProjectOptions } from '../hooks/useProjectOptions'
import { useResizablePane } from '../hooks/useResizablePane'
import { useWriteMode } from '../hooks/useWriteMode'
import { clearIdTitleCache } from '../lib/idTitles'
import { datetimeLocalValueToIso, isoToDatetimeLocalValue } from '../lib/memoryFilters'
import { collectResourcePages } from '../lib/resourcePages'
import { orderMemoriesBySemanticScores, semanticScoreById } from '../lib/semanticSearch'
import type { MemoryRoute, MemorySearchMode, MemorySortBy } from '../router'
import { memoriesHref, navigate, replaceNavigate } from '../router'

const PAGE_SIZE = 20

import { pageItems } from '../lib/pagination'
import type { RecordCreatedHandler } from './graph/state'
import { DetailPane, type DetailState, errorMessage, type ListState } from './memories/detail'
import { MemoriesListPanel } from './memories/list'

type SelectionContext = Pick<
  MemoryRoute,
  | 'page'
  | 'projectId'
  | 'sortBy'
  | 'sortOrder'
  | 'importanceMin'
  | 'importanceMax'
  | 'q'
  | 'mode'
  | 'updatedFrom'
  | 'updatedTo'
>

export function MemoriesScreen({
  route,
  writesAdvertised,
  onRecordCreated,
  listOnly = false,
}: {
  route: MemoryRoute
  writesAdvertised: boolean
  onRecordCreated?: RecordCreatedHandler
  /** Hosted in the graph's single left surface: list pane only. */
  listOnly?: boolean
}) {
  const [listState, setListState] = useState<ListState>({ status: 'loading' })
  const [detailState, setDetailState] = useState<DetailState>({ status: 'idle' })
  const projectOptions = useProjectOptions()
  const [refreshToken, setRefreshToken] = useState(0)
  // A memory whose write was refused after the instance disabled writes keeps
  // its forms mounted: the gate lowers everywhere else, but this detail holds
  // the refusal error and the draft that produced it.
  const [refusedId, setRefusedId] = useState<number | null>(null)
  const [writeNotice, setWriteNotice] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [createRefused, setCreateRefused] = useState(false)
  const createWriteMode = useWriteMode(writesAdvertised)
  const [searchInput, setSearchInput] = useState(route.q ?? '')
  const [searchModeInput, setSearchModeInput] = useState<MemorySearchMode>(route.mode)
  const fallbackNoticeRef = useRef<{ q: string; notice: string } | null>(null)
  const [updatedFromInput, setUpdatedFromInput] = useState(
    route.updatedFrom ? isoToDatetimeLocalValue(route.updatedFrom) : '',
  )
  const [updatedToInput, setUpdatedToInput] = useState(
    route.updatedTo ? isoToDatetimeLocalValue(route.updatedTo) : '',
  )
  const [rangeError, setRangeError] = useState<string | null>(null)
  const pane = useResizablePane({
    minWidth: 320,
    maxWidth: 720,
    defaultWidth: 380,
    minListWidth: 360,
    label: 'Resize memory detail',
    controlsId: 'memory-detail',
  })
  const effectiveExpanded = pane.expanded && route.memoryId !== null
  const listRef = useRef<HTMLElement | null>(null)
  const detailRef = useRef<HTMLElement | null>(null)
  const lastRevealedMemoryId = useRef<number | null>(null)
  const lastSelectedMemoryId = useRef<number | null>(null)
  const lastSelectionContext = useRef<SelectionContext | null>(null)

  const offset = (route.page - 1) * PAGE_SIZE

  useEffect(() => {
    setSearchInput(route.q ?? '')
    setSearchModeInput(route.mode)
    setUpdatedFromInput(route.updatedFrom ? isoToDatetimeLocalValue(route.updatedFrom) : '')
    setUpdatedToInput(route.updatedTo ? isoToDatetimeLocalValue(route.updatedTo) : '')
    setRangeError(null)
  }, [route.q, route.mode, route.updatedFrom, route.updatedTo])

  useEffect(() => {
    if (route.memoryId === null) pane.setExpanded(false)
  }, [route.memoryId, pane.setExpanded])

  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshToken triggers a reload
  useEffect(() => {
    const controller = new AbortController()
    let active = true

    setListState({ status: 'loading' })
    const semanticQuery = route.mode === 'semantic' ? route.q : null
    if (semanticQuery !== null && semanticQuery !== '') {
      searchMemoriesSemantic(semanticQuery, controller.signal, route.obsolete)
        .then((response) => {
          if (!active || controller.signal.aborted) return
          const scores = Array.isArray(response.scores) ? response.scores : []
          const primary = Array.isArray(response.primary_memories) ? response.primary_memories : []
          const ordered = orderMemoriesBySemanticScores(primary, scores)
          // The obsolete mode rides the semantic request (above) and
          // is enforced here as the second line for servers that
          // ignore it: only mode keeps flagged obsolete primaries
          // (when the response carries the flag at all), the default
          // drops flagged obsolete primaries. Linked context rows
          // are neighbours and stay as the server returned them.
          const memories =
            route.obsolete === 'only' &&
            ordered.some((memory) => typeof memory.is_obsolete === 'boolean')
              ? ordered.filter((memory) => memory.is_obsolete === true)
              : route.obsolete === null
                ? ordered.filter((memory) => memory.is_obsolete !== true)
                : ordered
          const primaryIds = new Set(memories.map((memory) => memory.id))
          const linkedRaw = Array.isArray(response.linked_memories) ? response.linked_memories : []
          // Linked rows carry no scores (scores align with primary results
          // only), so keep the server's order and drop any that are also
          // primary results.
          const linkedMemories = linkedRaw.filter(
            (linked) => linked.memory && !primaryIds.has(linked.memory.id),
          )
          setListState({
            status: 'ready',
            memories,
            linkedMemories,
            scores,
            truncated: response.truncated === true,
            notice: null,
            mode: 'semantic',
            total:
              typeof response.total_count === 'number' && Number.isFinite(response.total_count)
                ? response.total_count
                : memories.length,
            offset: 0,
          })
        })
        .catch((error: unknown) => {
          if (!active || controller.signal.aborted || isAbortError(error)) return
          if (
            error instanceof ApiError &&
            error.status === 400 &&
            errorNamesField(error, 'query_context')
          ) {
            // An older server still requires query_context and refuses this
            // call. Fall back to the substring list, and replace the current
            // history entry (keeping any open memory) so Back does not return
            // to the semantic URL and refuse it again.
            fallbackNoticeRef.current = {
              q: semanticQuery,
              notice:
                'Semantic search is unavailable on this server, which still requires a ' +
                'search context. Showing substring results.',
            }
            replaceNavigate(
              memoriesHref({
                memoryId: route.memoryId,
                page: route.page,
                projectId: route.projectId,
                sortBy: route.sortBy,
                sortOrder: route.sortOrder,
                importanceMin: route.importanceMin,
                importanceMax: route.importanceMax,
                q: route.q,
                obsolete: route.obsolete,
                mode: 'substring',
                updatedFrom: route.updatedFrom,
                updatedTo: route.updatedTo,
              }),
            )
            return
          }
          setListState({ status: 'error', message: errorMessage(error) })
        })
    } else if (route.obsolete === 'only') {
      // Obsolete-only has no server predicate: collect with obsolete
      // included and filter client-side, with honest filtered totals.
      collectResourcePages(async (limit, pageOffset, pageSignal) => {
        const page = await listMemories(
          {
            limit,
            offset: pageOffset,
            projectId: route.projectId,
            sortBy: route.sortBy,
            sortOrder: route.sortOrder,
            importanceMin: route.importanceMin,
            importanceMax: route.importanceMax,
            q: route.q,
            updatedFrom: route.updatedFrom,
            updatedTo: route.updatedTo,
            includeObsolete: true,
            obsolete: route.obsolete,
          },
          pageSignal,
        )
        return {
          items: page.memories,
          total: page.total,
          limit: page.limit,
          offset: page.offset,
        }
      }, controller.signal)
        .then((all) => {
          if (!active || controller.signal.aborted) return
          const pendingNotice = fallbackNoticeRef.current
          fallbackNoticeRef.current = null
          const filtered = all.items.filter((memory) => memory.is_obsolete === true)
          setListState({
            status: 'ready',
            memories: filtered.slice(offset, offset + PAGE_SIZE),
            linkedMemories: [],
            scores: [],
            truncated: false,
            notice:
              pendingNotice !== null && pendingNotice.q === route.q ? pendingNotice.notice : null,
            mode: 'substring',
            total: filtered.length,
            offset,
          })
        })
        .catch((error: unknown) => {
          if (!active || controller.signal.aborted || isAbortError(error)) return
          setListState({ status: 'error', message: errorMessage(error) })
        })
    } else {
      listMemories(
        {
          limit: PAGE_SIZE,
          offset,
          projectId: route.projectId,
          sortBy: route.sortBy,
          sortOrder: route.sortOrder,
          importanceMin: route.importanceMin,
          importanceMax: route.importanceMax,
          q: route.q,
          updatedFrom: route.updatedFrom,
          updatedTo: route.updatedTo,
          includeObsolete: route.obsolete === 'all',
          obsolete: route.obsolete,
        },
        controller.signal,
      )
        .then((response) => {
          if (!active || controller.signal.aborted) return
          const pendingNotice = fallbackNoticeRef.current
          fallbackNoticeRef.current = null
          setListState({
            status: 'ready',
            memories: Array.isArray(response.memories) ? response.memories : [],
            linkedMemories: [],
            scores: [],
            truncated: false,
            notice:
              pendingNotice !== null && pendingNotice.q === route.q ? pendingNotice.notice : null,
            mode: 'substring',
            total: typeof response.total === 'number' ? response.total : 0,
            offset: typeof response.offset === 'number' ? response.offset : offset,
          })
        })
        .catch((error: unknown) => {
          if (!active || controller.signal.aborted || isAbortError(error)) return
          setListState({ status: 'error', message: errorMessage(error) })
        })
    }

    return () => {
      active = false
      controller.abort()
    }
  }, [
    offset,
    route.mode,
    route.projectId,
    route.sortBy,
    route.sortOrder,
    route.importanceMin,
    route.importanceMax,
    route.q,
    route.updatedFrom,
    route.updatedTo,
    route.obsolete,
    refreshToken,
  ])

  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshToken triggers a reload
  useEffect(() => {
    if (route.memoryId === null) {
      setDetailState({ status: 'idle' })
      return
    }

    const memoryId = route.memoryId
    const controller = new AbortController()
    let active = true

    // A refresh of the same memory (after a save, link or archive) keeps the
    // ready record on screen while the refetch runs. Resetting to loading
    // here unmounts all three write forms, which drops "Saved." status and
    // warnings and discards an unsaved editor draft when you add a link.
    setDetailState((previous) => {
      if (previous.status === 'ready' && previous.memoryId === memoryId) return previous
      if (previous.status === 'loading' && previous.memoryId === memoryId) return previous
      return { status: 'loading', memoryId }
    })
    getMemory(memoryId, controller.signal)
      .then((memory) => {
        if (!active || controller.signal.aborted) return
        setDetailState({ status: 'ready', memoryId, memory })
      })
      .catch((error: unknown) => {
        if (!active || controller.signal.aborted || isAbortError(error)) return
        if (error instanceof ApiError && error.status === 404) {
          setDetailState({ status: 'missing', memoryId })
          return
        }
        setDetailState({ status: 'error', memoryId, message: errorMessage(error) })
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [route.memoryId, refreshToken])

  useEffect(() => {
    const isNarrow =
      typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 1023px)').matches

    if (route.memoryId === null) {
      const previousId = lastSelectedMemoryId.current
      const previousContext = lastSelectionContext.current
      lastSelectedMemoryId.current = null
      lastSelectionContext.current = null
      lastRevealedMemoryId.current = null
      const sameContext =
        previousContext !== null &&
        previousContext.page === route.page &&
        previousContext.projectId === route.projectId &&
        previousContext.sortBy === route.sortBy &&
        previousContext.sortOrder === route.sortOrder &&
        previousContext.importanceMin === route.importanceMin &&
        previousContext.importanceMax === route.importanceMax &&
        previousContext.q === route.q &&
        previousContext.mode === route.mode &&
        previousContext.updatedFrom === route.updatedFrom &&
        previousContext.updatedTo === route.updatedTo
      if (previousId !== null && sameContext && isNarrow) {
        const row = listRef.current?.querySelector<HTMLElement>(`[data-memory-id="${previousId}"]`)
        if (row) {
          row.scrollIntoView({ block: 'center' })
          row.focus({ preventScroll: true })
        } else {
          listRef.current?.scrollIntoView({ block: 'start' })
        }
      }
      return
    }

    lastSelectedMemoryId.current = route.memoryId
    lastSelectionContext.current = {
      page: route.page,
      projectId: route.projectId,
      sortBy: route.sortBy,
      sortOrder: route.sortOrder,
      importanceMin: route.importanceMin,
      importanceMax: route.importanceMax,
      q: route.q,
      mode: route.mode,
      updatedFrom: route.updatedFrom,
      updatedTo: route.updatedTo,
    }
    if (detailState.status === 'idle' || detailState.status === 'loading') return
    if (detailState.memoryId !== route.memoryId) return
    if (lastRevealedMemoryId.current === route.memoryId) return

    lastRevealedMemoryId.current = route.memoryId
    if (!isNarrow) return

    const aside = detailRef.current
    if (!aside) return
    aside.scrollIntoView({ block: 'start' })
    aside.querySelector<HTMLElement>('[data-detail-heading]')?.focus({ preventScroll: true })
  }, [
    route.memoryId,
    detailState,
    route.page,
    route.projectId,
    route.sortBy,
    route.sortOrder,
    route.importanceMin,
    route.importanceMax,
    route.q,
    route.mode,
    route.updatedFrom,
    route.updatedTo,
  ])

  const projects = projectOptions.state.status === 'ready' ? projectOptions.state.data.projects : []
  const projectNames = useMemo(
    () => new Map(projects.map((project) => [project.id, project.name])),
    [projects],
  )

  const total = listState.status === 'ready' ? listState.total : 0
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const pages = pageItems(route.page, totalPages)
  const readyMode: MemorySearchMode = listState.status === 'ready' ? listState.mode : 'substring'
  const linkedMemories = listState.status === 'ready' ? listState.linkedMemories : []
  const semanticScores = listState.status === 'ready' ? listState.scores : []
  const semanticTruncated = listState.status === 'ready' ? listState.truncated : false
  const semanticLimitReached =
    listState.status === 'ready' &&
    listState.mode === 'semantic' &&
    listState.memories.length === SEMANTIC_SEARCH_K
  const listNotice = listState.status === 'ready' ? listState.notice : null
  const semanticScoresById = useMemo(() => semanticScoreById(semanticScores), [semanticScores])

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

  function handleObsoleteChange(value: string): void {
    const obsolete = value === 'all' || value === 'only' ? value : null
    // Like the other list filters, obsolete filtering applies to the
    // substring list only.
    navigate(memoriesHref({ page: 1, ...queryContext(), obsolete, mode: 'substring' }))
  }

  function handleProjectChange(value: string): void {
    const projectId = value === '' ? null : Number(value)
    // Project, importance, and date filters only apply to the substring list;
    // changing one leaves semantic mode rather than being silently ignored by it.
    navigate(memoriesHref({ page: 1, ...queryContext(), projectId, mode: 'substring' }))
  }

  function handleImportanceMinChange(value: string): void {
    const importanceMin = value === '' ? null : Number(value)
    const importanceMax =
      importanceMin !== null && route.importanceMax !== null && importanceMin > route.importanceMax
        ? null
        : route.importanceMax
    navigate(
      memoriesHref({ page: 1, ...queryContext(), importanceMin, importanceMax, mode: 'substring' }),
    )
  }

  function handleImportanceMaxChange(value: string): void {
    const importanceMax = value === '' ? null : Number(value)
    if (
      importanceMax !== null &&
      route.importanceMin !== null &&
      route.importanceMin > importanceMax
    ) {
      setRangeError('Maximum importance must be at least the minimum.')
      return
    }
    setRangeError(null)
    navigate(memoriesHref({ page: 1, ...queryContext(), importanceMax, mode: 'substring' }))
  }

  function applySearch(): void {
    const q = searchInput === '' ? null : searchInput
    if (q !== null && searchModeInput === 'semantic') {
      // The semantic endpoint takes only the query, so a semantic search
      // starts from a clean route instead of carrying substring-only filters.
      navigate(memoriesHref({ page: 1, q, mode: 'semantic' }))
      return
    }
    navigate(memoriesHref({ page: 1, ...queryContext(), q, mode: 'substring' }))
  }

  function applyUpdatedRange(): void {
    const updatedFrom = datetimeLocalValueToIso(updatedFromInput)
    const updatedTo = datetimeLocalValueToIso(updatedToInput)
    if (updatedFromInput !== '' && updatedFrom === null) {
      setRangeError('Updated from must be a valid date and time.')
      return
    }
    if (updatedToInput !== '' && updatedTo === null) {
      setRangeError('Updated to must be a valid date and time.')
      return
    }
    if (updatedFrom !== null && updatedTo !== null && new Date(updatedFrom) > new Date(updatedTo)) {
      setRangeError('Updated from must not be after updated to.')
      return
    }
    setRangeError(null)
    navigate(
      memoriesHref({
        page: 1,
        ...queryContext(),
        mode: 'substring',
        updatedFrom,
        updatedTo,
      }),
    )
  }

  function handleSort(column: MemorySortBy): void {
    const nextOrder =
      route.sortBy === column ? (route.sortOrder === 'desc' ? 'asc' : 'desc') : 'desc'
    navigate(
      memoriesHref({
        page: 1,
        ...queryContext(),
        sortBy: column,
        sortOrder: nextOrder,
        mode: 'substring',
      }),
    )
  }

  function clearFiltersHref(): string {
    return memoriesHref({ page: 1, sortBy: route.sortBy, sortOrder: route.sortOrder })
  }

  function retry(): void {
    // Every explicit refresh and every post-write refetch on this screen
    // (onMemoryChanged is this same function) starts from fresh titles.
    clearIdTitleCache()
    setRefreshToken((value) => value + 1)
  }

  return (
    <div
      ref={pane.layoutRef}
      className={listOnly ? 'min-h-0' : `memories-layout${effectiveExpanded ? ' is-expanded' : ''}`}
      data-memories-layout
      style={listOnly ? undefined : pane.layoutStyle}
    >
      <MemoriesListPanel
        flush={listOnly}
        route={route}
        onRecordCreated={onRecordCreated}
        projectOptions={projectOptions}
        listState={listState}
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
        totalPages={totalPages}
        pages={pages}
        linkedMemories={linkedMemories}
        semanticScoresById={semanticScoresById}
        semanticTruncated={semanticTruncated}
        semanticLimitReached={semanticLimitReached}
        listNotice={listNotice}
        projects={projects}
        projectNames={projectNames}
        writeNotice={writeNotice}
        retry={retry}
        listRef={listRef}
        handleObsoleteChange={handleObsoleteChange}
        handleProjectChange={handleProjectChange}
        handleImportanceMinChange={handleImportanceMinChange}
        handleImportanceMaxChange={handleImportanceMaxChange}
        readyMode={readyMode}
        createRefused={createRefused}
        setCreateRefused={setCreateRefused}
        onSort={handleSort}
        clearFiltersHref={clearFiltersHref}
        applySearch={applySearch}
        applyUpdatedRange={applyUpdatedRange}
        setWriteNotice={setWriteNotice}
      />

      {!listOnly && (
        <>
          <div data-resize-handle {...pane.handleProps} className="detail-resize-handle">
            <span className="detail-resize-grip" aria-hidden="true" />
          </div>

          <aside
            ref={detailRef}
            id="memory-detail"
            data-memory-detail
            className={`memories-detail panel-raised min-w-0 overflow-hidden ${
              effectiveExpanded ? '' : 'lg:sticky lg:top-4'
            }`}
          >
            <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                Memory detail
              </p>
              {(route.memoryId !== null || effectiveExpanded) && (
                <button
                  type="button"
                  onClick={() => pane.setExpanded((value) => !value)}
                  className="btn-compact hidden lg:inline-flex"
                  aria-pressed={effectiveExpanded}
                >
                  {effectiveExpanded ? 'Restore detail' : 'Expand detail'}
                </button>
              )}
            </div>
            <DetailPane
              state={detailState}
              projects={projects}
              memoryId={route.memoryId}
              route={route}
              onRetry={retry}
              onMemoryChanged={retry}
              onWriteRefused={() => {
                if (route.memoryId !== null) setRefusedId(route.memoryId)
              }}
              writesAdvertised={writesAdvertised}
              writeLocked={refusedId !== null && refusedId === route.memoryId}
            />
          </aside>
        </>
      )}
    </div>
  )
}
