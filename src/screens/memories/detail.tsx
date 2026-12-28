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

export const DETAIL_SKELETON = ['one', 'two', 'three', 'four', 'five'] as const

export type DetailState =
  | { status: 'idle' }
  | { status: 'loading'; memoryId: number }
  | { status: 'ready'; memoryId: number; memory: MemoryRecord }
  | { status: 'missing'; memoryId: number }
  | { status: 'error'; memoryId: number; message: string }

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'The request failed.'
}

export function DetailField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="border-b border-line/80 py-2 last:border-0">
      <dt className="text-[10px] font-medium uppercase tracking-[0.12em] text-muted">{label}</dt>
      <dd className="mt-0.5 break-words text-[12px] text-ink-soft">{children}</dd>
    </div>
  )
}

export function DetailPane({
  state,
  projects,
  memoryId,
  route,
  onRetry,
  onMemoryChanged,
  onWriteRefused,
  writesAdvertised,
  writeLocked,
}: {
  state: DetailState
  projects: ProjectRecord[]
  memoryId: number | null
  route: MemoryRoute
  onRetry: () => void
  onMemoryChanged: () => void
  onWriteRefused: () => void
  writesAdvertised: boolean
  writeLocked: boolean
}) {
  const writeMode = useWriteMode(writesAdvertised)
  const [savedNotice, setSavedNotice] = useState<{ memoryId: number } | null>(null)
  // The restore result lives here, not in the archived panel: the refetch
  // after a restore flips the record to not-obsolete and unmounts that
  // panel, which used to take the confirmation and its warnings with it.
  const [restoreNotice, setRestoreNotice] = useState<{
    memoryId: number
    warnings: PluginWarning[]
  } | null>(null)
  const archivedNow = state.status === 'ready' && state.memory.is_obsolete
  useEffect(() => {
    if (archivedNow) setRestoreNotice(null)
  }, [archivedNow])
  const projectNames = useMemo(
    () => new Map(projects.map((project) => [project.id, project.name])),
    [projects],
  )

  if (memoryId === null) {
    return (
      <div className="p-5">
        <p className="text-[13px] font-medium text-ink">Select a memory</p>
        <p className="mt-1.5 text-[12px] leading-relaxed text-muted">
          Choose a row to read its full content and provenance. The graph opens around the selected
          memory.
        </p>
      </div>
    )
  }

  if (state.status === 'loading') {
    return (
      <div className="p-5" aria-busy="true">
        <span className="sr-only">Loading memory detail…</span>
        <div className="h-4 w-3/4 animate-pulse rounded bg-slate-200" />
        <div className="mt-3 h-3 w-1/2 animate-pulse rounded bg-slate-200/70" />
        <div className="mt-6 space-y-2">
          {DETAIL_SKELETON.map((row) => (
            <div key={row} className="h-3 animate-pulse rounded bg-slate-200/60" />
          ))}
        </div>
      </div>
    )
  }

  if (state.status === 'missing') {
    return (
      <div className="p-5">
        <p className="text-[13px] font-semibold text-copper">Memory not found</p>
        <p className="mt-1.5 text-[12px] leading-relaxed text-muted">
          Memory #{memoryId} is unavailable. It may have been deleted after the list loaded.
        </p>
        <div className="mt-4 flex flex-wrap gap-3 text-[12px]">
          <a
            href={memoriesHref({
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
            })}
            className="font-medium text-teal"
          >
            Return to list
          </a>
          <button
            type="button"
            onClick={onRetry}
            className="font-medium text-ink-soft hover:text-ink"
          >
            Try again
          </button>
        </div>
      </div>
    )
  }

  if (state.status === 'error') {
    return (
      <div className="p-3">
        <ErrorPanel title="Could not load memory" message={state.message} onRetry={onRetry} />
      </div>
    )
  }

  if (state.status !== 'ready') return null

  const memory = state.memory
  const sourceUrl = safeHttpUrl(memory.source_url)
  const projectsForMemory = (memory.project_ids ?? [])
    .map((id) => projectNames.get(id))
    .filter((name): name is string => Boolean(name))
  const tags = memory.tags ?? []
  const keywords = memory.keywords ?? []

  return (
    <div className="p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-muted">
            Memory #{memory.id}
          </p>
          <h2 className="detail-title mt-1.5" data-detail-heading tabIndex={-1}>
            {memory.title}
          </h2>
        </div>
        <a
          href={graphHref({
            focus: { type: 'memory', id: memory.id },
            page: route.page,
            projectId: route.projectId,
            depth: 1,
            sortBy: route.sortBy,
            sortOrder: route.sortOrder,
            importanceMin: route.importanceMin,
            importanceMax: route.importanceMax,
            q: route.q,
            mode: route.mode,
            updatedFrom: route.updatedFrom,
            updatedTo: route.updatedTo,
          })}
          className="btn-secondary shrink-0"
        >
          Open graph
        </a>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <span className="chip bg-teal-soft text-teal-ink">Importance {memory.importance}/10</span>
        {memory.is_obsolete && <span className="chip bg-copper-soft text-copper">Obsolete</span>}
        {tags.slice(0, 5).map((tag) => (
          <span
            key={tag}
            className="rounded border border-line px-1.5 py-0.5 text-[10px] text-muted"
          >
            {tag}
          </span>
        ))}
      </div>

      <div className="mt-4 rounded border border-line bg-canvas/60 p-3">
        <p className="prose-copy">{memory.content || 'No content recorded.'}</p>
      </div>

      {memory.context && (
        <div className="mt-3">
          <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-muted">Context</p>
          <p className="prose-copy mt-1">{memory.context}</p>
        </div>
      )}

      <dl className="mt-4">
        <DetailField label="Projects">
          {projectsForMemory.length > 0 ? projectsForMemory.join(', ') : 'None'}
        </DetailField>
        <DetailField label="Created">{formatDate(memory.created_at)}</DetailField>
        <DetailField label="Updated">{formatDate(memory.updated_at)}</DetailField>
        <DetailField label="Keywords">
          {keywords.length > 0 ? keywords.join(', ') : 'None'}
        </DetailField>
        <DetailField label="Linked memories">
          <IdTitleList
            kind="memory"
            ids={memory.linked_memory_ids ?? []}
            hrefForId={(id) => memoriesHref({ memoryId: id })}
          />
        </DetailField>
        <DetailField label="Access count">{memory.access_count ?? 0}</DetailField>
        <DetailField label="Source repo">{memory.source_repo ?? '—'}</DetailField>
        <DetailField label="Source files">
          {(memory.source_files ?? []).length > 0 ? (memory.source_files ?? []).join(', ') : '—'}
        </DetailField>
        <DetailField label="Source URL">
          {sourceUrl ? (
            <a
              href={sourceUrl}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center gap-1 break-all font-medium text-teal
                hover:underline"
            >
              {sourceUrl}
              <ExternalIcon className="h-3 w-3 shrink-0" />
            </a>
          ) : (
            memory.source_url || '—'
          )}
        </DetailField>
        <DetailField label="Encoding">
          {[memory.encoding_agent, memory.encoding_version].filter(Boolean).join(' · ') || '—'}
        </DetailField>
      </dl>

      {(writeMode || writeLocked) && (
        <section className="mt-4 space-y-3" aria-label="Write actions">
          {writeLocked && !writeMode && (
            <p className="rounded border border-copper/25 bg-copper-soft/60 p-2 text-[11px] leading-relaxed text-copper">
              Writes are disabled on this instance. The forms below kept your work; sending it was
              refused.
            </p>
          )}
          {savedNotice !== null && savedNotice.memoryId === memory.id && (
            <p className="text-[11px] text-teal-ink" role="status">
              Saved.
            </p>
          )}
          <MemoryEditor
            memory={memory}
            onSaved={(updated) => {
              setSavedNotice({ memoryId: updated.id })
              onMemoryChanged()
            }}
            onEdited={() => setSavedNotice(null)}
            onWriteRefused={onWriteRefused}
          />
          <MemoryLinks
            memory={memory}
            onChanged={onMemoryChanged}
            onWriteRefused={onWriteRefused}
          />
          {restoreNotice !== null && restoreNotice.memoryId === memory.id && (
            <div className="rounded border border-line p-3" role="status">
              <p className="text-[11px] text-teal-ink">Restored.</p>
              <PluginWarnings warnings={restoreNotice.warnings} />
            </div>
          )}
          <MemoryArchive
            memory={memory}
            onChanged={onMemoryChanged}
            onWriteRefused={onWriteRefused}
            onRestored={(warnings) => setRestoreNotice({ memoryId: memory.id, warnings })}
          />
        </section>
      )}
    </div>
  )
}
