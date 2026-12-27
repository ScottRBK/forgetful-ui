import { useEffect, useState } from 'react'
import { getCodeArtifact, listCodeArtifacts } from '../api/client'
import { BrowserControlsBar, CreateFormCloseButton } from '../components/BrowserControlsBar'
import { CodeCreateForm, CodeDelete, CodeEditor } from '../components/CodeWrite'
import { DetailField } from '../components/DetailField'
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
import type { CodeRoute } from '../router'
import { codeHref, navigate } from '../router'
import type { RecordCreatedHandler } from './graph/state'

function CodeDetail({
  artifactId,
  writesAdvertised,
}: {
  artifactId: number
  writesAdvertised: boolean
}) {
  const writeMode = useWriteMode(writesAdvertised)
  const detail = useApiData(`code-${artifactId}`, (signal) => getCodeArtifact(artifactId, signal))
  const [savedNotice, setSavedNotice] = useState<{ id: number } | null>(null)
  if (detail.state.status === 'loading')
    return <p className="p-4 text-[12px] text-muted">Loading code…</p>
  if (detail.state.status === 'error') {
    if (detail.state.httpStatus === 404)
      return (
        <EmptyPanel title="Code artifact not found">
          <p>This code artifact is unavailable.</p>
        </EmptyPanel>
      )
    return (
      <ErrorPanel
        title="Could not load code artifact"
        message={detail.state.message}
        onRetry={detail.retry}
      />
    )
  }
  if (detail.state.status !== 'ready') return null
  const artifact = detail.state.data
  return (
    <div className="p-4">
      <h3 className="text-[16px] font-semibold text-ink">{artifact.title}</h3>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <span className="chip bg-teal-soft text-teal-ink">{artifact.language ?? 'unknown'}</span>
        {(artifact.tags ?? []).map((tag) => (
          <span key={tag} className="chip bg-canvas text-muted">
            {tag}
          </span>
        ))}
      </div>
      <p className="mt-3 text-[12px] text-ink-soft">{artifact.description}</p>
      <pre
        className={`
          mt-4 max-h-[520px] overflow-auto rounded border border-line bg-sidebar
          p-3 font-mono text-[11px] leading-relaxed text-slate-100
        `}
      >
        <code>{artifact.code || 'No code recorded.'}</code>
      </pre>
      <dl className="mt-4">
        <DetailField label="Project">{artifact.project_id ?? '—'}</DetailField>
        <DetailField label="Created">{formatDate(artifact.created_at)}</DetailField>
        <DetailField label="Updated">{formatDate(artifact.updated_at)}</DetailField>
      </dl>
      {writeMode && (
        <div className="mt-4 space-y-3">
          {savedNotice !== null && savedNotice.id === artifact.id && (
            <p className="text-[11px] text-teal-ink" role="status">
              Saved.
            </p>
          )}
          <CodeEditor
            artifact={artifact}
            onSaved={(updated) => {
              setSavedNotice({ id: updated.id })
              detail.retry()
            }}
            onEdited={() => setSavedNotice(null)}
            onWriteRefused={() => undefined}
          />
          <CodeDelete
            artifact={artifact}
            onDeleted={() => navigate(codeHref({}))}
            onWriteRefused={() => undefined}
          />
        </div>
      )}
    </div>
  )
}

