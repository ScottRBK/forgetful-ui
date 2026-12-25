import { isDefinitiveWriteRefusal, type PluginWarning } from '../api/client'

/**
 * Pick the hint that fits what is actually known about a failed write. Only
 * a definitive refusal may claim nothing changed; any other failure may
 * have committed before its answer was lost, so the hint must say so.
 */
export function writeFailureHint(
  error: unknown,
  refusedHint: string,
  uncertainHint: string,
): string {
  return isDefinitiveWriteRefusal(error) ? refusedHint : uncertainHint
}

/** Plugin warnings returned alongside a successful write. Objects, not strings:
 *  the server sends `{outcome, message, code}` and rendering the object itself
 *  crashes React after the change was already persisted. */
export function PluginWarnings({ warnings }: { warnings: PluginWarning[] }) {
  if (warnings.length === 0) return null
  return (
    <div className="mt-2 rounded-md border border-copper/25 bg-copper-soft/60 p-2" role="status">
      <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-copper">
        Saved with warnings
      </p>
      <ul className="mt-1 space-y-1">
        {warnings.map((warning) => (
          <li
            key={`${warning.outcome}-${warning.message}-${warning.code ?? 'no-code'}`}
            className="text-[11px] leading-relaxed text-ink-soft"
          >
            {warning.message}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** A failed write. The hint must match the action and what is known about
 *  the outcome: only the editor keeps field edits in a form, while an unlink
 *  or a restore has no form to keep them in. */
export function WriteError({ message, hint }: { message: string; hint?: string }) {
  return (
    <div className="mt-2 rounded-md border border-danger-soft bg-danger-soft/60 p-2" role="alert">
      <p className="text-[11px] leading-relaxed text-danger-ink">{message}</p>
      {hint !== undefined && <p className="mt-1 text-[10px] leading-relaxed text-muted">{hint}</p>}
    </div>
  )
}
