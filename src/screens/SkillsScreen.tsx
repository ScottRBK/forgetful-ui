import { useEffect, useState } from 'react'
import { getSkill, getSkillLinks, listSkills } from '../api/client'
import { BrowserControlsBar, CreateFormCloseButton } from '../components/BrowserControlsBar'
import { DetailField } from '../components/DetailField'
import { EmptyPanel, ErrorPanel } from '../components/Feedback'
import IdTitleList from '../components/IdTitleList'
import { OutOfRangePanel } from '../components/OutOfRangePanel'
import { PaginationBar } from '../components/PaginationBar'
import { ProjectSelect } from '../components/ProjectSelect'
import { ResourceLayout } from '../components/ResourceLayout'
import {
  SkillCreateForm,
  SkillDelete,
  SkillEditor,
  SkillExportButton,
  SkillImportForm,
} from '../components/SkillWrite'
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
import type { SkillsRoute } from '../router'
import { codeHref, documentsHref, filesHref, memoriesHref, navigate, skillsHref } from '../router'
import type { RecordCreatedHandler } from './graph/state'

function SkillDetail({
  skillId,
  filesEnabled,
  writesAdvertised = false,
}: {
  skillId: number
  filesEnabled: boolean
  writesAdvertised?: boolean
}) {
  const detail = useApiData(`skill-${skillId}`, (signal) => getSkill(skillId, signal))
  const links = useApiData(`skill-links-${skillId}`, (signal) => getSkillLinks(skillId, signal))
  const writeMode = useWriteMode(writesAdvertised)
  if (detail.state.status === 'loading')
    return <p className="p-4 text-[12px] text-muted">Loading skill…</p>
  if (detail.state.status === 'error') {
    if (detail.state.httpStatus === 404)
      return (
        <EmptyPanel title="Skill not found">
          <p>This skill is unavailable.</p>
        </EmptyPanel>
      )
    return (
      <ErrorPanel
        title="Could not load skill"
        message={detail.state.message}
        onRetry={detail.retry}
      />
    )
  }
  if (detail.state.status !== 'ready') return null
  const skill = detail.state.data
  const metadata = skill.metadata ? JSON.stringify(skill.metadata, null, 2) : null
  return (
    <div className="p-4">
      <h3 className="text-[16px] font-semibold text-ink">{skill.name}</h3>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <span className="chip bg-teal-soft text-teal-ink">
          Importance {skill.importance ?? '—'}
        </span>
        {skill.license && <span className="chip bg-canvas text-muted">{skill.license}</span>}
        {(skill.tags ?? []).map((tag) => (
          <span key={tag} className="chip bg-canvas text-muted">
            {tag}
          </span>
        ))}
      </div>
      <p className="mt-3 text-[12px] text-ink-soft">{skill.description}</p>
      <div className="mt-4 rounded border border-line bg-canvas/60 p-3">
        <p className="prose-copy">{skill.content || 'No skill content recorded.'}</p>
      </div>
      <dl className="mt-4">
        <DetailField label="Compatibility">{skill.compatibility ?? '—'}</DetailField>
        <DetailField label="Allowed tools">
          {skill.allowed_tools && skill.allowed_tools.length > 0
            ? skill.allowed_tools.join(', ')
            : '—'}
        </DetailField>
        <DetailField label="Project">{skill.project_id ?? '—'}</DetailField>
        <DetailField label="Updated">{formatDate(skill.updated_at)}</DetailField>
      </dl>
      {metadata && (
        <div className="mt-3">
          <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-muted">Metadata</p>
          <pre className="detail-long-value mt-1">{metadata}</pre>
        </div>
      )}
      <div className="mt-4">
        <SkillExportButton skill={skill} />
      </div>
      {writeMode && (
        <div className="mt-4 space-y-3">
          <SkillEditor skill={skill} onSaved={detail.retry} onWriteRefused={() => undefined} />
          <SkillDelete
            skill={skill}
            onDeleted={() => navigate(skillsHref({}))}
            onWriteRefused={() => undefined}
          />
        </div>
      )}
      <section className="mt-4 rounded border border-line">
        <p
          className={`
          border-b border-line px-3 py-2 text-[10px] font-medium uppercase
          tracking-[0.12em] text-muted
        `}
        >
          Associations
        </p>
        {links.state.status === 'loading' && (
          <p className="p-3 text-[11px] text-muted">Loading associations…</p>
        )}
        {links.state.status === 'error' && (
          <p className="p-3 text-[11px] text-copper">Association metadata unavailable.</p>
        )}
        {links.state.status === 'ready' && (
          <dl className="px-3 py-1">
            <DetailField label="Linked memories">
              <IdTitleList
                kind="memory"
                ids={links.state.data.memory_ids ?? []}
                hrefForId={(id) => memoriesHref({ memoryId: id })}
              />
            </DetailField>
            {/* All four groups go through IdTitleList. The server resolves
                titles for memories, documents, files and code artifacts
                (see idTitles.ts); against an older server a group
                degrades to plain ids. Fetching full records to label
                them is not an option. */}
            <DetailField label="Linked files">
              <IdTitleList
                kind="file"
                resolveTitles={filesEnabled}
                ids={links.state.data.file_ids ?? []}
                hrefForId={(id) => filesHref({ fileId: id })}
              />
            </DetailField>
            <DetailField label="Linked code artifacts">
              <IdTitleList
                kind="codeArtifact"
                ids={links.state.data.code_artifact_ids ?? []}
                hrefForId={(id) => codeHref({ artifactId: id })}
              />
            </DetailField>
            <DetailField label="Linked documents">
              <IdTitleList
                kind="document"
                ids={links.state.data.document_ids ?? []}
                hrefForId={(id) => documentsHref({ documentId: id })}
              />
            </DetailField>
          </dl>
        )}
      </section>
    </div>
  )
}

