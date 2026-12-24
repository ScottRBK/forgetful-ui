import type { GraphNodeType } from '../../api/types'

export function NodeTypeDot({ type }: { type: GraphNodeType }) {
  return (
    <span
      className="h-2 w-2 shrink-0 rounded-full"
      style={{ backgroundColor: `var(--node-${type})` }}
      aria-hidden="true"
    />
  )
}

/**
 * The one checkbox control for graph filters: connection groups
 * and node types render identical rows (accent checkbox, swatch
 * or dot, label, optional count) varying only by content.
 */
export function FilterCheckbox({
  checked,
  disabled = false,
  title,
  ariaLabel,
  onChange,
  children,
}: {
  checked: boolean
  disabled?: boolean
  title?: string
  ariaLabel: string
  onChange: (checked: boolean) => void
  children: React.ReactNode
}) {
  return (
    <label
      className={`inline-flex items-center gap-1.5 text-[11px] ${
        disabled ? 'text-muted' : 'text-ink-soft'
      }`}
      title={title}
    >
      <input
        type="checkbox"
        className="accent-teal"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        aria-label={ariaLabel}
      />
      {children}
    </label>
  )
}
