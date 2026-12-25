import { useCallback, useEffect, useState } from 'react'
import { WRITE_DISABLED_EVENT } from './api/client'
import { Sidebar } from './components/Sidebar'
import { Topbar } from './components/Topbar'
import { featureState, useCapabilities } from './hooks/useCapabilities'
import type { ConnectionState } from './hooks/useConnection'
import { useConnection } from './hooks/useConnection'
import { FORGETFUL_CLEAR_GRAPH_SELECTION, useKeyboardShortcuts } from './hooks/useKeyboardShortcuts'
import {
  type GraphRoute,
  graphRouteHref,
  navigate,
  pushNavigate,
  replaceNavigate,
  useHashRoute,
} from './router'

import GraphScreen from './screens/GraphScreen'

function screenDetails(route: ReturnType<typeof useHashRoute>): {
  title: string
  subtitle: string
} {
  if (route.kind === 'graph') {
    // One label names the view. The focused neighbourhood's record name
    // already lives in the shell toolbar heading and the inspector.
    return { title: 'Graph', subtitle: '' }
  }
  return { title: 'Not found', subtitle: 'Unknown screen' }
}

function AuthRequiredPanel() {
  return (
    <div className="p-4 sm:p-6">
      <div className="max-w-xl rounded-md border border-copper/25 bg-copper-soft/60 p-5">
        <p className="text-[14px] font-semibold text-copper">Sign-in required</p>
        <p className="mt-2 text-[12px] leading-relaxed text-ink-soft">
          This Forgetful instance reports that authentication is enabled. This read-only prototype
          has no sign-in flow, so it stopped loading records instead of bypassing the server.
        </p>
        <p className="mt-2 text-[11px] leading-relaxed text-muted">
          Authenticated instances are not supported in this read-only prototype.
        </p>
      </div>
    </div>
  )
}

function AccessBlockedPanel({ reason }: { reason: 'authentication' | 'access' }) {
  const authentication = reason === 'authentication'
  return (
    <div className="p-4 sm:p-6">
      <div className="max-w-xl rounded-md border border-copper/25 bg-copper-soft/60 p-5">
        <h2 className="text-[14px] font-semibold text-copper">
          {authentication ? 'Authentication unavailable' : 'Access denied'}
        </h2>
        <p className="mt-2 text-[12px] leading-relaxed text-ink-soft">
          {authentication
            ? 'This instance did not accept the anonymous session. This read-only prototype ' +
              'does not support sign-in, so it stopped loading records.'
            : 'The instance refused this request. This read-only prototype cannot add ' +
              'credentials or permissions, so it stopped loading records.'}
        </p>
      </div>
    </div>
  )
}

function UnknownPanel() {
  return (
    <div className="p-4 sm:p-6">
      <div className="max-w-xl rounded-md border border-line bg-panel p-5">
        <p className="text-[14px] font-semibold text-ink">Screen not found</p>
        <p className="mt-2 text-[12px] text-muted">This address does not match a screen.</p>
        <a href="#/graph" className="mt-4 inline-block text-[12px] font-medium text-teal">
          Go to graph
        </a>
      </div>
    </div>
  )
}

function GraphScreenFallback() {
  // The graph paints its dark board immediately, before the lazy
  // chunk and before any data: no light flash on the graph route.
  return (
    <div aria-busy="true" className="h-full w-full bg-[#0c1722]">
      <span className="sr-only">Loading graph…</span>
    </div>
  )
}

