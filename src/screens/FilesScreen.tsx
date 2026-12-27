import { useEffect, useState } from 'react'
import { getFile, listFiles } from '../api/client'
import { BrowserControlsBar, CreateFormCloseButton } from '../components/BrowserControlsBar'
import { DetailField } from '../components/DetailField'
import { EmptyPanel, ErrorPanel } from '../components/Feedback'
import { FileCreateForm, FileDelete, FileEditor } from '../components/FileWrite'
import { OutOfRangePanel } from '../components/OutOfRangePanel'
import { PaginationBar } from '../components/PaginationBar'
import { ProjectSelect } from '../components/ProjectSelect'
import { ResourceLayout } from '../components/ResourceLayout'
import { useApiData } from '../hooks/useApiData'
import { type CapabilityState, featureState } from '../hooks/useCapabilities'
import { useWriteMode } from '../hooks/useWriteMode'
import { formatDate } from '../lib/format'
import {
  collectResourcePages,
  RESOURCE_PAGE_SIZE,
  resourceOffset,
  resourceTotalPages,
} from '../lib/resourcePages'
import type { FilesRoute } from '../router'
import { filesHref, navigate } from '../router'
import type { RecordCreatedHandler } from './graph/state'

function formatBytes(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—'
  if (value < 1024) return `${value} bytes`
  return `${(value / 1024).toFixed(1)} KiB`
}

function FileDetail({ fileId, writesAdvertised }: { fileId: number; writesAdvertised: boolean }) {
  const writeMode = useWriteMode(writesAdvertised)
  const detail = useApiData(`file-${fileId}`, (signal) => getFile(fileId, signal))
  const [savedNotice, setSavedNotice] = useState<{ id: number } | null>(null)
  if (detail.state.status === 'loading')
    return <p className="p-4 text-[12px] text-muted">Loading file metadata…</p>
  if (detail.state.status === 'error') {
    if (detail.state.httpStatus === 404)
      return (
        <EmptyPanel title="File not found">
          <p>This file is unavailable.</p>
        </EmptyPanel>
      )
    return (
      <ErrorPanel
        title="Could not load file"
        message={detail.state.message}
        onRetry={detail.retry}
      />
    )
  }
  if (detail.state.status !== 'ready') return null
  const file = detail.state.data
  return (
    <div className="p-4">
      <h3 className="text-[16px] font-semibold text-ink">{file.filename}</h3>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <span className="chip bg-teal-soft text-teal-ink">{file.mime_type ?? 'unknown type'}</span>
        {(file.tags ?? []).map((tag) => (
          <span key={tag} className="chip bg-canvas text-muted">
            {tag}
          </span>
        ))}
      </div>
      <p className="mt-3 text-[12px] text-ink-soft">{file.description}</p>
      <p className="mt-3 rounded border border-line bg-canvas/60 p-3 text-[11px] text-muted">
        Binary content is not displayed.
      </p>
      <dl className="mt-4">
        <DetailField label="Size">{formatBytes(file.size_bytes)}</DetailField>
        <DetailField label="Project">{file.project_id ?? '—'}</DetailField>
        <DetailField label="Created">{formatDate(file.created_at)}</DetailField>
        <DetailField label="Updated">{formatDate(file.updated_at)}</DetailField>
      </dl>
      {writeMode && (
        <div className="mt-4 space-y-3">
          {savedNotice !== null && savedNotice.id === file.id && (
            <p className="text-[11px] text-teal-ink" role="status">
              Saved.
            </p>
          )}
          <FileEditor
            file={file}
            onSaved={(updated) => {
              setSavedNotice({ id: updated.id })
              detail.retry()
            }}
            onEdited={() => setSavedNotice(null)}
            onWriteRefused={() => undefined}
          />
          <FileDelete
            file={file}
            onDeleted={() => navigate(filesHref({}))}
            onWriteRefused={() => undefined}
          />
        </div>
      )}
    </div>
  )
}

