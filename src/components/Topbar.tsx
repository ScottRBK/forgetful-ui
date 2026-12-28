import type { ConnectionState } from '../hooks/useConnection'
import { useWriteGate } from '../hooks/useWriteMode'
import { ConnectionBadge } from './ConnectionBadge'

interface TopbarProps {
  title: string
  subtitle: string
  connection: ConnectionState
  writesAdvertised: boolean
}

export function Topbar({ title, subtitle, connection, writesAdvertised }: TopbarProps) {
  const gate = useWriteGate(writesAdvertised)
  return (
    <header
      className={`
        flex min-h-16 items-center justify-between gap-4 border-b border-line
        bg-panel/80 px-4 py-3 backdrop-blur-sm sm:px-6
      `}
    >
      <div className="min-w-0">
        <h1 className="truncate text-[19px] font-semibold tracking-[-0.015em] text-ink">{title}</h1>
        <p className="truncate text-[11px] text-muted">{subtitle}</p>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        {gate.serverAllows ? (
          <button
            type="button"
            className={`chip ${gate.allowed ? 'bg-copper-soft text-copper' : 'bg-canvas text-muted'}`}
            aria-pressed={gate.allowed}
            onClick={() => gate.setAllowed(!gate.allowed)}
            title={
              gate.allowed
                ? 'This instance allows writes and they are on in this browser'
                : 'This instance allows writes but they are off in this browser'
            }
          >
            {gate.allowed ? 'Write mode on' : 'Read-only'}
          </button>
        ) : (
          <span
            className="chip bg-canvas text-muted"
            title="This instance does not advertise write support"
          >
            Read-only
          </span>
        )}
        <ConnectionBadge state={connection} />
      </div>
    </header>
  )
}
