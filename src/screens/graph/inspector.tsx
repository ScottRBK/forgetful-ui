import { useState } from 'react'
import type { PluginWarning } from '../../api/client'
import { getSkillLinks } from '../../api/client'
import type {
  CodeArtifactRecord,
  DocumentRecord,
  EntityRecord,
  FileRecord,
  GraphNodeRecord,
  GraphNodeType,
  MemoryRecord,
  NodeDetail,
  PlanRecord,
  ProjectRecord,
  SkillRecord,
  TaskDetailRecord,
} from '../../api/types'
import { CodeDelete, CodeEditor } from '../../components/CodeWrite'
import { DetailField } from '../../components/DetailField'
import { DocumentDelete, DocumentEditor } from '../../components/DocumentWrite'
import { EntityDelete, EntityEditor } from '../../components/EntityWrite'
import { ErrorPanel } from '../../components/Feedback'
import { FileDelete, FileEditor } from '../../components/FileWrite'
import IdTitleList from '../../components/IdTitleList'
import { MemoryArchive } from '../../components/MemoryArchive'
import { MemoryEditor } from '../../components/MemoryEditor'
import { MemoryLinks } from '../../components/MemoryLinks'
import { PlanDelete, PlanEditor } from '../../components/PlanWrite'
import { ProjectDelete, ProjectEditor } from '../../components/ProjectWrite'
import { SkillDelete, SkillEditor, SkillExportButton } from '../../components/SkillWrite'
import { TaskClaim, TaskDelete, TaskEditor, TaskTransition } from '../../components/TaskWrite'
import { PluginWarnings } from '../../components/WriteFeedback'
import { useApiData } from '../../hooks/useApiData'
import { type CapabilityState, featureState } from '../../hooks/useCapabilities'
import { useWriteMode } from '../../hooks/useWriteMode'
import { asStringList, nodeNumber } from '../../lib/format'
import { graphNodeHref } from '../../lib/graphNodeLinks'
import { nodeColorFor, nodeTypeLabel } from '../../lib/graphStyle'
import {
  DETAIL_SKELETON,
  detailFields,
  detailHeading,
  fieldLabel,
  longFields,
  memoryRecordFromDetail,
  type NodeDetailState,
  numericList,
} from './state'