export default function CodeScreen({
  route,
  writesAdvertised = false,
  onRecordCreated,
  listOnly = false,
}: {
  route: CodeRoute
  writesAdvertised?: boolean
  onRecordCreated?: RecordCreatedHandler
  listOnly?: boolean
}) {
  const writeMode = useWriteMode(writesAdvertised)
  const [showCreate, setShowCreate] = useState(false)
  const [languageInput, setLanguageInput] = useState(route.language ?? '')
  const [searchInput, setSearchInput] = useState(route.q ?? '')
  useEffect(() => setSearchInput(route.q ?? ''), [route.q])
  useEffect(() => setLanguageInput(route.language ?? ''), [route.language])
  const offset = resourceOffset(route.page, RESOURCE_PAGE_SIZE)
  const list = useApiData(
    `code-list-${route.page}-${route.projectId ?? ''}-${route.language ?? ''}-${route.q ?? ''}`,
    async (signal) => {
      if (route.q) {
        const all = await collectResourcePages(async (limit, pageOffset, pageSignal) => {
          const page = await listCodeArtifacts(
            { projectId: route.projectId, language: route.language, limit, offset: pageOffset },
            pageSignal,
          )
          return {
            items: page.code_artifacts,
            total: page.total,
            limit: page.limit,
            offset: page.offset,
          }
        }, signal)
        const needle = route.q.toLowerCase()
        const filtered = all.items.filter((a) => a.title.toLowerCase().includes(needle))
        return {
          code_artifacts: filtered.slice(offset, offset + RESOURCE_PAGE_SIZE),
          total: filtered.length,
          limit: RESOURCE_PAGE_SIZE,
          offset,
        }
      }
      return listCodeArtifacts(
        {
          projectId: route.projectId,
          language: route.language,
          limit: RESOURCE_PAGE_SIZE,
          offset,
        },
        signal,
      )
    },
  )
  const artifacts = list.state.status === 'ready' ? list.state.data.code_artifacts : []
  const total = list.state.status === 'ready' ? list.state.data.total : 0
  const totalPages = resourceTotalPages(total, RESOURCE_PAGE_SIZE)

  function update(params: {
    projectId?: number | null
    language?: string | null
    q?: string | null
  }) {
    navigate(
      codeHref({
        artifactId: route.artifactId,
        projectId: route.projectId,
        language: route.language,
        q: route.q,
        ...params,
      }),
    )
  }

  return (
    <ResourceLayout
      listOnly={listOnly}
      listTitle="Code artifacts"
      detailTitle="Code detail"
      selectedId={route.artifactId}
      backHref={codeHref({
        page: route.page,
        projectId: route.projectId,
        language: route.language,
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
                  New code artifact
                </button>
              ) : null
            }
            search={{
              value: searchInput,
              onChange: setSearchInput,
              placeholder: 'Search titles',
              label: 'Search code artifacts by title',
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
                id: 'language',
                width: 190,
                node: (
                  <>
                    <form
                      className="flex min-w-0 items-center gap-1.5"
                      onSubmit={(event) => {
                        event.preventDefault()
                        update({ language: languageInput.trim() || null })
                      }}
                    >
                      <label htmlFor="code-language-filter" className="sr-only">
                        Language filter
                      </label>
                      <input
                        id="code-language-filter"
                        aria-label="Language filter"
                        value={languageInput}
                        onChange={(event) => setLanguageInput(event.target.value)}
                        placeholder="Language"
                        className="field max-w-[140px]"
                      />
                      <button
                        type="submit"
                        aria-label="Apply language filter"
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
                route.language ? `Language: ${route.language}` : null,
              ]
                .filter(Boolean)
                .join(' · ') || null
            }
          />
          {writeMode && showCreate && (
            <div className="relative border-b border-line px-3 py-2.5">
              <CreateFormCloseButton
                label="Close new code artifact form"
                onClose={() => setShowCreate(false)}
              />
              <CodeCreateForm
                onCreated={(result) => {
                  if (onRecordCreated) {
                    onRecordCreated('code_artifact', result.id, result.title)
                  } else {
                    navigate(codeHref({ artifactId: result.id }))
                  }
                }}
                onWriteRefused={() => undefined}
              />
            </div>
          )}
          {list.state.status === 'loading' && (
            <p className="p-4 text-[12px] text-muted">Loading code artifacts…</p>
          )}
          {list.state.status === 'error' && (
            <ErrorPanel
              title="Could not load code artifacts"
              message={list.state.message}
              onRetry={list.retry}
            />
          )}
          {list.state.status === 'ready' &&
            artifacts.length === 0 &&
            (total > 0 ? (
              <OutOfRangePanel
                page={route.page}
                totalPages={totalPages}
                itemName="code artifacts"
                firstHref={codeHref({
                  projectId: route.projectId,
                  language: route.language,
                  q: route.q,
                })}
                lastHref={codeHref({
                  page: totalPages,
                  projectId: route.projectId,
                  language: route.language,
                  q: route.q,
                })}
              />
            ) : (
              <EmptyPanel title="No code artifacts found">
                <p>Try a different project or language.</p>
              </EmptyPanel>
            ))}
          {artifacts.length > 0 && (
            <ul aria-label="Code artifacts" className="divide-y divide-line">
              {artifacts.map((artifact) => (
                <li key={artifact.id}>
                  <a
                    href={codeHref({
                      artifactId: artifact.id,
                      page: route.page,
                      projectId: route.projectId,
                      language: route.language,
                      q: route.q,
                    })}
                    data-resource-id={artifact.id}
                    aria-current={route.artifactId === artifact.id ? 'true' : undefined}
                    className={`block px-4 py-2.5 hover:bg-canvas/70 ${
                      route.artifactId === artifact.id ? 'bg-teal-soft/50' : ''
                    }`}
                  >
                    <span className="block truncate text-[12.5px] font-medium text-ink">
                      {artifact.title}
                    </span>
                    <span className="mt-0.5 flex flex-wrap gap-1.5 text-[10px] text-muted">
                      <span>{artifact.language ?? 'unknown'}</span>
                      <span>project {artifact.project_id ?? '—'}</span>
                      <span>{formatDate(artifact.updated_at)}</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
          {artifacts.length > 0 && (
            <PaginationBar
              page={route.page}
              totalPages={totalPages}
              total={total}
              limit={RESOURCE_PAGE_SIZE}
              received={artifacts.length}
              label="Code artifact"
              hrefForPage={(page) =>
                codeHref({
                  page,
                  projectId: route.projectId,
                  language: route.language,
                  q: route.q,
                })
              }
            />
          )}
        </>
      }
      detail={
        route.artifactId !== null ? (
          <CodeDetail artifactId={route.artifactId} writesAdvertised={writesAdvertised} />
        ) : (
          <div className="p-4">
            <p className="text-[13px] font-medium text-ink">Select a code artifact</p>
            <p className="mt-1 text-[12px] text-muted">
              Choose an artifact to read its source as inert text.
            </p>
          </div>
        )
      }
    />
  )
}
