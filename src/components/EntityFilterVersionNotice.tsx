export function EntityFilterVersionNotice({ show }: { show: boolean }) {
  if (!show) return null
  return (
    <p className="text-[11px] leading-relaxed text-muted">
      This Forgetful instance is older than v0.8.2 and may ignore entity search filters. Update the
      backend for reliable entity matches.
    </p>
  )
}