export function InspectorEditor({
  node,
  detail,
  memoryRecord,
  onSaved,
  onWriteRefused,
}: {
  node: GraphNodeRecord
  detail: NodeDetail
  memoryRecord: MemoryRecord | null
  onSaved: () => void
  onWriteRefused: () => void
}) {
  // Editors assume the full record the screens fetch; a partial detail
  // payload (older server, stub) renders the read-only detail instead of
  // crashing the inspector.
  const requiredField: Record<GraphNodeType, string> = {
    memory: 'title',
    project: 'name',
    document: 'title',
    code_artifact: 'title',
    file: 'filename',
    skill: 'name',
    entity: 'name',
    plan: 'title',
    task: 'title',
  }
  // Editors for code/document/file/memory/task rely on their host
  // screen to announce a save ('Saved.' via onEdited clearing it);
  // the inspector is that host now. Editors that announce their own
  // saves don't get a second notice.
  const [savedNodeId, setSavedNodeId] = useState<string | null>(null)
  const [restoreNotice, setRestoreNotice] = useState<{
    nodeId: string
    warnings: PluginWarning[]
  } | null>(null)
  if (typeof detail[requiredField[node.type]] !== 'string') return null
  const handleSaved = (): void => {
    setSavedNodeId(node.id)
    onSaved()
  }
  const handleEdited = (): void => setSavedNodeId(null)
  const showSavedNotice =
    savedNodeId === node.id &&
    (node.type === 'code_artifact' ||
      node.type === 'document' ||
      node.type === 'file' ||
      node.type === 'memory' ||
      node.type === 'task')
  const editor = (() => {
    switch (node.type) {
      case 'memory':
        return memoryRecord !== null ? (
          <div className="space-y-3">
            <MemoryEditor
              onEdited={handleEdited}
              memory={memoryRecord}
              onSaved={handleSaved}
              onWriteRefused={onWriteRefused}
            />
            {restoreNotice !== null && restoreNotice.nodeId === node.id && (
              <div className="rounded border border-line p-3" role="status">
                <p className="text-[11px] text-teal-ink">Restored.</p>
                <PluginWarnings warnings={restoreNotice.warnings} />
              </div>
            )}
            <MemoryArchive
              memory={memoryRecord}
              onChanged={onSaved}
              onWriteRefused={onWriteRefused}
              onRestored={(warnings) => setRestoreNotice({ nodeId: node.id, warnings })}
            />
          </div>
        ) : null
      case 'project':
        return (
          <div className="space-y-3">
            <ProjectEditor
              project={detail as unknown as ProjectRecord}
              onSaved={onSaved}
              onWriteRefused={onWriteRefused}
            />
            <ProjectDelete
              project={detail as unknown as ProjectRecord}
              onDeleted={onSaved}
              onWriteRefused={onWriteRefused}
            />
          </div>
        )
      case 'document':
        return (
          <div className="space-y-3">
            <DocumentEditor
              onEdited={handleEdited}
              document={detail as unknown as DocumentRecord}
              onSaved={handleSaved}
              onWriteRefused={onWriteRefused}
            />
            <DocumentDelete
              document={detail as unknown as DocumentRecord}
              onDeleted={onSaved}
              onWriteRefused={onWriteRefused}
            />
          </div>
        )
      case 'code_artifact':
        return (
          <div className="space-y-3">
            <CodeEditor
              onEdited={handleEdited}
              artifact={detail as unknown as CodeArtifactRecord}
              onSaved={handleSaved}
              onWriteRefused={onWriteRefused}
            />
            <CodeDelete
              artifact={detail as unknown as CodeArtifactRecord}
              onDeleted={onSaved}
              onWriteRefused={onWriteRefused}
            />
          </div>
        )
      case 'file':
        return (
          <div className="space-y-3">
            <FileEditor
              onEdited={handleEdited}
              file={detail as unknown as FileRecord}
              onSaved={handleSaved}
              onWriteRefused={onWriteRefused}
            />
            <FileDelete
              file={detail as unknown as FileRecord}
              onDeleted={onSaved}
              onWriteRefused={onWriteRefused}
            />
          </div>
        )
      case 'skill':
        return (
          <div className="space-y-3">
            <SkillEditor
              skill={detail as unknown as SkillRecord}
              onSaved={onSaved}
              onWriteRefused={onWriteRefused}
            />
            <SkillDelete
              skill={detail as unknown as SkillRecord}
              onDeleted={onSaved}
              onWriteRefused={onWriteRefused}
            />
          </div>
        )
      case 'entity':
        return (
          <div className="space-y-3">
            <EntityEditor
              entity={detail as unknown as EntityRecord}
              onSaved={onSaved}
              onWriteRefused={onWriteRefused}
            />
            <EntityDelete
              entity={detail as unknown as EntityRecord}
              onDeleted={onSaved}
              onWriteRefused={onWriteRefused}
            />
          </div>
        )
      case 'plan':
        return (
          <div className="space-y-3">
            <PlanEditor
              plan={detail as unknown as PlanRecord}
              onSaved={onSaved}
              onWriteRefused={onWriteRefused}
            />
            <PlanDelete
              plan={detail as unknown as PlanRecord}
              onDeleted={onSaved}
              onWriteRefused={onWriteRefused}
            />
          </div>
        )
      case 'task': {
        const task = detail as unknown as TaskDetailRecord
        return (
          <div className="space-y-3">
            <TaskEditor
              task={task}
              onEdited={handleEdited}
              onSaved={handleSaved}
              onWriteRefused={onWriteRefused}
            />
            <TaskTransition task={task} onChanged={onSaved} onWriteRefused={onWriteRefused} />
            <TaskClaim task={task} onChanged={onSaved} onWriteRefused={onWriteRefused} />
            <TaskDelete task={task} onDeleted={onSaved} onWriteRefused={onWriteRefused} />
          </div>
        )
      }
    }
  })()
  return (
    <div className="space-y-3">
      {showSavedNotice && (
        <p className="text-[11px] text-teal-ink" role="status">
          Saved.
        </p>
      )}
      {editor}
    </div>
  )
}

function linkedHref(type: GraphNodeType, id: number): string | null {
  return graphNodeHref({ id: `${type}_${id}`, type, label: '', data: {} })?.href ?? null
}

/**
 * Read-only linked-record titles (resolved in one batched request per
 * type): the fields the record screens' detail panes always showed,
 * now owned by the inspector detail surface.
 */
