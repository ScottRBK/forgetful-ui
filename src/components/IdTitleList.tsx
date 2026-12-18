import { useState } from 'react'
import { useIdTitles } from '../hooks/useIdTitles'
import type { IdTitleKind } from '../lib/idTitles'

const MAX_VISIBLE = 8

/**
 * Renders relation ids as chips labelled with titles where the server
 * resolved them, linking to the record when `hrefForId` provides a route.
 * A resolved title with no route renders the title in a quiet chip; an id
 * the server did not resolve renders the number in the same chip, so the
 * field keeps its shape when resolution fails.
 * Beyond eight ids only the first eight show until expanded.
 */
export default function IdTitleList({
  kind,
  ids,
  hrefForId,
  emptyLabel = 'None',
  resolveTitles = true,
}: {
  kind: IdTitleKind
  ids: readonly number[]
  hrefForId?: (id: number) => string | null
  emptyLabel?: string
  resolveTitles?: boolean
}) {
  const titles = useIdTitles(kind, ids, resolveTitles)
  const [expanded, setExpanded] = useState(false)

  if (ids.length === 0) return <>{emptyLabel}</>

  // Ids may repeat in a relation list, so the key carries the occurrence
  // count for that id rather than the array position.
  const occurrences = new Map<number, number>()
  const items = ids.map((id) => {
    const occurrence = occurrences.get(id) ?? 0
    occurrences.set(id, occurrence + 1)
    return { id, occurrence }
  })

  const hiddenCount = items.length - MAX_VISIBLE
  const visibleItems = expanded ? items : items.slice(0, MAX_VISIBLE)

  return (
    <ul className="flex flex-wrap gap-1.5">
      {visibleItems.map(({ id, occurrence }) => {
        const title = titles.get(id)
        const href = title !== undefined ? hrefForId?.(id) : null
        return (
          <li key={`${id}-${occurrence}`} className="min-w-0">
            {title === undefined ? (
              <span className="chip inline-block break-words bg-canvas text-muted">{id}</span>
            ) : href ? (
              <a
                href={href}
                title={title}
                className="chip inline-block break-words bg-teal-soft text-teal-ink hover:underline"
              >
                {title}{' '}
                <span aria-hidden="true" className="opacity-70">
                  #{id}
                </span>
              </a>
            ) : (
              <span title={title} className="chip inline-block break-words bg-canvas text-muted">
                {title}{' '}
                <span aria-hidden="true" className="opacity-70">
                  #{id}
                </span>
              </span>
            )}
          </li>
        )
      })}
      {hiddenCount > 0 ? (
        <li className="min-w-0">
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((value) => !value)}
            className="text-[11px] text-muted hover:underline"
          >
            {expanded ? 'Show less' : `+${hiddenCount} more`}
          </button>
        </li>
      ) : null}
    </ul>
  )
}