function CheckingPanel() {
  return (
    <div className="p-4 sm:p-5" aria-busy="true">
      <div className="max-w-lg rounded-md border border-line bg-panel px-4 py-5">
        <p className="text-[12px] font-medium text-ink">Checking backend connection…</p>
        <p className="mt-1 text-[11px] text-muted">
          Records load after the instance health and authentication state are known.
        </p>
      </div>
    </div>
  )
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
  )
  const toggleTheme = useCallback(() => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    try {
      window.localStorage.setItem('forgetful-ui.theme', next)
    } catch {
      // A blocked store keeps the toggle for this load only.
    }
    setTheme(next)
  }, [])
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onSystemChange = (): void => {
      try {
        if (window.localStorage.getItem('forgetful-ui.theme') !== null) return
      } catch {
        return
      }
      const next = media.matches ? 'dark' : 'light'
      document.documentElement.dataset.theme = next
      setTheme(next)
    }
    media.addEventListener('change', onSystemChange)
    return () => media.removeEventListener('change', onSystemChange)
  }, [])
  const route = useHashRoute()
  const [railSide, setRailSide] = useState<'left' | 'right'>(() => {
    try {
      return window.localStorage.getItem('forgetful-ui.rail-side') === 'right' ? 'right' : 'left'
    } catch {
      return 'left'
    }
  })
  const toggleRailSide = useCallback(() => {
    setRailSide((current) => {
      const next = current === 'left' ? 'right' : 'left'
      try {
        window.localStorage.setItem('forgetful-ui.rail-side', next)
      } catch {
        // A blocked store keeps the pin for this load only.
      }
      return next
    })
  }, [])
  const connection: ConnectionState = useConnection()
  // Discovery is instance-wide: the banner, the header toggle and the sidebar
  // read the same ceiling on every screen. Gating the fetch by route dropped
  // the write indicator on Projects, Documents, Code, Entities and Timeline,
  // then brought it back on Memories with no user action.
  const capabilityConnection =
    connection.status !== 'auth-required' && connection.status !== 'access-blocked'
  const capabilities = useCapabilities(capabilityConnection)
  // Fail closed: only an explicit true in discovery lets write controls appear.
  // The discovery key is rest_writes, not writes: the document describes the
  // whole instance and the flag gates REST only.
  // A refused write latches the gate closed for the session: while the
  // instance disables REST writes, every screen stays read-only instead of
  // replacing the app with an access error and losing the draft.
  const [writesDisabled, setWritesDisabled] = useState(false)
  useEffect(() => {
    const onWritesDisabled = (): void => setWritesDisabled(true)
    window.addEventListener(WRITE_DISABLED_EVENT, onWritesDisabled)
    return () => window.removeEventListener(WRITE_DISABLED_EVENT, onWritesDisabled)
  }, [])
  const writesAdvertised =
    featureState(capabilities.state, 'restWrites') === 'enabled' && !writesDisabled
  // Every legacy address resolves to graph state in parseRoute, so the
  // graph below is the only screen this app renders.
  const graphRoute: GraphRoute | null = route.kind === 'graph' ? route : null
  const details = screenDetails(route)
  useEffect(() => {
    document.title = `${details.title} · Forgetful`
  }, [details.title])

  useEffect(() => {
    // The graph is the entry point: a bare address lands there.
    const hash = window.location.hash
    if (hash === '' || hash === '#' || hash === '#/') {
      replaceNavigate('#/graph')
    }
  }, [])

  const shortcutsEnabled = connection.status === 'online'

  const handleEscape = useCallback(() => {
    // The graph shell's capture handler runs stepwise escapes (task to
    // plan, panels) first and stops propagation when it handles one;
    // clearing the selection is the last step.
    if (graphRoute !== null) {
      window.dispatchEvent(new CustomEvent(FORGETFUL_CLEAR_GRAPH_SELECTION))
    }
  }, [graphRoute])

  useKeyboardShortcuts({ onEscape: handleEscape }, shortcutsEnabled)

  // The graph view is canvas-first: no header strip, and the canvas
  // fills every pixel between the rail and the window edge, top to
  // bottom. Other screens keep the topbar and a scrolling main.
  const isGraph = graphRoute !== null
  const sidebar = (
    <Sidebar
      route={route}
      capabilities={capabilities.state}
      liveUpdates={graphRoute?.liveParam ?? true}
      onToggleLiveUpdates={() => {
        const next = !(graphRoute?.liveParam ?? true)
        if (graphRoute !== null) {
          pushNavigate(graphRouteHref(graphRoute, { liveParam: next ? null : false }))
        } else {
          pushNavigate(next ? '#/graph' : '#/graph?live=0')
        }
      }}
      onRetryCapabilities={capabilities.retry}
      writesAdvertised={writesAdvertised}
      sessionsEnabled={featureState(capabilities.state, 'sessions') === 'enabled'}
      railSide={railSide}
      onToggleRailSide={toggleRailSide}
      onToggleType={(type) => {
        if (graphRoute !== null) {
          window.dispatchEvent(new CustomEvent('forgetful-ui:toggle-type', { detail: { type } }))
        } else {
          navigate(`#/graph?browser=${type}`)
        }
      }}
    />
  )
  return (
    <div
      className={
        isGraph
          ? 'flex h-dvh flex-col overflow-hidden bg-canvas md:flex-row'
          : 'flex min-h-dvh flex-col bg-canvas md:h-dvh md:flex-row md:overflow-hidden'
      }
    >
      {railSide === 'left' && sidebar}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col md:overflow-hidden">
        {!isGraph && <Topbar title={details.title} subtitle={details.subtitle} />}
        <main
          className={
            isGraph ? 'min-h-0 min-w-0 flex-1 overflow-hidden' : 'min-w-0 flex-1 md:overflow-y-auto'
          }
        >
          {connection.status === 'checking' ? (
            graphRoute !== null ? (
              <GraphScreenFallback />
            ) : (
              <CheckingPanel />
            )
          ) : connection.status === 'auth-required' ? (
            <AuthRequiredPanel />
          ) : connection.status === 'access-blocked' ? (
            <AccessBlockedPanel reason={connection.reason} />
          ) : graphRoute !== null ? (
            <GraphScreen
              route={graphRoute}
              railSide={railSide}
              capabilities={capabilities.state}
              retryCapabilities={capabilities.retry}
              writesAdvertised={writesAdvertised}
              connection={connection}
              theme={theme}
              onToggleTheme={toggleTheme}
            />
          ) : (
            <UnknownPanel />
          )}
        </main>
      </div>
      {railSide === 'right' && sidebar}
    </div>
  )
}
