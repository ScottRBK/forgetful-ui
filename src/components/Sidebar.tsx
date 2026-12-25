import { type ReactElement, useEffect, useState } from 'react'
import { type CapabilityState, featureState } from '../hooks/useCapabilities'
import { useWriteGate } from '../hooks/useWriteMode'
import type { AppRoute } from '../router'
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CodeIcon,
  DocumentsIcon,
  EntitiesIcon,
  FilesIcon,
  MemoriesIcon,
  PanelLeftIcon,
  PanelRightIcon,
  PlansIcon,
  ProjectsIcon,
  SessionsIcon,
  SkillsIcon,
} from './Icons'

export type SidebarPanelType =
  | 'memories'
  | 'projects'
  | 'documents'
  | 'code'
  | 'files'
  | 'skills'
  | 'entities'
  | 'plans'
  | 'sessions'

interface SidebarProps {
  route: AppRoute
  writesAdvertised: boolean
  sessionsEnabled: boolean
  capabilities: CapabilityState
  liveUpdates: boolean
  onToggleLiveUpdates: () => void
  onRetryCapabilities: () => void
  onToggleType: (type: SidebarPanelType) => void
  railSide: 'left' | 'right'
  onToggleRailSide: () => void
}

const NAV_COLLAPSED_STORAGE_KEY = 'forgetful-ui.nav-collapsed'

