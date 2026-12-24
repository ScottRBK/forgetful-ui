import {
  ApiError,
  resolveCodeArtifactTitles,
  resolveDocumentTitles,
  resolveFileTitles,
  resolveMemoryTitles,
  resolveTaskTitles,
} from '../api/client'

export type IdTitleKind = 'memory' | 'task' | 'document' | 'file' | 'codeArtifact'

type TitleEntryResolver = (ids: number[]) => Promise<{ id: number; title: string }[]>

// The server contract resolves titles for all five kinds. Against an older
// server a kind degrades to plain ids through the unavailable-endpoint path
// in flushQueue: it returns 400 or 404 on the new resolve paths, the kind is
// marked unavailable for the session, and callers fall back to the ids they
// already had instead of retrying on every screen change. Fetching full
// records to label ids would repair missing server data on the client and
// is not an option.
const TITLE_RESOLVERS: Record<IdTitleKind, TitleEntryResolver> = {
  memory: async (ids) => (await resolveMemoryTitles(ids)).memories,
  task: async (ids) => (await resolveTaskTitles(ids)).tasks,
  document: async (ids) => (await resolveDocumentTitles(ids)).documents,
  file: async (ids) => (await resolveFileTitles(ids)).files,
  codeArtifact: async (ids) => (await resolveCodeArtifactTitles(ids)).code_artifacts,
}

// The server accepts at most 100 ids per resolve request.
const MAX_IDS_PER_REQUEST = 100

// Ids are int4 on the server. Anything above the bound can never name a
// record, and sending it would fail the whole resolve request, so it is
// filtered out client-side with the other unusable ids.
const MAX_ID = 2147483647

// Statuses that mean this session will not get titles from that endpoint:
// an older server parses the literal 'resolve' path segment as an id and
// rejects it, and an anonymous browser gains no credentials by retrying.
const UNAVAILABLE_STATUSES = new Set([400, 401, 403, 404, 405])

interface Deferred {
  promise: Promise<ReadonlyMap<number, string>>
  resolve: (titles: ReadonlyMap<number, string>) => void
}

// No session cache: titles are de-duplicated only while a request is in
// flight, so a remount always re-resolves. Mounted hooks re-resolve when
// the cache is explicitly cleared (explicit refreshes and post-write
// refetches), via the subscription below. One pending entry per id covers both
// queued-but-unsent ids and ids in a request already in flight, so
// concurrent askers join the same work.
const pending: Record<IdTitleKind, Map<number, Deferred>> = {
  memory: new Map(),
  task: new Map(),
  document: new Map(),
  file: new Map(),
  codeArtifact: new Map(),
}

const queued: Record<IdTitleKind, Set<number>> = {
  memory: new Set(),
  task: new Set(),
  document: new Set(),
  file: new Set(),
  codeArtifact: new Set(),
}

const scheduled: Record<IdTitleKind, boolean> = {
  memory: false,
  task: false,
  document: false,
  file: false,
  codeArtifact: false,
}

const unavailable: Record<IdTitleKind, boolean> = {
  memory: false,
  task: false,
  document: false,
  file: false,
  codeArtifact: false,
}

let cacheVersion = 0
const cacheListeners = new Set<() => void>()

/** Subscribes to cache clears so mounted title hooks re-resolve afterwards. */
export function subscribeIdTitleCache(listener: () => void): () => void {
  cacheListeners.add(listener)
  return () => {
    cacheListeners.delete(listener)
  }
}

export function idTitleCacheVersion(): number {
  return cacheVersion
}

export function clearIdTitleCache(): void {
  for (const kind of ['memory', 'task', 'document', 'file', 'codeArtifact'] as const) {
    for (const entry of pending[kind].values()) entry.resolve(new Map())
    pending[kind].clear()
    queued[kind].clear()
    scheduled[kind] = false
    unavailable[kind] = false
  }
  cacheVersion += 1
  for (const listener of cacheListeners) listener()
}

function usableIds(ids: readonly number[]): number[] {
  const seen = new Set<number>()
  const unique: number[] = []
  for (const id of ids) {
    if (!Number.isSafeInteger(id) || id <= 0 || id > MAX_ID || seen.has(id)) continue
    seen.add(id)
    unique.push(id)
  }
  return unique
}

/**
 * Titles already resolved in this session. There is no session cache, so
 * this is always empty; it remains as the synchronous read the hook uses
 * for its first render before resolution lands.
 */
export function cachedIdTitles(
  kind: IdTitleKind,
  ids: readonly number[],
): ReadonlyMap<number, string> {
  void kind
  void ids
  return new Map()
}

async function fetchTitles(
  kind: IdTitleKind,
  ids: number[],
): Promise<{ id: number; title: string }[]> {
  return TITLE_RESOLVERS[kind](ids)
}

function flushQueue(kind: IdTitleKind): void {
  scheduled[kind] = false
  const ids = [...queued[kind]]
  queued[kind].clear()

  for (let start = 0; start < ids.length; start += MAX_IDS_PER_REQUEST) {
    const chunk = ids.slice(start, start + MAX_IDS_PER_REQUEST)
    // Capture the pending entries this request answers. A cache clear
    // resolves and forgets them, and a re-resolve creates fresh entries for
    // the same ids; looking entries up again at completion would let this
    // fetch resolve a newer generation's entry with its older titles.
    const chunkEntries = chunk.map((id) => pending[kind].get(id))
    void (async () => {
      const found = new Map<number, string>()
      try {
        const entries = await fetchTitles(kind, chunk)
        for (const entry of entries) {
          if (Number.isSafeInteger(entry.id) && typeof entry.title === 'string') {
            found.set(entry.id, entry.title)
          }
        }
      } catch (error) {
        if (error instanceof ApiError && UNAVAILABLE_STATUSES.has(error.status)) {
          unavailable[kind] = true
        }
      } finally {
        for (let index = 0; index < chunk.length; index += 1) {
          const id = chunk[index] as number
          const entry = chunkEntries[index]
          if (entry !== undefined && pending[kind].get(id) === entry) {
            pending[kind].delete(id)
            entry.resolve(found.has(id) ? new Map([[id, found.get(id) as string]]) : new Map())
          }
        }
      }
    })()
  }
}

/**
 * Resolve ids to titles with one batched request per 100 ids per record
 * type, de-duplicated only while a request is in flight. Asks made in the
 * same turn are collected and sent together. This never rejects: a server
 * without the resolve endpoints, or any other failure, resolves to whatever
 * could be resolved, and callers fall back to rendering ids.
 */
export async function resolveIdTitles(
  kind: IdTitleKind,
  ids: readonly number[],
): Promise<ReadonlyMap<number, string>> {
  const unique = usableIds(ids)
  if (unique.length === 0 || unavailable[kind]) return new Map()

  const waiting: Promise<ReadonlyMap<number, string>>[] = []
  let added = false

  for (const id of unique) {
    let entry = pending[kind].get(id)
    if (!entry) {
      let resolveEntry!: (titles: ReadonlyMap<number, string>) => void
      const promise = new Promise<ReadonlyMap<number, string>>((resolvePromise) => {
        resolveEntry = resolvePromise
      })
      entry = { promise, resolve: resolveEntry }
      pending[kind].set(id, entry)
      queued[kind].add(id)
      added = true
    }
    waiting.push(entry.promise)
  }

  if (added && !scheduled[kind]) {
    scheduled[kind] = true
    queueMicrotask(() => flushQueue(kind))
  }

  const parts = await Promise.all(waiting)
  const titles = new Map<number, string>()
  for (const part of parts) {
    for (const [id, title] of part) titles.set(id, title)
  }
  return titles
}
