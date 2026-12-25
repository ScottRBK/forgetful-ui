import { clearGraphDataCaches } from '../src/screens/graph/data'
import { resetBareIdProbeCache } from '../src/screens/graph/shell'
import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach } from 'vitest'

beforeEach(() => {
  clearGraphDataCaches()
  resetBareIdProbeCache()
  if (typeof window !== 'undefined') window.localStorage.removeItem('forgetful-ui.graph-prefs')
  if (typeof window !== 'undefined') window.history.replaceState(null, '', '/#/memories')
})

afterEach(() => {
  if (typeof window !== 'undefined') {
    cleanup()
    window.history.replaceState(null, '', '/')
  }
})