function InspectorLinkedLists({
  node,
  detailState,
  capabilities,
}: {
  node: GraphNodeRecord
  detailState: NodeDetailState
  capabilities?: CapabilityState
}) {
  const filesEnabled =
    capabilities === undefined ? true : featureState(capabilities, 'files') === 'enabled'
  const skillLinks = useApiData(
    `skill-links-${node.type === 'skill' ? nodeNumber(node.id) : 'none'}`,
    (signal) => getSkillLinks(nodeNumber(node.id) ?? 0, signal),
    node.type === 'skill',
  )
  if (detailState.status !== 'ready') return null
  const detail = detailState.detail
  const fields: {
    label: string
    kind: 'memory' | 'document' | 'codeArtifact' | 'file'
    type: GraphNodeType
    ids: number[]
    resolveTitles?: boolean
  }[] = []
  if (node.type === 'memory') {
    fields.push(
      {
        label: 'Linked memories',
        kind: 'memory',
        type: 'memory',
        ids: numericList(detail.linked_memory_ids),
      },
      {
        label: 'Linked documents',
        kind: 'document',
        type: 'document',
        ids: numericList(detail.document_ids),
      },
      {
        label: 'Linked code artifacts',
        kind: 'codeArtifact',
        type: 'code_artifact',
        ids: numericList(detail.code_artifact_ids),
      },
      {
        label: 'Linked files',
        kind: 'file',
        type: 'file',
        ids: numericList(detail.file_ids),
        resolveTitles: filesEnabled,
      },
    )
  } else if (node.type === 'skill' && skillLinks.state.status === 'ready') {
    const links = skillLinks.state.data
    fields.push(
      { label: 'Linked memories', kind: 'memory', type: 'memory', ids: links.memory_ids ?? [] },
      {
        label: 'Linked documents',
        kind: 'document',
        type: 'document',
        ids: links.document_ids ?? [],
      },
      {
        label: 'Linked code artifacts',
        kind: 'codeArtifact',
        type: 'code_artifact',
        ids: links.code_artifact_ids ?? [],
      },
      {
        label: 'Linked files',
        kind: 'file',
        type: 'file',
        ids: links.file_ids ?? [],
        resolveTitles: filesEnabled,
      },
    )
  } else {
    return null
  }
  return (
    <div className="border-t border-line p-4">
      <dl className="space-y-3">
        {fields.map((field) => (
          <DetailField key={field.label} label={field.label}>
            <IdTitleList
              kind={field.kind}
              ids={field.ids}
              resolveTitles={field.resolveTitles ?? true}
              hrefForId={(id) => linkedHref(field.type, id)}
            />
          </DetailField>
        ))}
      </dl>
    </div>
  )
}

export function DetailValue({ field, value }: { field: string; value: unknown }) {
  if (value === null || value === undefined || value === '') return null
  if (typeof value === 'boolean') return <>{value ? 'Yes' : 'No'}</>
  if (typeof value === 'number') return <>{String(value)}</>
  if (Array.isArray(value)) {
    const items = asStringList(value)
    return <>{items.length > 0 ? items.join(', ') : '—'}</>
  }
  if (typeof value === 'object') return null
  const text = String(value)
  if (longFields.has(field) && text.length > 120) {
    return <span className="detail-long-value">{text}</span>
  }
  return <>{text}</>
}

export function NodeDetailPanel({
  state,
  nodeLabel,
  nodeType,
  onRetry,
}: {
  state: NodeDetailState
  nodeLabel: string
  nodeType: GraphNodeType
  onRetry: () => void
}) {
  if (state.status === 'loading') {
    return (
      <div className="p-4" aria-busy="true">
        <span className="sr-only">Loading node detail…</span>
        <div className="h-4 w-2/3 animate-pulse rounded bg-line" />
        <div className="mt-2 h-3 w-1/3 animate-pulse rounded bg-line/70" />
        <div className="mt-5 space-y-2">
          {DETAIL_SKELETON.map((row) => (
            <div key={row} className="h-3 animate-pulse rounded bg-line/60" />
          ))}
        </div>
      </div>
    )
  }

  if (state.status === 'missing') {
    return (
      <div className="p-4">
        <p className="text-[13px] font-semibold text-copper">Node not found</p>
        <p className="mt-1 text-[12px] text-muted-dark">
          The selected record is unavailable. It may have been deleted.
        </p>
        <button type="button" onClick={onRetry} className="mt-3 text-[12px] font-medium text-teal">
          Try again
        </button>
      </div>
    )
  }

  if (state.status === 'error') {
    return (
      <div className="p-3">
        <ErrorPanel title="Could not load node" message={state.message} onRetry={onRetry} />
      </div>
    )
  }

  if (state.status !== 'ready') return null

  const detail = state.detail
  const fields = detailFields[nodeType].filter((field) => field in detail)
  const heading = detailHeading(detail, nodeLabel)

  return (
    <div className="p-4">
      <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-muted-dark">
        {nodeTypeLabel(nodeType)} detail
      </p>
      <h3 className="mt-1.5 break-words text-[15px] font-semibold leading-snug text-ink">
        {heading}
      </h3>
      <dl className="mt-3">
        {fields.map((field) => {
          const rendered = <DetailValue field={field} value={detail[field]} />
          if (rendered === null) return null
          return (
            <div key={field} className="border-b border-line-dark py-2 last:border-0">
              <dt className="text-[10px] font-medium uppercase tracking-[0.12em] text-muted-dark">
                {fieldLabel(field)}
              </dt>
              <dd className="mt-0.5 break-words text-[12px] text-ink-soft">{rendered}</dd>
            </div>
          )
        })}
      </dl>
      {fields.length === 0 && (
        <p className="mt-3 text-[12px] text-muted-dark">No further fields were returned.</p>
      )}
    </div>
  )
}

