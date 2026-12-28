import { getSession, listSessionRecords, listSessions } from '../api/client'
import type { SessionDetailRecord, SessionRecordRecord } from '../api/types'
import { DetailField } from '../components/DetailField'
import { EmptyPanel, ErrorPanel } from '../components/Feedback'
import { OutOfRangePanel } from '../components/OutOfRangePanel'
import { PaginationBar } from '../components/PaginationBar'
import { ResourceLayout } from '../components/ResourceLayout'
import { SessionDelete, SessionTitleEditor } from '../components/SessionWrite'
import { useApiData } from '../hooks/useApiData'
import { type CapabilityState, featureState } from '../hooks/useCapabilities'
import { useWriteMode } from '../hooks/useWriteMode'
import { formatDate } from '../lib/format'
import { RESOURCE_PAGE_SIZE, resourceOffset, resourceTotalPages } from '../lib/resourcePages'
import type { SessionsRoute } from '../router'
import { navigate, projectsHref, sessionsHref } from '../router'

function textOf(value: unknown): string {
  if (typeof value === 'string') return value
  if (value !== null && typeof value === 'object' && 'text' in value) {
    const text = (value as { text?: unknown }).text
    return typeof text === 'string' ? text : ''
  }
  return ''
}

function recordSummary(record: SessionRecordRecord): string {
  const payload = record.payload
  if (record.kind === 'prompt') {
    const prompt = payload.prompt
    if (Array.isArray(prompt))
      return prompt
        .map(textOf)
        .filter((part) => part !== '')
        .join('')
    return textOf(prompt)
  }
  if (record.kind === 'result') {
    const stopReason = payload.stopReason
    return typeof stopReason === 'string' ? stopReason : ''
  }
  if (record.kind === 'error') {
    const message = payload.message
    return typeof message === 'string' ? message : ''
  }
  const update = payload.update as { sessionUpdate?: unknown; content?: unknown } | undefined
  const variant = update?.sessionUpdate
  if (typeof variant !== 'string') return ''
  if (variant === 'agent_message_chunk' || variant === 'user_message_chunk') {
    return textOf(update?.content)
  }
  if (variant === 'tool_call') {
    const title =
      payload.update && typeof payload.update === 'object' && 'title' in payload.update
        ? (payload.update as { title?: unknown }).title
        : undefined
    return typeof title === 'string' ? title : variant
  }
  if (variant === 'tool_call_update') {
    const toolCallId =
      payload.update && typeof payload.update === 'object' && 'toolCallId' in payload.update
        ? (payload.update as { toolCallId?: unknown }).toolCallId
        : undefined
    const status =
      payload.update && typeof payload.update === 'object' && 'status' in payload.update
        ? (payload.update as { status?: unknown }).status
        : undefined
    return [toolCallId, status].filter((part) => typeof part === 'string').join(' ')
  }
  if (variant === 'agent_thought_chunk') return textOf(update?.content)
  return variant
}

