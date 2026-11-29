/** Plugin warnings returned alongside a successful write. */
export function PluginWarnings({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null
  return (
    <div className="mt-2 rounded border border-copper/25 bg-copper-soft/60 p-2" role="status">
      <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-copper">
        Saved with warnings
      </p>
      <ul className="mt-1 space-y-1">
        {warnings.map((warning) => (
          <li key={warning} className="text-[11px] leading-relaxed text-ink-soft">
            {warning}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** A failed write. The message comes from the server, including plugin rejections. */
export function WriteError({ message }: { message: string }) {
  return (
    <div className="mt-2 rounded border border-danger-soft bg-danger-soft/60 p-2" role="alert">
      <p className="text-[11px] leading-relaxed text-danger-ink">{message}</p>
      <p className="mt-1 text-[10px] leading-relaxed text-muted">
        Nothing was changed. Your edits are still in the form.
      </p>
    </div>
  )
}
