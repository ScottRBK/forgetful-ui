import { clearGraphDataCaches } from '../src/screens/graph/data'
import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach } from 'vitest'

beforeEach(async () => {
  clearGraphDataCaches()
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