export function SessionDetail({
  sessionId,
  canRead,
  writesAdvertised = false,
}: {
  sessionId: number
  canRead: boolean
  writesAdvertised?: boolean
}) {
  const writeMode = useWriteMode(writesAdvertised)
  const detail = useApiData(
    `session-${sessionId}`,
    (signal) => getSession(sessionId, signal),
    canRead,
  )
  const records = useApiData(
    `session-records-${sessionId}`,
    (signal) => listSessionRecords(sessionId, { limit: 100 }, signal),
    canRead,
  )

  if (detail.state.status === 'loading')
    return <p className="p-4 text-[12px] text-muted">Loading session…</p>
  if (detail.state.status === 'error') {
    if (detail.state.httpStatus === 404) {
      return (
        <EmptyPanel title="Session not found">
          <p>This session is unavailable.</p>
        </EmptyPanel>
      )
    }
    return (
      <ErrorPanel
        title="Could not load session"
        message={detail.state.message}
        onRetry={detail.retry}
      />
    )
  }
  if (detail.state.status !== 'ready') return null

  const session: SessionDetailRecord = detail.state.data
  const infoTitle = typeof session.info.title === 'string' ? session.info.title : null
  const nativeId = typeof session.info.sessionId === 'string' ? session.info.sessionId : null
  const cwd = typeof session.info.cwd === 'string' ? session.info.cwd : null

  return (
    <div className="p-4">
      <h3 className="text-[16px] font-semibold text-ink">
        {infoTitle ?? `Session #${session.id}`}
      </h3>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <span className="chip bg-teal-soft text-teal-ink">{session.source.agent_name}</span>
        {session.source.agent_version && (
          <span className="chip bg-canvas text-muted">{session.source.agent_version}</span>
        )}
      </div>
      <dl className="mt-4">
        <DetailField label="Session id">{nativeId ?? '—'}</DetailField>
        <DetailField label="Working directory">{cwd ?? '—'}</DetailField>
        <DetailField label="Source namespace">{session.source.namespace}</DetailField>
        <DetailField label="Projects">
          {session.project_ids.length > 0 ? (
            <span className="flex flex-wrap gap-1.5">
              {session.project_ids.map((projectId) => (
                <a
                  key={projectId}
                  href={projectsHref({ projectId })}
                  className="chip inline-block bg-canvas text-muted hover:underline"
                >
                  Project #{projectId}
                </a>
              ))}
            </span>
          ) : (
            '—'
          )}
        </DetailField>
        <DetailField label="Created">{formatDate(session.created_at)}</DetailField>
        <DetailField label="Updated">{formatDate(session.updated_at)}</DetailField>
      </dl>

      {writeMode && (
        <div className="mt-4 space-y-3">
          <SessionTitleEditor
            session={session}
            onSaved={detail.retry}
            onWriteRefused={() => undefined}
          />
          <SessionDelete
            session={session}
            onDeleted={() => navigate(sessionsHref({}))}
            onWriteRefused={() => undefined}
          />
        </div>
      )}
      <section className="mt-4 rounded border border-line" aria-label="Session records">
        <p
          className={`
          border-b border-line px-3 py-2 text-[10px] font-medium uppercase
          tracking-[0.12em] text-muted
        `}
        >
          Records
        </p>
        {records.state.status === 'loading' && (
          <p className="p-3 text-[11px] text-muted">Loading records…</p>
        )}
        {records.state.status === 'error' && (
          <ErrorPanel
            title="Could not load records"
            message={records.state.message}
            onRetry={records.retry}
          />
        )}
        {records.state.status === 'ready' && records.state.data.records.length === 0 && (
          <p className="p-3 text-[11px] text-muted">No records captured for this session yet.</p>
        )}
        {records.state.status === 'ready' && records.state.data.records.length > 0 && (
          <>
            <ul className="divide-y divide-line px-1 py-1">
              {records.state.data.records.map((record) => {
                const summary = recordSummary(record)
                return (
                  <li key={record.id} className="px-2 py-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted">
                      <span className="chip bg-teal-soft text-teal-ink">{record.kind}</span>
                      {record.sequence !== null && <span>#{record.sequence}</span>}
                      <span>{record.stream_id}</span>
                      {record.occurred_at && <span>{formatDate(record.occurred_at)}</span>}
                    </div>
                    {summary !== '' && (
                      <p className="prose-copy mt-1 whitespace-pre-wrap">{summary}</p>
                    )}
                    <details className="mt-1">
                      <summary className="cursor-pointer text-[11px] text-muted">Payload</summary>
                      <pre className="detail-long-value mt-1 overflow-x-auto">
                        {JSON.stringify(record.payload, null, 2)}
                      </pre>
                    </details>
                  </li>
                )
              })}
            </ul>
            {records.state.data.next_cursor !== null && (
              <p className="border-t border-line px-3 py-2 text-[11px] text-muted">
                Showing the first {records.state.data.records.length} records; more exist beyond
                this page.
              </p>
            )}
          </>
        )}
      </section>
    </div>
  )
}

export default function SessionsScreen({
  route,
  capabilities,
  writesAdvertised = false,
  listOnly = false,
}: {
  route: SessionsRoute
  capabilities: CapabilityState
  writesAdvertised?: boolean
  listOnly?: boolean
}) {
  const sessionsState = featureState(capabilities, 'sessions')
  // Only an explicit enabled advertises the surface. Absent, disabled, or
  // still-discovering sessions render nothing and issue no session requests.
  const canRead = sessionsState === 'enabled'
  const offset = resourceOffset(route.page, RESOURCE_PAGE_SIZE)
  const list = useApiData(
    `sessions-${route.page}`,
    (signal) => listSessions({ limit: RESOURCE_PAGE_SIZE, offset }, signal),
    canRead,
  )

  if (!canRead) return null

  const items = list.state.status === 'ready' ? list.state.data.sessions : []
  const total = list.state.status === 'ready' ? list.state.data.total : 0
  const totalPages = resourceTotalPages(total, RESOURCE_PAGE_SIZE)

  return (
    <ResourceLayout
      listOnly={listOnly}
      listTitle="Sessions"
      listSummary={
        list.state.status === 'ready' ? (
          <span className="text-[10px] text-muted">{total} total</span>
        ) : null
      }
      detailTitle="Session detail"
      selectedId={route.sessionId}
      backHref={sessionsHref({ page: route.page })}
      list={
        <>
          {list.state.status === 'loading' && (
            <p className="p-4 text-[12px] text-muted">Loading sessions…</p>
          )}
          {list.state.status === 'error' && (
            <ErrorPanel
              title="Could not load sessions"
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
                itemName="sessions"
                firstHref={sessionsHref({})}
                lastHref={sessionsHref({ page: totalPages })}
              />
            ) : (
              <EmptyPanel title="No sessions found">
                <p>No agent sessions have been captured yet.</p>
              </EmptyPanel>
            ))}
          {items.length > 0 && (
            <>
              <ul aria-label="Sessions" className="divide-y divide-line">
                {items.map((session) => (
                  <li key={session.id}>
                    <a
                      href={sessionsHref({ sessionId: session.id, page: route.page })}
                      data-resource-id={session.id}
                      aria-current={route.sessionId === session.id ? 'true' : undefined}
                      className={`block px-4 py-2.5 hover:bg-canvas/70 ${
                        route.sessionId === session.id ? 'bg-teal-soft/50' : ''
                      }`}
                    >
                      <span className="block truncate text-[12.5px] font-medium text-ink">
                        {session.title ?? `Session #${session.id}`}
                      </span>
                      <span className="mt-0.5 flex flex-wrap gap-1.5 text-[10px] text-muted">
                        <span>{session.agent}</span>
                        <span>{session.cwd}</span>
                        <span>{formatDate(session.updated_at)}</span>
                      </span>
                      {session.prompt_preview && (
                        <span className="mt-0.5 block truncate text-[11px] text-muted">
                          {session.prompt_preview}
                        </span>
                      )}
                    </a>
                  </li>
                ))}
              </ul>
              <PaginationBar
                page={route.page}
                totalPages={totalPages}
                total={total}
                limit={RESOURCE_PAGE_SIZE}
                received={items.length}
                label="Session"
                hrefForPage={(page) => sessionsHref({ sessionId: route.sessionId, page })}
              />
            </>
          )}
        </>
      }
      detail={
        route.sessionId !== null ? (
          <SessionDetail
            sessionId={route.sessionId}
            canRead={canRead}
            writesAdvertised={writesAdvertised}
          />
        ) : (
          <div className="p-4">
            <p className="text-[13px] font-medium text-ink">Select a session</p>
            <p className="mt-1 text-[12px] text-muted">
              Choose a session to read its captured records in order.
            </p>
          </div>
        )
      }
    />
  )
}