export function NodeInspectorPanel({
  selectedNode,
  detailState,
  onRetryDetail,
  resourceLink,
  selectedFocusHref,
  writesAdvertised,
  capabilities,
}: {
  selectedNode: GraphNodeRecord | null
  detailState: NodeDetailState
  onRetryDetail: () => void
  resourceLink: ReturnType<typeof graphNodeHref>
  selectedFocusHref: string | null
  writesAdvertised: boolean
  capabilities?: CapabilityState
}) {
  const writeMode = useWriteMode(writesAdvertised)
  const [lockedForId, setLockedForId] = useState<number | null>(null)
  const selectedNumericId = selectedNode ? nodeNumber(selectedNode.id) : null
  // Only memories can be linked, so the affordance exists only on a memory
  // node. Other node types never reach the link panel.
  const memoryForLinks =
    selectedNode?.type === 'memory' && detailState.status === 'ready'
      ? memoryRecordFromDetail(detailState.detail, selectedNode)
      : null
  const showLinks =
    memoryForLinks !== null &&
    (writeMode || (selectedNumericId !== null && lockedForId === selectedNumericId))
  return (
    <section className="on-dark min-h-0">
      {selectedNode && (
        <div className="flex justify-end px-4 pt-3">
          <span
            className="rounded px-1.5 py-0.5 text-[10px] font-medium"
            style={{
              color: 'var(--ink)',
              backgroundColor: 'var(--surface-sunken)',
            }}
          >
            {nodeTypeLabel(selectedNode.type)}
          </span>
        </div>
      )}
      {selectedNode ? (
        <>
          <NodeDetailPanel
            state={detailState}
            nodeLabel={selectedNode.label}
            nodeType={selectedNode.type}
            onRetry={onRetryDetail}
          />
          <InspectorLinkedLists
            node={selectedNode}
            detailState={detailState}
            capabilities={capabilities}
          />
          {(writeMode || lockedForId === selectedNumericId) && detailState.status === 'ready' && (
            <div className="border-t border-line p-3">
              {!writeMode && lockedForId === selectedNumericId && selectedNumericId !== null && (
                <p className="mb-3 rounded border border-copper/25 bg-copper-soft/60 p-2 text-[11px] leading-relaxed text-copper">
                  Writes are disabled on this instance. The forms below kept your work; sending it
                  was refused.
                </p>
              )}
              <InspectorEditor
                node={selectedNode}
                detail={detailState.detail}
                memoryRecord={memoryForLinks}
                onSaved={onRetryDetail}
                onWriteRefused={() => {
                  if (selectedNumericId !== null) setLockedForId(selectedNumericId)
                }}
              />
            </div>
          )}
          {selectedNode.type === 'skill' && detailState.status === 'ready' && (
            <div className="border-t border-line p-3">
              <SkillExportButton skill={detailState.detail as unknown as SkillRecord} />
            </div>
          )}
          {resourceLink && (
            <div className="border-t border-line p-3">
              <a href={resourceLink.href} className="btn-secondary">
                {resourceLink.label}
              </a>
            </div>
          )}
          {selectedFocusHref !== null && (
            <div className="border-t border-line p-3">
              <a href={selectedFocusHref} className="btn-secondary">
                Focus neighbourhood
              </a>
            </div>
          )}
          {selectedNode.type === 'file' && detailState.status === 'ready' && (
            <div className="border-t border-line p-3">
              <p className="text-[11px] text-muted-dark">Binary content is not displayed.</p>
            </div>
          )}
          {showLinks && memoryForLinks !== null && (
            <div className="border-t border-line p-3">
              <MemoryLinks
                key={memoryForLinks.id}
                memory={memoryForLinks}
                onChanged={onRetryDetail}
                onWriteRefused={() => {
                  if (selectedNumericId !== null) setLockedForId(selectedNumericId)
                }}
              />
            </div>
          )}
        </>
      ) : (
        <div className="p-4 text-[12px] text-muted-dark">Select a node to inspect its record.</div>
      )}
    </section>
  )
}
