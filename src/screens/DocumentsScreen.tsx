import { useEffect, useState } from 'react'
import { getDocument, listDocuments } from '../api/client'
import { BrowserControlsBar, CreateFormCloseButton } from '../components/BrowserControlsBar'
import { DetailField } from '../components/DetailField'
import { DocumentCreateForm, DocumentDelete, DocumentEditor } from '../components/DocumentWrite'
import { EmptyPanel, ErrorPanel } from '../components/Feedback'
import { OutOfRangePanel } from '../components/OutOfRangePanel'
import { PaginationBar } from '../components/PaginationBar'
import { ProjectSelect } from '../components/ProjectSelect'
import { ResourceLayout } from '../components/ResourceLayout'
import { useApiData } from '../hooks/useApiData'
import { useWriteMode } from '../hooks/useWriteMode'
import { formatDate } from '../lib/format'
import {
  collectResourcePages,
  RESOURCE_PAGE_SIZE,
  resourceOffset,
  resourceTotalPages,
} from '../lib/resourcePages'
import type { DocumentsRoute } from '../router'
import { documentsHref, navigate } from '../router'
import type { RecordCreatedHandler } from './graph/state'

function DocumentDetail({
  documentId,
  writesAdvertised,
  onWriteRefused,
}: {
  documentId: number
  writesAdvertised: boolean
  onWriteRefused: () => void
}) {
  const detail = useApiData(`document-${documentId}`, (signal) => getDocument(documentId, signal))
  const [savedNotice, setSavedNotice] = useState<{ id: number } | null>(null)
  const writeMode = useWriteMode(writesAdvertised)
  if (detail.state.status === 'loading')
    return <p className="p-4 text-[12px] text-muted">Loading document…</p>
  if (detail.state.status === 'error') {
    if (detail.state.httpStatus === 404) {
      return (
        <EmptyPanel title="Document not found">
          <p>This document is unavailable.</p>
        </EmptyPanel>
      )
    }
    return (
      <ErrorPanel
        title="Could not load document"
        message={detail.state.message}
        onRetry={detail.retry}
      />
    )
  }
  if (detail.state.status !== 'ready') return null
  const document = detail.state.data
  return (
    <div className="p-4">
      <h3 className="text-[16px] font-semibold text-ink">{document.title}</h3>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <span className="chip bg-teal-soft text-teal-ink">{document.document_type ?? 'text'}</span>
        {(document.tags ?? []).map((tag) => (
          <span key={tag} className="chip bg-canvas text-muted">
            {tag}
          </span>
        ))}
      </div>
      <p className="mt-3 text-[12px] text-ink-soft">{document.description}</p>
      <div className="mt-4 rounded border border-line bg-canvas/60 p-3">
        <p className="prose-copy">{document.content || 'No content recorded.'}</p>
      </div>
      <dl className="mt-4">
        <DetailField label="Project">{document.project_id ?? '—'}</DetailField>
        <DetailField label="Filename">{document.filename ?? '—'}</DetailField>
        <DetailField label="Size">
          {document.size_bytes ? `${document.size_bytes} bytes` : '—'}
        </DetailField>
        <DetailField label="Created">{formatDate(document.created_at)}</DetailField>
        <DetailField label="Updated">{formatDate(document.updated_at)}</DetailField>
      </dl>
      {writeMode && (
        <div className="mt-4 space-y-3">
          {savedNotice !== null && savedNotice.id === document.id && (
            <p className="text-[11px] text-teal-ink" role="status">
              Saved.
            </p>
          )}
          <DocumentEditor
            document={document}
            onSaved={(updated) => {
              setSavedNotice({ id: updated.id })
              detail.retry()
            }}
            onEdited={() => setSavedNotice(null)}
            onWriteRefused={onWriteRefused}
          />
          <DocumentDelete
            document={document}
            onDeleted={() => navigate(documentsHref({}))}
            onWriteRefused={onWriteRefused}
          />
        </div>
      )}
    </div>
  )
}

