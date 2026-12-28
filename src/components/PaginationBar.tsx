import { pageItems } from '../lib/pagination'
import { navigate } from '../router'
import { ArrowLeftIcon, ArrowRightIcon } from './Icons'

interface PaginationBarProps {
  page: number
  totalPages: number
  total: number
  limit: number
  received: number
  label: string
  hrefForPage: (page: number) => string
}

/** Graph page links route through navigate() so preserved graph
 *  params (types/hidden/budget) ride along and paging replaces
 *  the current entry instead of pushing per page. */
function pageLinkProps(href: string): { href: string; onClick?: (e: React.MouseEvent) => void } {
  if (!href.startsWith('#/graph')) return { href }
  return {
    href,
    onClick: (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)
        return
      event.preventDefault()
      navigate(href)
    },
  }
}

export function PaginationBar({
  page,
  totalPages,
  total,
  limit,
  received,
  label,
  hrefForPage,
}: PaginationBarProps) {
  const pages = pageItems(page, totalPages)
  const start = total === 0 || received === 0 ? 0 : (page - 1) * limit + 1
  const end = total === 0 || received === 0 ? 0 : Math.min(start + received - 1, total)
  return (
    <div className="pagination-bar">
      <div className="min-w-0">
        <p className="text-[11px] text-muted">
          Page {page} of {totalPages}
        </p>
        <p className="text-[10px] text-muted">
          Showing {start}–{end} of {total}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <nav aria-label={`${label} pages`} className="page-nav">
          {pages.map((item, index) => {
            const previous = pages[index - 1]
            return item === 'gap' ? (
              <span
                key={`${label}-gap-after-${String(previous)}`}
                className="page-gap"
                aria-hidden="true"
              >
                …
              </span>
            ) : item === page ? (
              <span key={item} className="page-current" aria-current="page">
                {item}
              </span>
            ) : (
              <a
                key={item}
                href={hrefForPage(item)}
                onClick={pageLinkProps(hrefForPage(item)).onClick}
                aria-label={`Page ${item}`}
                className="page-link"
              >
                {item}
              </a>
            )
          })}
        </nav>
        <div className="flex items-center gap-1.5">
          {page > 1 ? (
            <a {...pageLinkProps(hrefForPage(page - 1))} className="btn-compact">
              <ArrowLeftIcon className="h-3 w-3" />
              Previous
            </a>
          ) : (
            <span className="btn-disabled">
              <ArrowLeftIcon className="h-3 w-3" />
              Previous
            </span>
          )}
          {page < totalPages ? (
            <a
              href={hrefForPage(page + 1)}
              onClick={pageLinkProps(hrefForPage(page + 1)).onClick}
              aria-label="Next page"
              className="btn-compact"
            >
              Next
              <ArrowRightIcon className="h-3 w-3" />
            </a>
          ) : (
            <span className="btn-disabled">
              Next
              <ArrowRightIcon className="h-3 w-3" />
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
