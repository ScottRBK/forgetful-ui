/** Metric/count line treatment shared by the status-bearing panels. */
export const PANEL_METRIC_CLASS = 'text-[10px] leading-relaxed text-muted-dark'

/** Row treatment shared by the panel lists (nodes, activity). */
export const PANEL_ROW_CLASS =
  'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px]'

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
}: {
  title: string
  onClose?: () => void
  heading?: boolean
  actions?: React.ReactNode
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
        {onClose && (
          <button
            type="button"
            className="text-[11px] text-muted-dark underline underline-offset-2 hover:text-ink"
            aria-label={`Close ${title} panel`}
            onClick={onClose}
          >
            Close
          </button>
        )}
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
  className = '',
  bodyClassName = 'min-h-0 flex-1 overflow-y-auto',
  children,
}: {
  id?: string
  title: string
  ariaLabel?: string
  heading?: boolean
  onClose?: () => void
  actions?: React.ReactNode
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
      <PanelHeader title={title} heading={heading} onClose={onClose} actions={actions} />
      <div className={bodyClassName}>{children}</div>
    </section>
  )
}