export default function SkillsScreen({
  route,
  capabilities,
  retryCapabilities,
  writesAdvertised = false,
  onRecordCreated,
  listOnly = false,
}: {
  route: SkillsRoute
  capabilities: CapabilityState
  retryCapabilities: () => void
  writesAdvertised?: boolean
  onRecordCreated?: RecordCreatedHandler
  listOnly?: boolean
}) {
  const writeMode = useWriteMode(writesAdvertised)
  const [showCreate, setShowCreate] = useState(false)
  const [showImport, setShowImport] = useState(false)
  const [searchInput, setSearchInput] = useState(route.q ?? '')
  useEffect(() => setSearchInput(route.q ?? ''), [route.q])
  const skillsState = featureState(capabilities, 'skills')
  const filesState = featureState(capabilities, 'files')
  const canRead = skillsState === 'enabled' || skillsState === 'unknown'
  const offset = resourceOffset(route.page, RESOURCE_PAGE_SIZE)
  const list = useApiData(
    `skills-${route.page}-${route.projectId ?? ''}-${route.importanceMin ?? ''}-${route.q ?? ''}`,
    async (signal) => {
      if (route.q) {
        const all = await collectResourcePages(async (limit, pageOffset, pageSignal) => {
          const page = await listSkills(
            {
              projectId: route.projectId,
              importanceThreshold: route.importanceMin,
              limit,
              offset: pageOffset,
            },
            pageSignal,
          )
          return { items: page.skills, total: page.total, limit: page.limit, offset: page.offset }
        }, signal)
        const needle = route.q.toLowerCase()
        const filtered = all.items.filter((sk) => sk.name.toLowerCase().includes(needle))
        return {
          skills: filtered.slice(offset, offset + RESOURCE_PAGE_SIZE),
          total: filtered.length,
          limit: RESOURCE_PAGE_SIZE,
          offset,
        }
      }
      return listSkills(
        {
          projectId: route.projectId,
          importanceThreshold: route.importanceMin,
          limit: RESOURCE_PAGE_SIZE,
          offset,
        },
        signal,
      )
    },
    canRead,
  )
  const items = list.state.status === 'ready' ? list.state.data.skills : []
  const total = list.state.status === 'ready' ? list.state.data.total : 0
  const totalPages = resourceTotalPages(total, RESOURCE_PAGE_SIZE)

  function update(params: {
    projectId?: number | null
    importanceMin?: number | null
    q?: string | null
  }) {
    navigate(
      skillsHref({
        skillId: route.skillId,
        projectId: route.projectId,
        importanceMin: route.importanceMin,
        q: route.q,
        ...params,
      }),
    )
  }

  if (skillsState === 'loading')
    return <div className="p-4 text-[12px] text-muted">Checking skill availability…</div>
  if (skillsState === 'disabled') {
    return (
      <div className="p-4 sm:p-5">
        <div className="rounded-md border border-line bg-panel p-5">
          <p className="text-[14px] font-semibold text-ink">Skills are unavailable</p>
          <p className="mt-2 max-w-lg text-[12px] text-muted">
            This instance reports skill support as disabled. Skill data and filter options were not
            requested.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-3 p-4 sm:p-5">
      {skillsState === 'unknown' && (
        <div
          className={`
          flex flex-wrap items-center gap-2 rounded border border-warn-ink/20
          bg-warn-soft px-3 py-2 text-[11px] text-warn-ink
        `}
        >
          <span>Skill availability is unknown. Attempting a read-only request.</span>
          <button type="button" onClick={retryCapabilities} className="btn-compact">
            Retry status
          </button>
        </div>
      )}
      <ResourceLayout
        listOnly={listOnly}
        listTitle="Skills"
        detailTitle="Skill detail"
        selectedId={route.skillId}
        backHref={skillsHref({
          page: route.page,
          projectId: route.projectId,
          importanceMin: route.importanceMin,
          q: route.q,
        })}
        list={
          <>
            <BrowserControlsBar
              className="border-b border-line px-3 py-2.5"
              search={{
                value: searchInput,
                onChange: setSearchInput,
                placeholder: 'Search titles',
                label: 'Search skills by name',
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
                  id: 'importance',
                  width: 140,
                  node: (
                    <>
                      <label htmlFor="skill-importance-filter" className="sr-only">
                        Minimum importance
                      </label>
                      <select
                        id="skill-importance-filter"
                        aria-label="Minimum importance"
                        value={route.importanceMin ?? ''}
                        onChange={(event) =>
                          update({
                            importanceMin:
                              event.target.value === '' ? null : Number(event.target.value),
                          })
                        }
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
              ]}
              count={{
                value: list.state.status === 'ready' ? list.state.data.total : null,
                text: list.state.status === 'ready' ? `${list.state.data.total} total` : 'Loading',
              }}
              activeSummary={
                [
                  route.projectId !== null ? `Project #${route.projectId}` : null,
                  route.importanceMin !== null ? `Importance ${route.importanceMin}+` : null,
                ]
                  .filter(Boolean)
                  .join(' · ') || null
              }
              trailing={
                <>
                  {writeMode && (
                    <button
                      type="button"
                      className="btn-compact"
                      aria-expanded={showCreate}
                      onClick={() => setShowCreate((value) => !value)}
                    >
                      New skill
                    </button>
                  )}
                  {writeMode && (
                    <button
                      type="button"
                      className="btn-compact"
                      aria-expanded={showImport}
                      onClick={() => setShowImport((value) => !value)}
                    >
                      Import skill
                    </button>
                  )}
                </>
              }
            />
            {writeMode && showCreate && (
              <div className="relative border-b border-line p-3">
                <CreateFormCloseButton
                  label="Close new skill form"
                  onClose={() => setShowCreate(false)}
                />
                <SkillCreateForm
                  onCreated={(result) => {
                    setShowCreate(false)
                    list.retry()
                    onRecordCreated?.('skill', result.id)
                  }}
                  onWriteRefused={() => undefined}
                />
              </div>
            )}
            {writeMode && showImport && (
              <div className="relative border-b border-line p-3">
                <CreateFormCloseButton
                  label="Close import skill form"
                  onClose={() => setShowImport(false)}
                />
                <SkillImportForm onImported={() => list.retry()} onWriteRefused={() => undefined} />
              </div>
            )}
            {list.state.status === 'loading' && (
              <p className="p-4 text-[12px] text-muted">Loading skills…</p>
            )}
            {list.state.status === 'error' && (
              <ErrorPanel
                title="Could not load skills"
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
                  itemName="skills"
                  firstHref={skillsHref({
                    projectId: route.projectId,
                    importanceMin: route.importanceMin,
                    q: route.q,
                  })}
                  lastHref={skillsHref({
                    page: totalPages,
                    projectId: route.projectId,
                    importanceMin: route.importanceMin,
                    q: route.q,
                  })}
                />
              ) : (
                <EmptyPanel title="No skills found">
                  <p>Try a different project or importance threshold.</p>
                </EmptyPanel>
              ))}
            {items.length > 0 && (
              <ul aria-label="Skills" className="divide-y divide-line">
                {items.map((skill) => (
                  <li key={skill.id}>
                    <a
                      href={skillsHref({
                        skillId: skill.id,
                        page: route.page,
                        projectId: route.projectId,
                        importanceMin: route.importanceMin,
                        q: route.q,
                      })}
                      data-resource-id={skill.id}
                      aria-current={route.skillId === skill.id ? 'true' : undefined}
                      className={`block px-4 py-2.5 hover:bg-canvas/70 ${
                        route.skillId === skill.id ? 'bg-teal-soft/50' : ''
                      }`}
                    >
                      <span className="block truncate text-[12.5px] font-medium text-ink">
                        {skill.name}
                      </span>
                      <span className="mt-0.5 flex flex-wrap gap-1.5 text-[10px] text-muted">
                        <span>importance {skill.importance ?? '—'}</span>
                        <span>project {skill.project_id ?? '—'}</span>
                        <span>{formatDate(skill.updated_at)}</span>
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
                label="Skill"
                hrefForPage={(page) =>
                  skillsHref({
                    page,
                    projectId: route.projectId,
                    importanceMin: route.importanceMin,
                    q: route.q,
                  })
                }
              />
            )}
          </>
        }
        detail={
          route.skillId !== null ? (
            <SkillDetail
              skillId={route.skillId}
              filesEnabled={filesState !== 'disabled'}
              writesAdvertised={writesAdvertised}
            />
          ) : (
            <div className="p-4">
              <p className="text-[13px] font-medium text-ink">Select a skill</p>
              <p className="mt-1 text-[12px] text-muted">
                Choose a skill to read its instructions and association metadata.
              </p>
            </div>
          )
        }
      />
    </div>
  )
}
