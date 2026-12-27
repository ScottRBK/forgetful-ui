interface TopbarProps {
  title: string
  subtitle: string
}

export function Topbar({ title, subtitle }: TopbarProps) {
  return (
    <header
      className={`
        flex min-h-16 items-center justify-between gap-4 border-b border-line
        bg-panel/80 px-4 py-3 backdrop-blur-sm sm:px-6
      `}
    >
      <div className="min-w-0">
        <h1 className="truncate text-[19px] font-semibold tracking-[-0.015em] text-ink">{title}</h1>
        {subtitle !== '' && <p className="truncate text-[11px] text-muted">{subtitle}</p>}
      </div>
    </header>
  )
}
