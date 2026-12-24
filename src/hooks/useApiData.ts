import { useEffect, useRef, useState } from 'react'
import { ApiError, isAbortError } from '../api/client'
import { clearIdTitleCache } from '../lib/idTitles'

// In-flight loads shared by key: a StrictMode remount or a second
// consumer of the same key joins the pending request instead of
// dispatching a duplicate. Entries evict on settle, so retries
// and token/key changes always refetch. The shared load aborts
// when its last subscriber leaves, deferred a microtask so a
// StrictMode remount (synchronous) rejoins instead of aborting.
interface InFlightLoad {
  promise: Promise<unknown>
  controller: AbortController
  subscribers: number
  generation: number
}
const inFlightLoads = new Map<string, InFlightLoad>()

export type ApiDataState<T> =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; data: T }
  | { status: 'error'; message: string; httpStatus: number | null }

export function useApiData<T>(
  key: string,
  load: (signal: AbortSignal) => Promise<T>,
  enabled = true,
): { state: ApiDataState<T>; retry: () => void } {
  const [state, setState] = useState<ApiDataState<T>>(
    enabled ? { status: 'loading' } : { status: 'idle' },
  )
  const [token, setToken] = useState(0)
  const loadRef = useRef(load)
  loadRef.current = load

  // biome-ignore lint/correctness/useExhaustiveDependencies: key and token trigger a reload
  useEffect(() => {
    if (!enabled) {
      setState({ status: 'idle' })
      return
    }

    let active = true
    setState({ status: 'loading' })
    let entry = inFlightLoads.get(key)
    if (entry === undefined) {
      const controller = new AbortController()
      const promise = loadRef.current(controller.signal)
      entry = { promise, controller, subscribers: 0, generation: 0 }
      inFlightLoads.set(key, entry)
      const evict = () => {
        if (inFlightLoads.get(key) === entry) inFlightLoads.delete(key)
      }
      promise.then(evict, evict)
    }
    entry.subscribers += 1
    entry.generation += 1
    const shared = entry.promise
    shared
      .then((data) => {
        if (!active) return
        setState({ status: 'ready', data: data as T })
      })
      .catch((error: unknown) => {
        if (!active || isAbortError(error)) return
        setState({
          status: 'error',
          message: error instanceof Error ? error.message : 'The request failed.',
          httpStatus: error instanceof ApiError ? error.status : null,
        })
      })

    const subscribed = entry
    return () => {
      active = false
      subscribed.subscribers -= 1
      if (subscribed.subscribers <= 0) {
        const generation = subscribed.generation
        queueMicrotask(() => {
          if (
            subscribed.subscribers <= 0 &&
            subscribed.generation === generation &&
            inFlightLoads.get(key) === subscribed
          ) {
            inFlightLoads.delete(key)
            subscribed.controller.abort()
          }
        })
      }
    }
  }, [key, enabled, token])

  return {
    state,
    retry: () => {
      // Retry is the funnel for explicit refreshes and for the refetch
      // every screen triggers after a save, so a renamed record's title
      // cannot stay stale in mounted title lists.
      clearIdTitleCache()
      setToken((value) => value + 1)
    },
  }
}
