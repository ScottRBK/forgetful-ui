import { useSyncExternalStore } from 'react'

// Write mode has two gates and this module owns both of them. The server's
// advertised capability is the ceiling; the browser preference can only lower
// it. Nothing here can turn writes on for an instance that did not offer them.
//
// The storage value records an opt-out, not an opt-in: a browser that has never
// touched the switch is "not opted out", and writes are offered there only when
// the server advertises them. A server side lock, when it exists, belongs in
// `useWriteGate` beside the ceiling rather than in a component.
const STORAGE_KEY = 'forgetful-ui.write-mode'
const CHANGE_EVENT = 'forgetful-ui:write-mode-change'
const OPTED_OUT = 'off'

// The choice is also kept for this session. When the store throws (private
// browsing, a blocked store), the in-memory copy is the only record, and
// without it turning writes off would silently do nothing.
let sessionOptedOut: boolean | null = null

/** Clears the in-memory choice. Tests use it so one case cannot opt another out. */
export function resetSessionWriteMode(): void {
  sessionOptedOut = null
}

function readOptedOut(): boolean {
  if (sessionOptedOut !== null) return sessionOptedOut
  try {
    return window.localStorage.getItem(STORAGE_KEY) === OPTED_OUT
  } catch {
    return false
  }
}

/** Records the browser's choice. Turning writes off is an opt-out for this browser. */
export function setWriteMode(enabled: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, enabled ? 'on' : OPTED_OUT)
    sessionOptedOut = null
  } catch {
    // Private browsing or a blocked store: keep the choice in memory for the
    // session since it cannot be persisted.
    sessionOptedOut = !enabled
  }
  window.dispatchEvent(new Event(CHANGE_EVENT))
}

function subscribe(callback: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, callback)
  window.addEventListener('storage', callback)
  return () => {
    window.removeEventListener(CHANGE_EVENT, callback)
    window.removeEventListener('storage', callback)
  }
}

function useOptedOut(): boolean {
  return useSyncExternalStore(subscribe, readOptedOut, () => false)
}

export interface WriteGate {
  /** True only when discovery explicitly advertises writes. Missing or failed discovery is false. */
  serverAllows: boolean
  /** True when this browser has been switched to read-only. */
  optedOut: boolean
  /** Whether write controls belong on screen: the server allows and this browser has not opted out. */
  allowed: boolean
  setAllowed: (enabled: boolean) => void
}

export function useWriteGate(serverAllows: boolean): WriteGate {
  const optedOut = useOptedOut()
  return {
    serverAllows,
    optedOut,
    allowed: serverAllows && !optedOut,
    setAllowed: setWriteMode,
  }
}

/** Whether write controls should be offered on this screen. */
export function useWriteMode(serverAllows: boolean): boolean {
  return useWriteGate(serverAllows).allowed
}
