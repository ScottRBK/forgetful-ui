import { listProjects } from '../api/client'
import type { ProjectRecord } from '../api/types'
import { collectResourcePages } from '../lib/resourcePages'
import { useApiData } from './useApiData'

type ProjectOptionsResult = { projects: ProjectRecord[]; total: number }

interface InFlightOptions {
  promise: Promise<ProjectOptionsResult>
  controller: AbortController
  consumers: Set<object>
}

// One shared in-flight collection: StrictMode's double effect (and any
// second simultaneous consumer) joins the same page walk instead of
// issuing a duplicate set of page requests. Cancellation is refcounted:
// the walk aborts only when its last consumer's signal aborts, deferred
// a microtask so a StrictMode cleanup/remount pair (which re-registers
// synchronously) rejoins instead of aborting. The slot frees itself when
// the walk settles, so a retry always walks again from zero.
let inFlight: InFlightOptions | null = null

function loadProjectOptions(signal: AbortSignal): Promise<ProjectOptionsResult> {
  if (inFlight === null) {
    const controller = new AbortController()
    const walk = collectResourcePages<ProjectRecord>(async (limit, offset, pageSignal) => {
      const page = await listProjects({ status: null, repoName: null, limit, offset }, pageSignal)
      return {
        items: page.projects,
        total: page.total,
        limit: page.limit,
        offset: page.offset,
      }
    }, controller.signal)
    const entry: InFlightOptions = {
      promise: walk.then((result) => ({ projects: result.items, total: result.total })),
      controller,
      consumers: new Set(),
    }
    inFlight = entry
    entry.promise.then(
      () => {
        if (inFlight === entry) inFlight = null
      },
      () => {
        if (inFlight === entry) inFlight = null
      },
    )
  }
  const entry = inFlight
  const consumer = {}
  entry.consumers.add(consumer)
  const release = () => {
    entry.consumers.delete(consumer)
    queueMicrotask(() => {
      if (entry.consumers.size === 0) {
        entry.controller.abort()
        if (inFlight === entry) inFlight = null
      }
    })
  }
  if (signal.aborted) release()
  else signal.addEventListener('abort', release, { once: true })
  return entry.promise
}

export function useProjectOptions(enabled = true) {
  return useApiData('project-options', (signal) => loadProjectOptions(signal), enabled)
}