export default function DocumentsScreen({
  route,
  writesAdvertised = false,
  onRecordCreated,
  listOnly = false,
}: {
  route: DocumentsRoute
  writesAdvertised?: boolean
  onRecordCreated?: RecordCreatedHandler
  listOnly?: boolean
}) {
  const writeMode = useWriteMode(writesAdvertised)
  const [showCreate, setShowCreate] = useState(false)
  const [typeInput, setTypeInput] = useState(route.documentType ?? '')
  useEffect(() => setTypeInput(route.documentType ?? ''), [route.documentType])
  const [searchInput, setSearchInput] = useState(route.q ?? '')
  useEffect(() => setSearchInput(route.q ?? ''), [route.q])
  const offset = resourceOffset(route.page, RESOURCE_PAGE_SIZE)
  const list = useApiData(
    `documents-${route.page}-${route.projectId ?? ''}-${route.documentType ?? ''}-${route.q ?? ''}`,
    async (signal) => {
      if (route.q) {
        // The server has no document title search: collect every page
        // (server-side project/type filters still apply) and substring
        // filter by title client-side, with honest filtered totals.
        const all = await collectResourcePages(async (limit, pageOffset, pageSignal) => {
          const page = await listDocuments(
            {
              projectId: route.projectId,
              documentType: route.documentType,
              limit,
              offset: pageOffset,
            },
            pageSignal,
          )
          return {
            items: page.documents,
            total: page.total,
            limit: page.limit,
            offset: page.offset,
          }
        }, signal)
        const needle = route.q.toLowerCase()
        const filtered = all.items.filter((d) => d.title.toLowerCase().includes(needle))
        return {
          documents: filtered.slice(offset, offset + RESOURCE_PAGE_SIZE),
          total: filtered.length,
          limit: RESOURCE_PAGE_SIZE,
          offset,
        }
      }
      return listDocuments(
        {
          projectId: route.projectId,
          documentType: route.documentType,
          limit: RESOURCE_PAGE_SIZE,
          offset,
        },
        signal,
      )
    },
  )
  const documents = list.state.status === 'ready' ? list.state.data.documents : []
  const total = list.state.status === 'ready' ? list.state.data.total : 0
  const totalPages = resourceTotalPages(total, RESOURCE_PAGE_SIZE)

  function update(params: {
    projectId?: number | null
    documentType?: string | null
    q?: string | null
  }) {
    navigate(
      documentsHref({
        documentId: route.documentId,
        projectId: route.projectId,
        documentType: route.documentType,
        ...params,
      }),
    )
  }

  return (
    <ResourceLayout
      listOnly={listOnly}
      listTitle="Documents"
      detailTitle="Document detail"
      selectedId={route.documentId}
      backHref={documentsHref({
        page: route.page,
        projectId: route.projectId,
        documentType: route.documentType,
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
                  New document
                </button>
              ) : null
            }
            search={{
              value: searchInput,
              onChange: setSearchInput,
              placeholder: 'Search titles',
              label: 'Search documents by title',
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
                id: 'document-type',
                width: 210,
                node: (
                  <>
                    <form
                      className="flex min-w-0 items-center gap-1.5"
                      onSubmit={(event) => {
                        event.preventDefault()
                        update({ documentType: typeInput.trim() || null })
                      }}
                    >
                      <label htmlFor="document-type-filter" className="sr-only">
                        Document type filter
                      </label>
                      <input
                        id="document-type-filter"
                        aria-label="Document type filter"
                        value={typeInput}
                        onChange={(event) => setTypeInput(event.target.value)}
                        placeholder="Document type"
                        className="field max-w-[180px]"
                      />
                      <button
                        type="submit"
                        aria-label="Apply document type filter"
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
                route.documentType ? `Type: ${route.documentType}` : null,
              ]
                .filter(Boolean)
                .join(' · ') || null
            }
          />
          {writeMode && showCreate && (
            <div className="relative border-b border-line px-3 py-2.5">
              <CreateFormCloseButton
                label="Close new document form"
                onClose={() => setShowCreate(false)}
              />
              <DocumentCreateForm
                onCreated={(result) => {
                  if (onRecordCreated) {
                    onRecordCreated('document', result.id, result.title)
                  } else {
                    navigate(documentsHref({ documentId: result.id }))
                  }
                }}
                onWriteRefused={() => undefined}
              />
            </div>
          )}
          {list.state.status === 'loading' && (
            <p className="p-4 text-[12px] text-muted">Loading documents…</p>
          )}
          {list.state.status === 'error' && (
            <ErrorPanel
              title="Could not load documents"
              message={list.state.message}
              onRetry={list.retry}
            />
          )}
          {list.state.status === 'ready' &&
            documents.length === 0 &&
            (total > 0 ? (
              <OutOfRangePanel
                page={route.page}
                totalPages={totalPages}
                itemName="documents"
                firstHref={documentsHref({
                  projectId: route.projectId,
                  documentType: route.documentType,
                  q: route.q,
                })}
                lastHref={documentsHref({
                  page: totalPages,
                  projectId: route.projectId,
                  documentType: route.documentType,
                  q: route.q,
                })}
              />
            ) : (
              <EmptyPanel title="No documents found">
                <p>Try a different project or document type.</p>
              </EmptyPanel>
            ))}
          {documents.length > 0 && (
            <ul aria-label="Documents" className="divide-y divide-line">
              {documents.map((document) => (
                <li key={document.id}>
                  <a
                    href={documentsHref({
                      documentId: document.id,
                      page: route.page,
                      projectId: route.projectId,
                      documentType: route.documentType,
                      q: route.q,
                    })}
                    data-resource-id={document.id}
                    aria-current={route.documentId === document.id ? 'true' : undefined}
                    className={`block px-4 py-2.5 hover:bg-canvas/70 ${
                      route.documentId === document.id ? 'bg-teal-soft/50' : ''
                    }`}
                  >
                    <span className="block truncate text-[12.5px] font-medium text-ink">
                      {document.title}
                    </span>
                    <span className="mt-0.5 flex flex-wrap gap-1.5 text-[10px] text-muted">
                      <span>{document.document_type ?? 'text'}</span>
                      <span>project {document.project_id ?? '—'}</span>
                      <span>{formatDate(document.updated_at)}</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
          {documents.length > 0 && (
            <PaginationBar
              page={route.page}
              totalPages={totalPages}
              total={total}
              limit={RESOURCE_PAGE_SIZE}
              received={documents.length}
              label="Document"
              hrefForPage={(page) =>
                documentsHref({
                  page,
                  projectId: route.projectId,
                  documentType: route.documentType,
                  q: route.q,
                })
              }
            />
          )}
        </>
      }
      detail={
        route.documentId !== null ? (
          <DocumentDetail
            documentId={route.documentId}
            writesAdvertised={writesAdvertised}
            onWriteRefused={() => undefined}
          />
        ) : (
          <div className="p-4">
            <p className="text-[13px] font-medium text-ink">Select a document</p>
            <p className="mt-1 text-[12px] text-muted">
              Choose a document to read its full safe-text content.
            </p>
          </div>
        )
      }
    />
  )
}
