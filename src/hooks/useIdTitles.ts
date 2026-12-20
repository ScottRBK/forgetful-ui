import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  cachedIdTitles,
  type IdTitleKind,
  idTitleCacheVersion,
  resolveIdTitles,
  subscribeIdTitleCache,
} from '../lib/idTitles'

/**
 * Titles for a visible set of ids resolve in one batched request per
 * record type; nothing is cached between mounts. When the
 * server has no resolve endpoint the result stays empty and callers render
 * the ids they already had.
 */
export function useIdTitles(
  kind: IdTitleKind,
  ids: readonly number[],
  enabled = true,
): ReadonlyMap<number, string> {
  const [titles, setTitles] = useState<ReadonlyMap<number, string>>(() => cachedIdTitles(kind, ids))
  const cacheVersion = useSyncExternalStore(
    subscribeIdTitleCache,
    idTitleCacheVersion,
    idTitleCacheVersion,
  )
  const idsKey = ids.join(',')

  useEffect(() => {
    // A cache clear (explicit refresh or post-write refetch) re-resolves
    // even when the id set is unchanged.
    void cacheVersion
    if (!enabled) return
    let active = true
    const requested = idsKey === '' ? [] : idsKey.split(',').map(Number)
    setTitles(cachedIdTitles(kind, requested))
    resolveIdTitles(kind, requested).then((resolved) => {
      if (active) setTitles(resolved)
    })
    return () => {
      active = false
    }
  }, [kind, idsKey, enabled, cacheVersion])

  return titles
}
