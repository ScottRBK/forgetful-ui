import type { ActivityStreamStatus } from '../hooks/useActivityStream'
import type { ConnectionState } from '../hooks/useConnection'

export function connectionLabel(state: ConnectionState): string {
  if (state.status === 'checking') return 'Checking backend'
  if (state.status === 'offline') return 'Backend unreachable'
  if (state.status === 'auth-required') return 'Sign-in required'
  if (state.status === 'access-blocked') {
    return state.reason === 'authentication' ? 'Authentication unavailable' : 'Access denied'
  }
  return state.auth === 'unknown' ? 'Connected · auth unknown' : 'Connected'
}

export function ConnectionBadge({
  state,
  onClick,
  streamStatus = null,
  streamPaused = false,
}: {
  state: ConnectionState
  /** Stream control only (pause/resume/reconnect); panel toggling lives on the separate stream button. */
  onClick?: () => void
  streamStatus?: ActivityStreamStatus | null
  streamPaused?: boolean
}) {
  const streamLabel =
    streamStatus === null || streamStatus === 'disabled'
      ? null
      : streamStatus === 'connecting'
        ? 'Connecting'
        : streamStatus === 'paused' || streamPaused
          ? 'Paused'
          : streamStatus === 'live'
            ? 'Connected'
            : streamStatus === 'reconnecting'
              ? 'Reconnecting'
              : 'Error'
  const label = streamLabel ?? connectionLabel(state)
  const actionHint =
    streamStatus === 'closed'
      ? 'Reconnect live stream'
      : streamPaused || streamStatus === 'paused'
        ? 'Resume live stream'
        : 'Pause live stream'
  const tone =
    streamLabel === 'Error'
      ? 'bg-copper-soft text-copper'
      : streamLabel === 'Connecting' || streamLabel === 'Reconnecting'
        ? 'bg-warn-soft text-warn-ink'
        : streamLabel === 'Paused'
          ? 'bg-slate-100 text-muted'
          : state.status === 'online' && state.auth === 'disabled'
            ? 'bg-teal-soft text-teal-ink'
            : state.status === 'online'
              ? 'bg-warn-soft text-warn-ink'
              : state.status === 'checking'
                ? 'bg-slate-100 text-muted'
                : 'bg-copper-soft text-copper'

  const dot =
    streamLabel === 'Error'
      ? 'bg-copper'
      : streamLabel === 'Connecting' || streamLabel === 'Reconnecting'
        ? 'bg-warn'
        : streamLabel === 'Paused'
          ? 'bg-slate-400'
          : state.status === 'online'
            ? 'bg-teal'
            : state.status === 'checking'
              ? 'bg-slate-400'
              : 'bg-copper'

  const className = `
        inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px]
        font-medium ${tone}
      `
  const inner = (
    <>
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden="true" />
      {label}
    </>
  )
  if (onClick) {
    return (
      <button
        id="connection-badge-toggle"
        type="button"
        className={`${className} focus-visible:outline-2 focus-visible:outline-teal-300`}
        aria-label={`Stream state: ${label}. ${actionHint}`}
        title="This browser's live stream — pause, resume or reconnect it"
        onClick={onClick}
      >
        {inner}
      </button>
    )
  }
  return (
    <span className={className} role="status" aria-live="polite" title="Backend connection state">
      {inner}
    </span>
  )
}
