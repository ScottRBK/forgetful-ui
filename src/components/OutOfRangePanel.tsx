import { navigate } from '../router'
import { EmptyPanel } from './Feedback'

export function OutOfRangePanel({
  page,
  totalPages,
  itemName,
  firstHref,
  lastHref,
}: {
  page: number
  totalPages: number
  itemName: string
  firstHref: string
  lastHref: string
}) {
  return (
    <EmptyPanel title={`No ${itemName} on this page`}>
      <p>
        {page > totalPages
          ? `Page ${page} is outside the available range (1–${totalPages}).`
          : `Page ${page} returned no ${itemName}.`}
      </p>
      <p className="mt-3 flex flex-wrap items-center justify-center gap-3">
        <a
          href={firstHref}
          className="font-medium text-teal hover:underline"
          onClick={(event) => {
            if (
              firstHref.startsWith('#/graph') &&
              event.button === 0 &&
              !event.metaKey &&
              !event.ctrlKey &&
              !event.shiftKey &&
              !event.altKey
            ) {
              event.preventDefault()
              navigate(firstHref)
            }
          }}
        >
          First page
        </a>
        <a
          href={lastHref}
          className="font-medium text-teal hover:underline"
          onClick={(event) => {
            if (
              lastHref.startsWith('#/graph') &&
              event.button === 0 &&
              !event.metaKey &&
              !event.ctrlKey &&
              !event.shiftKey &&
              !event.altKey
            ) {
              event.preventDefault()
              navigate(lastHref)
            }
          }}
        >
          Last page ({totalPages})
        </a>
      </p>
    </EmptyPanel>
  )
}
