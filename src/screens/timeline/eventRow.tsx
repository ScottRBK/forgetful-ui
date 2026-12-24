import type {
  ActivityEventRecord,
  ActivityStreamFrame,
  TimelineDisplayEvent,
} from '../../api/types'
import type { ActivityStreamStatus } from '../../hooks/useActivityStream'
import { asNumber, asString, formatDate } from '../../lib/format'
import { graphHref } from '../../router'
import { PANEL_ROW_CLASS } from '../graph/panels'

export const ACTIONS = ['created', 'updated', 'deleted', 'read', 'queried']

export function streamStatusLabel(status: ActivityStreamStatus): string {
  switch (status) {
    case 'connecting':
      return 'Connecting to live stream'
    case 'live':
      return 'Live activity stream'
    case 'reconnecting':
      return 'Reconnecting live stream'
    case 'paused':
      return 'Live stream paused'
    case 'closed':
      return 'Live stream unavailable'
    default:
      return 'Live stream disabled'
  }
}

export function streamStatusTone(status: ActivityStreamStatus): { badge: string; dot: string } {
  switch (status) {
    case 'live':
      return { badge: 'bg-teal-soft text-teal-ink', dot: 'bg-teal' }
    case 'connecting':
    case 'reconnecting':
      return { badge: 'bg-warn-soft text-warn-ink', dot: 'bg-warn' }
    case 'paused':
      return { badge: 'bg-slate-100 text-muted', dot: 'bg-slate-400' }
    case 'closed':
      return { badge: 'bg-warn-soft text-warn-ink', dot: 'bg-warn' }
    default:
      return { badge: 'bg-slate-100 text-muted', dot: 'bg-slate-400' }
  }
}

export function timelineEventKey(event: TimelineDisplayEvent): string {
  if ('id' in event && typeof event.id === 'number') {
    return `id-${event.id}`
  }
  return `seq-${event.seq}`
}

export function seqSet(rows: TimelineDisplayEvent[]): Set<number> {
  const set = new Set<number>()
  for (const row of rows) {
    if ('seq' in row && typeof row.seq === 'number') {
      set.add(row.seq)
    }
  }
  return set
}

export function liveRowsAheadOfHistory(
  live: ActivityStreamFrame[],
  history: ActivityEventRecord[],
): ActivityStreamFrame[] {
  const historySeqs = seqSet(history)
  return live.filter((frame) => !historySeqs.has(frame.seq))
}

export function eventLink(event: TimelineDisplayEvent): { href: string; label: string } | null {
  // Collection-wide read/query events name no single record (entity_id 0
  // with a result count in the snapshot): there is nothing to open.
  if (event.entity_id === 0 && (event.action === 'queried' || event.action === 'read')) {
    return null
  }
  switch (event.entity_type) {
    case 'memory':
      return {
        href: graphHref({ focus: { type: 'memory', id: event.entity_id } }),
        label: `Open memory #${event.entity_id}`,
      }
    case 'project':
      return {
        href: graphHref({ focus: { type: 'project', id: event.entity_id } }),
        label: `Open project #${event.entity_id}`,
      }
    case 'document':
      return {
        href: graphHref({ focus: { type: 'document', id: event.entity_id } }),
        label: `Open document #${event.entity_id}`,
      }
    case 'code_artifact':
      return {
        href: graphHref({ focus: { type: 'code_artifact', id: event.entity_id } }),
        label: `Open code artifact #${event.entity_id}`,
      }
    case 'file':
      return {
        href: graphHref({ focus: { type: 'file', id: event.entity_id } }),
        label: `Open file #${event.entity_id}`,
      }
    case 'skill':
      return {
        href: graphHref({ focus: { type: 'skill', id: event.entity_id } }),
        label: `Open skill #${event.entity_id}`,
      }
    case 'plan': {
      const planId = event.entity_id || asNumber(event.snapshot?.id)
      return planId
        ? {
            href: graphHref({
              focus: { type: 'plan', id: planId },
              browser: 'plans',
              browserId: planId,
            }),
            label: `Open plan #${planId}`,
          }
        : null
    }
    case 'task': {
      const planId = asNumber(event.snapshot?.plan_id)
      return planId
        ? {
            href: graphHref({
              focus: { type: 'task', id: event.entity_id },
              browser: 'plans',
              browserId: planId,
            }),
            label: `Open task #${event.entity_id}`,
          }
        : null
    }
    default:
      return null
  }
}

