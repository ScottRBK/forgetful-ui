import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ApiError,
  errorNamesField,
  getMemory,
  isAbortError,
  listMemories,
  type MemoryCreateResult,
  type PluginWarning,
  SEMANTIC_SEARCH_K,
  searchMemoriesSemantic,
} from '../../api/client'
import type {
  LinkedMemoryRecord,
  MemoryRecord,
  MemorySearchScore,
  ProjectRecord,
} from '../../api/types'
import { EmptyPanel, ErrorPanel, LoadingRows } from '../../components/Feedback'
import { ArrowLeftIcon, ArrowRightIcon, ExternalIcon, RefreshIcon } from '../../components/Icons'
import IdTitleList from '../../components/IdTitleList'
import { MemoryArchive } from '../../components/MemoryArchive'
import { MemoryCreate } from '../../components/MemoryCreate'
import { MemoryEditor } from '../../components/MemoryEditor'
import { MemoryLinks } from '../../components/MemoryLinks'
import { PluginWarnings } from '../../components/WriteFeedback'
import { useProjectOptions } from '../../hooks/useProjectOptions'
import { useResizablePane } from '../../hooks/useResizablePane'
import { useWriteMode } from '../../hooks/useWriteMode'
import { formatDate, formatShortDate, pluralMemories, safeHttpUrl } from '../../lib/format'
import { clearIdTitleCache } from '../../lib/idTitles'
import {
  datetimeLocalValueToIso,
  hasActiveMemoryFilters,
  isoToDatetimeLocalValue,
} from '../../lib/memoryFilters'
import { pageItems } from '../../lib/pagination'
import { orderMemoriesBySemanticScores, semanticScoreById } from '../../lib/semanticSearch'
import type { MemoryRoute, MemorySearchMode, MemorySortBy } from '../../router'
import { graphHref, memoriesHref, navigate, replaceNavigate } from '../../router'

export const PAGE_SIZE = 20

export type ListState =
  | { status: 'loading' }
  | {
      status: 'ready'
      memories: MemoryRecord[]
      linkedMemories: LinkedMemoryRecord[]
      scores: MemorySearchScore[]
      truncated: boolean
      notice: string | null
      mode: MemorySearchMode
      total: number
      offset: number
    }
  | { status: 'error'; message: string }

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