function readNavCollapsed(): boolean {
  try {
    return window.localStorage.getItem(NAV_COLLAPSED_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function navClass(active: boolean, collapsed = false): string {
  return [
    'flex items-center gap-2.5 rounded-md px-3 py-2 text-[13px] font-medium transition-colors',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-300',
    collapsed ? 'justify-center px-2' : '',
    active
      ? 'bg-white/9 text-white shadow-[inset_2px_0_0_var(--color-teal-300)]'
      : 'text-sidebar-muted hover:bg-white/5 hover:text-slate-100',
  ].join(' ')
}

export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <span
        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md
        bg-[#e8eef0] p-0.5"
      >
        <img
          src="./brand/forgetful-128.png"
          srcSet="./brand/forgetful-128.png 1x, ./brand/forgetful-256.png 2x"
          width={32}
          height={32}
          alt="Forgetful"
          className="h-8 w-8 shrink-0"
          decoding="async"
        />
      </span>
      <div className={compact ? 'min-w-0 md:hidden' : 'min-w-0'}>
        <p className="text-[15px] font-semibold tracking-[-0.01em] text-white">Forgetful</p>
        <p className="text-[10px] uppercase tracking-[0.18em] text-sidebar-muted">
          Memory workspace
        </p>
      </div>
    </div>
  )
}

const TYPE_ITEMS: readonly {
  type: SidebarPanelType
  label: string
  icon: (props: { className?: string }) => ReactElement
}[] = [
  { type: 'memories', label: 'Memories', icon: MemoriesIcon },
  { type: 'projects', label: 'Projects', icon: ProjectsIcon },
  { type: 'documents', label: 'Documents', icon: DocumentsIcon },
  { type: 'code', label: 'Code', icon: CodeIcon },
  { type: 'files', label: 'Files', icon: FilesIcon },
  { type: 'skills', label: 'Skills', icon: SkillsIcon },
  { type: 'entities', label: 'Entities', icon: EntitiesIcon },
  { type: 'plans', label: 'Plans', icon: PlansIcon },
  { type: 'sessions', label: 'Sessions', icon: SessionsIcon },
]

export function Sidebar({
  route,
  writesAdvertised,
  sessionsEnabled,
  capabilities,
  liveUpdates,
  onToggleLiveUpdates,
  onRetryCapabilities,
  onToggleType,
  railSide,
  onToggleRailSide,
}: SidebarProps) {
  const gate = useWriteGate(writesAdvertised)
  const capabilityRows: { label: string; state: string; tone: string }[] = (
    [
      ['Planning', 'planning'],
      ['Skills', 'skills'],
      ['Files', 'files'],
      ['Activity stream', 'activity'],
    ] as const
  ).map(([label, key]) => {
    const state = featureState(capabilities, key)
    return {
      label,
      state:
        state === 'enabled'
          ? 'On'
          : state === 'disabled'
            ? 'Off'
            : state === 'unknown'
              ? 'Unknown'
              : '…',
      tone:
        state === 'enabled'
          ? 'bg-teal-300'
          : state === 'disabled'
            ? 'bg-slate-500'
            : 'bg-amber-300',
    }
  })
  // Collapsed navigation is an icon rail at a remembered width: the choice
  // is kept in this browser so the next visit reopens at the same width.
  const [collapsed, setCollapsed] = useState(readNavCollapsed)
  const [mirror, setMirror] = useState<{ type: string | null; open: boolean }>(() => ({
    type: route.kind === 'graph' ? route.browser : null,
    open: true,
  }))
  useEffect(() => {
    const onLayoutChanged = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          browseCollection?: unknown
          leftOpen?: unknown
          leftView?: unknown
        }>
      ).detail
      setMirror({
        type: typeof detail?.browseCollection === 'string' ? detail.browseCollection : null,
        // The rail button is active only while its browser surface
        // is the one showing (not while the detail surface is).
        open: detail?.leftOpen === true && detail?.leftView !== 'detail',
      })
    }
    window.addEventListener('forgetful-ui:layout-changed', onLayoutChanged)
    return () => window.removeEventListener('forgetful-ui:layout-changed', onLayoutChanged)
  }, [])
  const toggleCollapsed = (): void => {
    const next = !collapsed
    setCollapsed(next)
    try {
      window.localStorage.setItem(NAV_COLLAPSED_STORAGE_KEY, next ? '1' : '0')
    } catch {
      // A blocked store keeps the rail for this session only.
    }
  }
  const atRight = railSide === 'right'
  return (
    <aside
      className={`
        shrink-0 bg-sidebar md:flex md:h-full md:min-h-0 md:flex-col
        ${atRight ? 'order-first md:order-none md:border-l' : 'md:border-r'}
        md:border-sidebar-line ${collapsed ? 'md:w-[68px]' : 'md:w-[232px]'}
      `}
    >
      <div
        className={`
          flex items-center justify-between gap-4 border-b border-sidebar-line px-4 py-3
          md:border-0 md:px-5 md:py-5
          ${collapsed ? 'md:flex-col md:gap-3 md:px-4' : ''}
        `}
      >
        <a
          href="#/graph"
          aria-label="Forgetful home"
          className="rounded-md focus-visible:outline-2 focus-visible:outline-teal-300"
        >
          <BrandMark compact={collapsed} />
        </a>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'}
            title={collapsed ? 'Expand navigation' : 'Collapse navigation'}
            className={`
              hidden h-8 w-8 shrink-0 items-center justify-center rounded-md border
              border-sidebar-line text-sidebar-muted hover:text-slate-100 md:inline-flex
              focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-300
            `}
          >
            {atRight ? (
              collapsed ? (
                <ArrowLeftIcon className="h-4 w-4" />
              ) : (
                <ArrowRightIcon className="h-4 w-4" />
              )
            ) : collapsed ? (
              <ArrowRightIcon className="h-4 w-4" />
            ) : (
              <ArrowLeftIcon className="h-4 w-4" />
            )}
          </button>
          <button
            type="button"
            onClick={onToggleRailSide}
            aria-label={atRight ? 'Pin navigation to left edge' : 'Pin navigation to right edge'}
            title={atRight ? 'Pin navigation to left edge' : 'Pin navigation to right edge'}
            className={`
              hidden h-8 w-8 shrink-0 items-center justify-center rounded-md border
              border-sidebar-line text-sidebar-muted hover:text-slate-100 md:inline-flex
              focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-300
            `}
          >
            {atRight ? (
              <PanelLeftIcon className="h-4 w-4" />
            ) : (
              <PanelRightIcon className="h-4 w-4" />
            )}
          </button>
        </div>
        <span
          className={`
            rounded border border-sidebar-line px-1.5 py-0.5 text-[9px] font-medium
            uppercase tracking-[0.12em] text-sidebar-muted md:hidden
          `}
        >
          {gate.allowed ? 'Writes on' : 'Read-only'}
        </span>
      </div>

      <nav
        aria-label="Main navigation"
        className={`
          flex gap-1 overflow-x-auto px-3 py-2
          md:min-h-0 md:flex-1 md:flex-col md:overflow-x-hidden md:overflow-y-auto md:px-3 md:py-1
        `}
      >
        {TYPE_ITEMS.filter((item) => item.type !== 'sessions' || sessionsEnabled).map((item) => {
          const active = mirror.type === item.type && mirror.open
          return (
            <button
              key={item.type}
              id={`sidebar-type-${item.type}`}
              type="button"
              aria-pressed={active}
              aria-label={`Toggle ${item.label} panel`}
              title={collapsed ? item.label : undefined}
              className={navClass(active, collapsed)}
              onClick={() => onToggleType(item.type)}
            >
              <item.icon className="h-4 w-4 shrink-0" />
              <span className={collapsed ? 'md:sr-only' : undefined}>{item.label}</span>
            </button>
          )
        })}
      </nav>

      <div
        className={`mt-auto hidden border-t border-sidebar-line px-5 py-4 md:block ${
          collapsed ? 'md:px-2 md:py-3' : ''
        }`}
      >
        {collapsed ? (
          <div className="flex flex-col items-center gap-2">
            {capabilityRows.map((row) => (
              <span
                key={row.label}
                className={`h-2 w-2 rounded-full ${row.tone}`}
                title={`${row.label}: ${row.state}`}
              />
            ))}
            {gate.serverAllows ? (
              <button
                type="button"
                className={`h-2.5 w-2.5 rounded-full ${gate.allowed ? 'bg-amber-300' : 'bg-slate-500'}`}
                onClick={() => gate.setAllowed(!gate.allowed)}
                aria-label={gate.allowed ? 'Turn off write mode' : 'Turn on write mode'}
                aria-pressed={gate.allowed}
                title={gate.allowed ? 'Write mode is on — turn off' : 'Write mode is off — turn on'}
              />
            ) : (
              <span className="h-2 w-2 rounded-full bg-slate-600" title="Write mode unavailable" />
            )}
            <button
              type="button"
              className={`h-2.5 w-2.5 rounded-full ${liveUpdates ? 'bg-teal-300' : 'bg-slate-500'}`}
              onClick={onToggleLiveUpdates}
              aria-label={liveUpdates ? 'Turn off live updates' : 'Turn on live updates'}
              aria-pressed={liveUpdates}
              title={
                liveUpdates ? 'Live updates are on — turn off' : 'Live updates are off — turn on'
              }
            />
          </div>
        ) : (
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-sidebar-muted">
              Capabilities
            </p>
            {capabilities.status === 'unknown' && (
              <p className="mt-1 text-[10px] leading-relaxed text-sidebar-muted">
                Discovery status unknown.
              </p>
            )}
            <ul className="mt-2 space-y-1.5">
              {capabilityRows.map((row) => (
                <li key={row.label} className="flex items-center gap-2 text-[11px]">
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${row.tone}`} />
                  <span className="flex-1 text-slate-300">{row.label}</span>
                  <span className="text-sidebar-muted">{row.state}</span>
                </li>
              ))}
              <li className="flex items-center gap-2 text-[11px]">
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    !gate.serverAllows
                      ? 'bg-slate-600'
                      : gate.allowed
                        ? 'bg-amber-300'
                        : 'bg-slate-500'
                  }`}
                />
                <span className="flex-1 text-slate-300">Write mode</span>
                {gate.serverAllows ? (
                  <button
                    type="button"
                    className="btn-compact"
                    onClick={() => gate.setAllowed(!gate.allowed)}
                    aria-pressed={gate.allowed}
                    aria-label={gate.allowed ? 'Turn off write mode' : 'Turn on write mode'}
                  >
                    {gate.allowed ? 'Turn off' : 'Turn on'}
                  </button>
                ) : (
                  <span className="text-sidebar-muted">Unavailable</span>
                )}
              </li>
              <li className="flex items-center gap-2 text-[11px]">
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${liveUpdates ? 'bg-teal-300' : 'bg-slate-500'}`}
                />
                <span className="flex-1 text-slate-300">Live updates</span>
                <button
                  type="button"
                  className="btn-compact"
                  onClick={onToggleLiveUpdates}
                  aria-pressed={liveUpdates}
                  aria-label={liveUpdates ? 'Turn off live updates' : 'Turn on live updates'}
                >
                  {liveUpdates ? 'Turn off' : 'Turn on'}
                </button>
              </li>
            </ul>
            {gate.allowed && (
              <p className="sr-only">
                Write mode is on. Saving changes alters the connected knowledge base. Edits,
                archives and links are sent to the connected instance.
              </p>
            )}
            {!gate.serverAllows && capabilities.status === 'ready' && (
              <p className="mt-2 text-[10px] leading-relaxed text-sidebar-muted">
                Read-only preview. Nothing is written.
              </p>
            )}
            {capabilities.status === 'unknown' && (
              <button type="button" className="btn-compact mt-2" onClick={onRetryCapabilities}>
                Retry discovery
              </button>
            )}
          </div>
        )}
      </div>
    </aside>
  )
}