const EVENT_TYPE_COLORS: Record<string, string> = {
  memory: 'var(--node-memory)',
  entity: 'var(--node-entity)',
  project: 'var(--node-project)',
  document: 'var(--node-document)',
  code_artifact: 'var(--node-code_artifact)',
  file: 'var(--node-file)',
  skill: 'var(--node-skill)',
  plan: 'var(--node-plan)',
  task: 'var(--node-task)',
}

export function EventRow({ event }: { event: TimelineDisplayEvent }) {
  const link = eventLink(event)
  // Say what happened for collection-wide read/query events instead of
  // printing the placeholder id: "queried project list, 87 results".
  const collectionSummary =
    event.entity_id === 0 && (event.action === 'queried' || event.action === 'read')
      ? (() => {
          const ids = event.snapshot?.result_ids
          const count =
            asNumber(event.snapshot?.total_count) ?? (Array.isArray(ids) ? ids.length : null)
          const collection = event.entity_type.replace(/_/g, ' ')
          return count === null
            ? `${event.action} ${collection} list`
            : `${event.action} ${collection} list, ${count} result${count === 1 ? '' : 's'}`
        })()
      : null
  const title =
    asString(event.snapshot?.title) ??
    asString(event.snapshot?.name) ??
    asString(event.snapshot?.filename)
  return (
    <li className="border-b border-line last:border-0">
      <details className="group">
        <summary
          className={`${PANEL_ROW_CLASS} cursor-pointer list-none flex-nowrap hover:bg-canvas/70`}
        >
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: EVENT_TYPE_COLORS[event.entity_type] ?? 'var(--muted)' }}
            aria-hidden="true"
          />
          <span className="shrink-0 text-[11px] font-medium whitespace-nowrap text-ink">
            {collectionSummary ?? `${event.action} ${event.entity_type} #${event.entity_id}`}
          </span>
          {title && <span className="min-w-0 flex-1 truncate text-[11px] text-muted">{title}</span>}
          <span className="hidden shrink-0 text-[10px] whitespace-nowrap text-muted sm:inline">
            {event.actor ?? 'unknown actor'}
          </span>
          <span className="shrink-0 text-[10px] whitespace-nowrap text-muted">
            {formatDate(event.created_at)}
          </span>
          <span className="shrink-0 text-[10px] text-muted group-open:hidden">Details</span>
          <span className="hidden text-[10px] text-muted group-open:inline">Close</span>
        </summary>
        <div className="border-t border-line bg-canvas/40 px-4 py-3">
          <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-copper">
            Historical snapshot — not current state
          </p>
          <p className="mt-1 text-[10px] text-muted">
            A deleted or changed record may not match its current state or may no longer exist.
          </p>
          {link && (
            <a href={link.href} className="mt-2 inline-block text-[11px] font-medium text-teal">
              {link.label}
            </a>
          )}
          <div className="mt-3 space-y-3">
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-muted">
                Snapshot
              </p>
              <pre className="detail-long-value mt-1">
                {JSON.stringify(event.snapshot ?? {}, null, 2)}
              </pre>
            </div>
            {event.changes && (
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-muted">
                  Changes
                </p>
                <pre className="detail-long-value mt-1">
                  {JSON.stringify(event.changes, null, 2)}
                </pre>
              </div>
            )}
            {event.metadata && (
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-muted">
                  Metadata
                </p>
                <pre className="detail-long-value mt-1">
                  {JSON.stringify(event.metadata, null, 2)}
                </pre>
              </div>
            )}
          </div>
        </div>
      </details>
    </li>
  )
}