export default function FilesScreen({
  onRecordCreated,
  route,
  capabilities,
  retryCapabilities,
  writesAdvertised = false,
  listOnly = false,
}: {
  route: FilesRoute
  capabilities: CapabilityState
  retryCapabilities: () => void
  writesAdvertised?: boolean
  listOnly?: boolean
  onRecordCreated?: RecordCreatedHandler
}) {
  const writeMode = useWriteMode(writesAdvertised)
  const [showCreate, setShowCreate] = useState(false)
  const [mimeInput, setMimeInput] = useState(route.mimeType ?? '')
  useEffect(() => setMimeInput(route.mimeType ?? ''), [route.mimeType])
  const [searchInput, setSearchInput] = useState(route.q ?? '')
  useEffect(() => setSearchInput(route.q ?? ''), [route.q])
  const files = featureState(capabilities, 'files')
  const canRead = files === 'enabled' || files === 'unknown'
  const offset = resourceOffset(route.page, RESOURCE_PAGE_SIZE)
  const list = useApiData(
    `files-${route.page}-${route.projectId ?? ''}-${route.mimeType ?? ''}-${route.q ?? ''}`,
    async (signal) => {
      if (route.q) {
        const all = await collectResourcePages(async (limit, pageOffset, pageSignal) => {
          const page = await listFiles(
            { projectId: route.projectId, mimeType: route.mimeType, limit, offset: pageOffset },
            pageSignal,
          )
          return { items: page.files, total: page.total, limit: page.limit, offset: page.offset }
        }, signal)
        const needle = route.q.toLowerCase()
        const filtered = all.items.filter((f) => f.filename.toLowerCase().includes(needle))
        return {
          files: filtered.slice(offset, offset + RESOURCE_PAGE_SIZE),
          total: filtered.length,
          limit: RESOURCE_PAGE_SIZE,
          offset,
        }
      }
      return listFiles(
        {
          projectId: route.projectId,
          mimeType: route.mimeType,
          limit: RESOURCE_PAGE_SIZE,
          offset,
        },
        signal,
      )
    },
    canRead,
  )
  const items = list.state.status === 'ready' ? list.state.data.files : []
  const total = list.state.status === 'ready' ? list.state.data.total : 0
  const totalPages = resourceTotalPages(total, RESOURCE_PAGE_SIZE)

  function update(params: {
    projectId?: number | null
    mimeType?: string | null
    q?: string | null
  }) {
    navigate(
      filesHref({
        fileId: route.fileId,
        projectId: route.projectId,
        mimeType: route.mimeType,
        q: route.q,
        ...params,
      }),
    )
  }

  if (files === 'loading')
    return <div className="p-4 text-[12px] text-muted">Checking file availability…</div>
  if (files === 'disabled') {
    return (
      <div className="p-4 sm:p-5">
        <div className="rounded-md border border-line bg-panel p-5">
          <p className="text-[14px] font-semibold text-ink">Files are unavailable</p>
          <p className="mt-2 max-w-lg text-[12px] text-muted">
            This instance reports file support as disabled. File data and project filters were not
            requested.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-3 p-4 sm:p-5">
      {files === 'unknown' && (
        <div
          className={`
          flex flex-wrap items-center gap-2 rounded border border-warn-ink/20
          bg-warn-soft px-3 py-2 text-[11px] text-warn-ink
        `}
        >
          <span>File availability is unknown. Attempting a read-only request.</span>
          <button type="button" onClick={retryCapabilities} className="btn-compact">
            Retry status
          </button>
        </div>
      )}
      <ResourceLayout
        listOnly={listOnly}
        listTitle="Files"
        detailTitle="File metadata"
        selectedId={route.fileId}
        backHref={filesHref({
          page: route.page,
          projectId: route.projectId,
          mimeType: route.mimeType,
          q: route.q,
        })}
        list={
          <>
            <BrowserControlsBar
              className="border-b border-line px-3 py-2.5"
              trailing={
                writeMode ? (
                  <button
                    type="button"
                    className="btn-compact"
                    aria-expanded={showCreate}
                    onClick={() => setShowCreate((value) => !value)}
                  >
                    New file
                  </button>
                ) : null
              }
              search={{
                value: searchInput,
                onChange: setSearchInput,
                placeholder: 'Search titles',
                label: 'Search files by name',
                onSubmit: () => update({ q: searchInput.trim() || null }),
              }}
              controls={[
                {
                  id: 'project',
                  width: 140,
                  node: (
                    <>
                      <ProjectSelect
                        value={route.projectId}
                        onChange={(projectId) => update({ projectId })}
                      />
                    </>
                  ),
                },
                {
                  id: 'mime-type',
                  width: 200,
                  node: (
                    <>
                      <form
                        className="flex min-w-0 items-center gap-1.5"
                        onSubmit={(event) => {
                          event.preventDefault()
                          update({ mimeType: mimeInput.trim() || null })
                        }}
                      >
                        <label htmlFor="file-mime-filter" className="sr-only">
                          MIME type filter
                        </label>
                        <input
                          id="file-mime-filter"
                          aria-label="MIME type filter"
                          value={mimeInput}
                          onChange={(event) => setMimeInput(event.target.value)}
                          placeholder="MIME type"
                          className="field max-w-[150px]"
                        />
                        <button
                          type="submit"
                          aria-label="Apply MIME filter"
                          className="btn-compact"
                        >
                          Apply
                        </button>
                      </form>
                    </>
                  ),
                },
              ]}
              count={{
                value: list.state.status === 'ready' ? list.state.data.total : null,
                text: list.state.status === 'ready' ? `${list.state.data.total} total` : 'Loading',
              }}
              activeSummary={
                [
                  route.projectId !== null ? `Project #${route.projectId}` : null,
                  route.mimeType ? `MIME: ${route.mimeType}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ') || null
              }
            />
            {writeMode && showCreate && (
              <div className="relative border-b border-line px-3 py-2.5">
                <CreateFormCloseButton
                  label="Close new file form"
                  onClose={() => setShowCreate(false)}
                />
                <FileCreateForm
                  onCreated={(result) => {
                    if (onRecordCreated) {
                      onRecordCreated('file', result.id)
                    } else {
                      navigate(filesHref({ fileId: result.id }))
                    }
                  }}
                  onWriteRefused={() => undefined}
                />
              </div>
            )}
            {list.state.status === 'loading' && (
              <p className="p-4 text-[12px] text-muted">Loading files…</p>
            )}
            {list.state.status === 'error' && (
              <ErrorPanel
                title="Could not load files"
                message={list.state.message}
                onRetry={list.retry}
              />
            )}
            {list.state.status === 'ready' &&
              items.length === 0 &&
              (total > 0 ? (
                <OutOfRangePanel
                  page={route.page}
                  totalPages={totalPages}
                  itemName="files"
                  firstHref={filesHref({
                    projectId: route.projectId,
                    mimeType: route.mimeType,
                    q: route.q,
                  })}
                  lastHref={filesHref({
                    page: totalPages,
                    projectId: route.projectId,
                    mimeType: route.mimeType,
                    q: route.q,
                  })}
                />
              ) : (
                <EmptyPanel title="No files found">
                  <p>Try a different project or MIME type.</p>
                </EmptyPanel>
              ))}
            {items.length > 0 && (
              <ul aria-label="Files" className="divide-y divide-line">
                {items.map((file) => (
                  <li key={file.id}>
                    <a
                      href={filesHref({
                        fileId: file.id,
                        page: route.page,
                        projectId: route.projectId,
                        mimeType: route.mimeType,
                        q: route.q,
                      })}
                      data-resource-id={file.id}
                      aria-current={route.fileId === file.id ? 'true' : undefined}
                      className={`block px-4 py-2.5 hover:bg-canvas/70 ${
                        route.fileId === file.id ? 'bg-teal-soft/50' : ''
                      }`}
                    >
                      <span className="block truncate text-[12.5px] font-medium text-ink">
                        {file.filename}
                      </span>
                      <span className="mt-0.5 flex flex-wrap gap-1.5 text-[10px] text-muted">
                        <span>{file.mime_type ?? 'unknown type'}</span>
                        <span>{formatBytes(file.size_bytes)}</span>
                        <span>project {file.project_id ?? '—'}</span>
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
            {items.length > 0 && (
              <PaginationBar
                page={route.page}
                totalPages={totalPages}
                total={total}
                limit={RESOURCE_PAGE_SIZE}
                received={items.length}
                label="File"
                hrefForPage={(page) =>
                  filesHref({
                    page,
                    projectId: route.projectId,
                    mimeType: route.mimeType,
                    q: route.q,
                  })
                }
              />
            )}
          </>
        }
        detail={
          route.fileId !== null ? (
            <FileDetail fileId={route.fileId} writesAdvertised={writesAdvertised} />
          ) : (
            <div className="p-4">
              <p className="text-[13px] font-medium text-ink">Select a file</p>
              <p className="mt-1 text-[12px] text-muted">
                Choose a file to read its metadata. Binary content is not displayed.
              </p>
            </div>
          )
        }
      />
    </div>
  )
}
