import { clearGraphDataCaches } from '../src/screens/graph/data'
import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach } from 'vitest'

beforeEach(() => {
  clearGraphDataCaches()
  if (typeof window !== 'undefined') window.localStorage.removeItem('forgetful-ui.graph-prefs')
  if (typeof window !== 'undefined') window.history.replaceState(null, '', '/#/memories')
})

afterEach(() => {
  if (typeof window !== 'undefined') {
    cleanup()
    window.history.replaceState(null, '', '/')
  }
})
