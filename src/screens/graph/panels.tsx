import { useMemo } from 'react'
import type { GraphNodeRecord, GraphNodeType } from '../../api/types'
import { XIcon } from '../../components/Icons'
import type { CapabilityState } from '../../hooks/useCapabilities'
import {
  EDGE_GROUP_ORDER,
  EDGE_GROUP_STYLES,
  type EdgeGroupId,
  type EdgeGroupStyle,
} from '../../lib/graphEdges'
import { nodeTypeLabel } from '../../lib/graphStyle'
import type {
  CodeRoute,
  DocumentsRoute,
  EntitiesRoute,
  FilesRoute,
  GraphRoute,
  MemoryRoute,
  PlansRoute,
  ProjectsRoute,
  SessionsRoute,
  SkillsRoute,
} from '../../router'
import { primaryFocus } from '../../router'
import CodeScreen from '../CodeScreen'
import DocumentsScreen from '../DocumentsScreen'
import EntitiesScreen from '../EntitiesScreen'
import FilesScreen from '../FilesScreen'
import { MemoriesScreen } from '../MemoriesScreen'
import PlansScreen from '../PlansScreen'
import ProjectsScreen from '../ProjectsScreen'
import SessionsScreen from '../SessionsScreen'
import SkillsScreen from '../SkillsScreen'
import { FILTER_COUNT_CLASS, FilterCheckbox } from './clusters'
import type { BrowserCollection } from './columns'
import { SearchPanel } from './searchPanel'
import type { RecordCreatedHandler } from './state'

/** Metric/count line treatment shared by the status-bearing panels. */
export const PANEL_METRIC_CLASS = 'text-[10px] leading-relaxed text-muted-dark'

/** Row treatment shared by the panel lists (nodes, activity). */
export const PANEL_ROW_CLASS =
  'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px]'

/**
 * Shared row anatomy for the two panel lists (nodes in this view,
 * activity stream): same dot, same truncating primary, same meta
 * size/colour. Containers keep their own rhythm (the activity log
 * separates rows with rules, the node list is a padded scroll list);
 * the rows themselves are identical in anatomy and density.
 */
export const PANEL_DOT_CLASS = 'h-2 w-2 shrink-0 rounded-full'
export const PANEL_PRIMARY_CLASS = 'min-w-0 flex-1 truncate font-medium'
export const PANEL_META_CLASS = 'shrink-0 text-[10px] whitespace-nowrap text-muted-dark'
export const PANEL_ROW_HOVER_CLASS = 'hover:bg-surface-raised/60'

/**
 * The one header for every column surface (In this view, Activity
 * History, hosted type panels, the detail surface): same title
 * treatment, same close affordance, same spacing, same divider.
 */
export function PanelHeader({
  title,
  onClose,
  heading = false,
  actions,
  showClose = true,
  closeVariant = 'word',
}: {
  title: string
  onClose: () => void
  heading?: boolean
  actions?: React.ReactNode
  showClose?: boolean
  // 'icon' is the bordered-square glyph treatment the detail
  // header uses for its back/close control; 'word' keeps the
  // text link for surfaces that have always carried one.
  closeVariant?: 'word' | 'icon'
}) {
  const titleClassName = 'text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-dark'
  return (
    <div className="flex items-center justify-between gap-2 border-b border-line-dark px-3 pb-2 pt-3">
      {heading ? (
        <h2 className={titleClassName}>{title}</h2>
      ) : (
        <p className={titleClassName}>{title}</p>
      )}
      <div className="flex items-center gap-2">
        {actions}
        {showClose &&
          (closeVariant === 'icon' ? (
            <button
              type="button"
              className="inline-flex h-6 w-6 items-center justify-center rounded border border-line-dark text-muted-dark hover:text-ink focus-visible:outline-2 focus-visible:outline-teal-300"
              aria-label={`Close ${title} panel`}
              title={`Close ${title} panel`}
              onClick={onClose}
            >
              <XIcon className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              className="text-[11px] text-muted-dark underline underline-offset-2 hover:text-ink"
              aria-label={`Close ${title} panel`}
              onClick={onClose}
            >
              Close
            </button>
          ))}
      </div>
    </div>
  )
}

/**
 * The one chrome for all four column surfaces: surface, header
 * (title, actions, the single close), divider, and a body region
 * whose overflow the caller chooses (scrolling list/detail, or the
 * activity panel's fitted no-scroll body).
 */
