import { useWriteGate } from '../hooks/useWriteMode'
import { AlertIcon } from './Icons'

/** Reminder shown for as long as write mode is on. */
export function WriteModeBanner({ writesAdvertised }: { writesAdvertised: boolean }) {
  const gate = useWriteGate(writesAdvertised)
  if (!gate.allowed) return null

  return (
    <div className="notice-warn" role="status" data-write-mode="on">
      <AlertIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <p className="flex-1">
        Write mode is on. Saving changes alters the connected knowledge base. Archiving moves a
        memory out of lists and graphs, and you can restore it from its detail while write mode is
        on.
      </p>
      <button type="button" className="btn-compact" onClick={() => gate.setAllowed(false)}>
        Turn off
      </button>
    </div>
  )
}
