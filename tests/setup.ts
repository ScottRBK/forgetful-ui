import { clearGraphDataCaches } from '../src/screens/graph/data'
import { resetCompactSupportProbe } from '../src/screens/graph/load'
import '@testing-library/jest-dom/vitest'
import { configure } from '@testing-library/dom'
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach } from 'vitest'

// CI's Nix sandbox runs the whole suite under heavier contention
// than a dev machine; the default 1s async-util timeout is short
// for a focused view's fetch-then-render chain there. 5s keeps
// the assertions honest without masking genuinely stuck renders.
configure({ asyncUtilTimeout: 5000 })

beforeEach(async () => {
  clearGraphDataCaches()
  resetCompactSupportProbe()
  // Dynamic: a static shell import here would load the real
  // useIdTitles hook before per-file vi.mock factories register.
  await import('../src/screens/graph/shell').then((m) => m.resetBareIdProbeCache())
  if (typeof window !== 'undefined') window.localStorage.removeItem('forgetful-ui.graph-prefs')
  if (typeof window !== 'undefined') window.history.replaceState(null, '', '/#/memories')
})

afterEach(() => {
  if (typeof window !== 'undefined') {
    cleanup()
    window.history.replaceState(null, '', '/')
  }
})