export function PanelShell({
  id,
  title,
  ariaLabel,
  heading = false,
  onClose,
  actions,
  showClose,
  closeVariant,
  className = '',
  bodyClassName = 'min-h-0 flex-1 overflow-y-auto',
  children,
}: {
  id?: string
  title: string
  ariaLabel?: string
  heading?: boolean
  onClose: () => void
  actions?: React.ReactNode
  showClose?: boolean
  closeVariant?: 'word' | 'icon'
  className?: string
  bodyClassName?: string
  children: React.ReactNode
}) {
  return (
    <section
      id={id}
      aria-label={ariaLabel}
      className={`flex min-h-0 flex-col bg-surface ${className}`}
    >
      <PanelHeader
        title={title}
        heading={heading}
        onClose={onClose}
        actions={actions}
        showClose={showClose}
        closeVariant={closeVariant}
      />
      <div className={bodyClassName}>{children}</div>
    </section>
  )
}

export function NodesInViewPanel({
  nodes,
  selectedId,
  onSelect,
  hiddenEdgeCount = 0,
}: {
  nodes: GraphNodeRecord[]
  selectedId: string | null
  onSelect: (id: string) => void
  hiddenEdgeCount?: number
}) {
  return (
    <div className="flex min-h-24 flex-1 flex-col">
      <ul className="min-h-0 flex-1 overflow-y-auto p-1.5" aria-label="Nodes in this graph">
        {nodes.map((node) => {
          const selected = node.id === selectedId
          const depth = typeof node.depth === 'number' ? ` · d${node.depth}` : ''
          return (
            <li key={node.id}>
              <button
                type="button"
                onClick={() => onSelect(node.id)}
                aria-pressed={selected}
                className={`${PANEL_ROW_CLASS} ${
                  selected ? 'bg-teal/25 text-teal-50' : `text-ink-soft ${PANEL_ROW_HOVER_CLASS}`
                }`}
              >
                <span
                  className={PANEL_DOT_CLASS}
                  style={{ backgroundColor: `var(--node-${node.type})` }}
                  aria-hidden="true"
                />
                <span className={PANEL_PRIMARY_CLASS}>{node.label}</span>
                <span className={`${PANEL_META_CLASS} uppercase tracking-[0.08em]`}>
                  {nodeTypeLabel(node.type)}
                  {depth}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {hiddenEdgeCount > 0 && (
        <p className="border-t border-line-dark px-3 py-2 text-[10px] text-muted-dark">
          {hiddenEdgeCount} edge{hiddenEdgeCount === 1 ? '' : 's'} hidden because an endpoint is
          outside this view.
        </p>
      )}
    </div>
  )
}

export function EdgeGroupSwatch({ group }: { group: EdgeGroupStyle }) {
  return (
    <svg viewBox="0 0 28 8" className="h-2 w-7 shrink-0" aria-hidden="true" focusable="false">
      <line
        x1="1.5"
        y1="4"
        x2="26.5"
        y2="4"
        style={{ stroke: `var(--edge-${group.id})` }}
        strokeWidth={Math.max(1.5, group.width)}
        strokeLinecap="round"
        strokeDasharray={group.dash ? group.dash.join(' ') : undefined}
      />
    </svg>
  )
}

export function EdgeGroupFilter({
  hidden,
  onToggle,
  onSetAllGroups,
  counts,
  displayTotal,
}: {
  hidden: readonly EdgeGroupId[]
  onToggle: (group: EdgeGroupId, visible: boolean) => void
  onSetAllGroups?: (checked: boolean) => void
  counts?: ReadonlyMap<EdgeGroupId, number>
  displayTotal?: number | null
}) {
  const totalEdges = displayTotal ?? null
  const allOn = hidden.length === 0
  const allOff = hidden.length === EDGE_GROUP_ORDER.length
  return (
    <fieldset className="mt-2 min-w-0">
      <legend className="sr-only">Connection groups</legend>
      <div className="flex items-center justify-between gap-2">
        <span
          aria-hidden="true"
          className="text-[10px] font-medium uppercase tracking-[0.12em] text-muted-dark"
        >
          Connection groups
        </span>
        {totalEdges !== null && (
          <span className="text-[10px] text-muted-dark">
            {totalEdges} {totalEdges === 1 ? 'edge' : 'edges'}
          </span>
        )}
      </div>
      <p className="mt-1 text-[10px] leading-relaxed text-muted-dark">
        Unchecked groups are hidden from this view and kept in the address bar.
      </p>
      {onSetAllGroups && (
        <div className="mt-1 flex items-center gap-3 text-[11px] text-ink-soft">
          <label className="inline-flex items-center gap-1.5">
            <input
              type="checkbox"
              className="accent-teal"
              checked={allOn}
              ref={(el) => {
                if (el) el.indeterminate = !allOn && !allOff
              }}
              onChange={() => onSetAllGroups(true)}
              aria-label="Enable all connection groups"
            />
            All
          </label>
          <button
            type="button"
            className="text-[11px] font-medium text-teal hover:underline"
            onClick={() => onSetAllGroups(false)}
            aria-label="Disable all connection groups"
            disabled={allOff}
          >
            Disable all
          </button>
        </div>
      )}
      <div className="mt-1 grid gap-y-1.5">
        {EDGE_GROUP_ORDER.map((id) => {
          const group = EDGE_GROUP_STYLES[id]
          const count = counts?.get(id) ?? 0
          return (
            <FilterCheckbox
              key={id}
              grid
              checked={!hidden.includes(id)}
              title={group.summary}
              onChange={(checked) => onToggle(id, checked)}
              ariaLabel={`Show ${group.label} connections`}
            >
              <EdgeGroupSwatch group={group} />
              <span className="truncate">{group.label}</span>
              {count > 0 && <span className={FILTER_COUNT_CLASS}>· {count}</span>}
            </FilterCheckbox>
          )
        })}
      </div>
    </fieldset>
  )
}

const RELATIONSHIP_CHIP_LIMIT = 12

export function RelationshipTypes({ subtypes }: { subtypes: readonly string[] }) {
  if (subtypes.length === 0) return null
  // Cap the chip wall so a long tail of relationship types cannot
  // squeeze the node list out of the shared right column.
  const visible = subtypes.slice(0, RELATIONSHIP_CHIP_LIMIT)
  const hiddenCount = subtypes.length - visible.length
  return (
    <div className="mt-2">
      <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-muted-dark">
        Entity relationship types
      </p>
      <ul className="mt-1 flex flex-wrap gap-1" aria-label="Entity relationship types">
        {visible.map((subtype) => (
          <li key={subtype} className="chip bg-teal-soft text-teal-ink">
            {subtype}
          </li>
        ))}
        {hiddenCount > 0 && (
          <li
            className="chip bg-teal-soft text-teal-ink"
            title={subtypes.slice(RELATIONSHIP_CHIP_LIMIT).join(', ')}
          >
            +{hiddenCount} more
          </li>
        )}
      </ul>
    </div>
  )
}

export function BrowserPanel({
  collection,
  route,
  forgetfulVersion = null,
  onRecordCreated,
  onSelectNodeRequest,
  onEntitySummaries,
  selectedPlanTask,
  capabilities,
  retryCapabilities,
  writesAdvertised,
  scopedProjectId,
}: {
  collection: BrowserCollection
  route: GraphRoute
  forgetfulVersion?: string | null
  onRecordCreated?: RecordCreatedHandler
  onSelectNodeRequest?: (type: GraphNodeType, id: number, label?: string) => void
  onEntitySummaries?: (summaries: Map<number, import('../../api/types').EntitySummary>) => void
  selectedPlanTask?: { planId: number | null; taskId: number | null }
  capabilities: CapabilityState
  retryCapabilities: () => void
  writesAdvertised: boolean
  scopedProjectId: number | null
}) {
  const focus = primaryFocus(route)
  const focusId = (type: GraphNodeType): number | null => (focus?.type === type ? focus.id : null)
  // The panel route is synthesised from graph parameters: the focused
  // record, the scoped project, the memory query context and the
  // collection's own filter fields. Memoised by value: a fresh object
  // every render would reset the hosted screen's internal state (open
  // create forms, drafts) on every shell rerender.
  const routeKey = JSON.stringify([
    collection,
    primaryFocus(route),
    route.page,
    route.projectId,
    route.sortBy,
    route.sortOrder,
    route.importanceMin,
    route.importanceMax,
    route.q,
    route.mode,
    route.obsolete,
    route.updatedFrom,
    route.updatedTo,
    route.projectStatus,
    route.projectRepo,
    route.documentType,
    route.language,
    route.mimeType,
    route.entityType,
    route.planStatus,
    route.planView,
    route.browserId,
    selectedPlanTask,
    scopedProjectId,
  ])
  // biome-ignore lint/correctness/useExhaustiveDependencies: routeKey captures every field the builders read
  const resolvedRoute = useMemo<
    | MemoryRoute
    | ProjectsRoute
    | DocumentsRoute
    | CodeRoute
    | FilesRoute
    | SkillsRoute
    | EntitiesRoute
    | SessionsRoute
    | PlansRoute
  >(() => {
    switch (collection) {
      case 'memories':
        return {
          kind: 'memories',
          memoryId: focusId('memory'),
          page: route.page,
          projectId: scopedProjectId,
          sortBy: route.sortBy,
          sortOrder: route.sortOrder,
          importanceMin: route.importanceMin,
          importanceMax: route.importanceMax,
          q: route.q,
          mode: route.mode,
          updatedFrom: route.updatedFrom,
          updatedTo: route.updatedTo,
          obsolete: route.obsolete,
        } satisfies MemoryRoute
      case 'projects':
        return {
          kind: 'projects',
          page: route.page,
          projectId: focusId('project'),
          status: route.projectStatus,
          repoName: route.projectRepo,
          q: route.q,
        } satisfies ProjectsRoute
      case 'documents':
        return {
          kind: 'documents',
          page: route.page,
          documentId: focusId('document'),
          projectId: scopedProjectId,
          documentType: route.documentType,
          q: route.q,
        } satisfies DocumentsRoute
      case 'code':
        return {
          kind: 'code',
          page: route.page,
          artifactId: focusId('code_artifact'),
          projectId: scopedProjectId,
          language: route.language,
          q: route.q,
        } satisfies CodeRoute
      case 'files':
        return {
          kind: 'files',
          page: route.page,
          fileId: focusId('file'),
          projectId: scopedProjectId,
          mimeType: route.mimeType,
          q: route.q,
        } satisfies FilesRoute
      case 'skills':
        return {
          kind: 'skills',
          page: route.page,
          skillId: focusId('skill'),
          projectId: scopedProjectId,
          importanceMin: route.importanceMin,
          q: route.q,
        } satisfies SkillsRoute
      case 'entities':
        return {
          kind: 'entities',
          entityId: focusId('entity'),
          page: route.page,
          entityType: route.entityType,
          q: route.q,
        } satisfies EntitiesRoute
      case 'sessions':
        return {
          kind: 'sessions',
          sessionId: route.browserId,
          page: route.page,
        } satisfies SessionsRoute
      case 'search':
        // Unreachable: the render switch handles search before casting.
        return { kind: 'sessions', sessionId: null, page: 1 } satisfies SessionsRoute
      case 'plans':
        return {
          kind: 'plans',
          page: route.page,
          planId: focusId('plan') ?? route.browserId ?? selectedPlanTask?.planId ?? null,
          taskId: focusId('task') ?? selectedPlanTask?.taskId ?? null,
          projectId: scopedProjectId,
          status: route.planStatus,
          view: route.planView,
        } satisfies PlansRoute
    }
  }, [routeKey])

  const hosted = (() => {
    switch (collection) {
      case 'search':
        return (
          <SearchPanel
            route={route}
            capabilities={capabilities}
            forgetfulVersion={forgetfulVersion}
            onSelectResult={onSelectNodeRequest}
          />
        )
      case 'memories':
        return (
          <MemoriesScreen
            listOnly
            route={resolvedRoute as MemoryRoute}
            writesAdvertised={writesAdvertised}
            onRecordCreated={onRecordCreated}
          />
        )
      case 'projects':
        return (
          <ProjectsScreen
            listOnly
            route={resolvedRoute as ProjectsRoute}
            writesAdvertised={writesAdvertised}
            onRecordCreated={onRecordCreated}
          />
        )
      case 'documents':
        return (
          <DocumentsScreen
            listOnly
            route={resolvedRoute as DocumentsRoute}
            writesAdvertised={writesAdvertised}
            onRecordCreated={onRecordCreated}
          />
        )
      case 'code':
        return (
          <CodeScreen
            listOnly
            route={resolvedRoute as CodeRoute}
            writesAdvertised={writesAdvertised}
            onRecordCreated={onRecordCreated}
          />
        )
      case 'files':
        return (
          <FilesScreen
            listOnly
            route={resolvedRoute as FilesRoute}
            capabilities={capabilities}
            retryCapabilities={retryCapabilities}
            writesAdvertised={writesAdvertised}
            onRecordCreated={onRecordCreated}
          />
        )
      case 'skills':
        return (
          <SkillsScreen
            listOnly
            route={resolvedRoute as SkillsRoute}
            capabilities={capabilities}
            retryCapabilities={retryCapabilities}
            writesAdvertised={writesAdvertised}
            onRecordCreated={onRecordCreated}
          />
        )
      case 'entities':
        return (
          <EntitiesScreen
            onListSummaries={onEntitySummaries}
            listOnly
            route={resolvedRoute as EntitiesRoute}
            writesAdvertised={writesAdvertised}
            onRecordCreated={onRecordCreated}
          />
        )
      case 'sessions':
        return (
          <SessionsScreen
            listOnly
            route={resolvedRoute as SessionsRoute}
            capabilities={capabilities}
            writesAdvertised={writesAdvertised}
          />
        )
      case 'plans':
        return (
          <PlansScreen
            route={resolvedRoute as PlansRoute}
            capabilities={capabilities}
            retryCapabilities={retryCapabilities}
            writesAdvertised={writesAdvertised}
            onRecordCreated={onRecordCreated}
          />
        )
    }
  })()
  return <div className="graph-browser-panel">{hosted}</div>
}
