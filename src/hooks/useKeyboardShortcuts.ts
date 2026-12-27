import { useEffect } from 'react'
import { detailEscapeHref, graphRouteHref, navigate, parseRoute } from '../router'

export const FORGETFUL_CLEAR_GRAPH_SELECTION = 'forgetful:clear-graph-selection'

export interface KeyboardShortcutHandlers {
  onEscape?: () => void
}

function isEditableElement(element: Element | null): boolean {
  if (!element) return false
  const tag = element.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (element instanceof HTMLElement && element.isContentEditable) return true
  return element.closest('[contenteditable="true"]') !== null
}

function isContentEditableTrue(element: Element | null): boolean {
  if (!element) return false
  if (element instanceof HTMLElement && element.isContentEditable) return true
  return element.closest('[contenteditable="true"]') !== null
}

function schedulePrimarySearchFocus(): void {
  const focusBefore = document.activeElement
  let attempts = 0
  const tryFocus = (): void => {
    if (
      focusBefore !== document.activeElement &&
      document.activeElement !== null &&
      document.activeElement !== document.body
    ) {
      return
    }
    const input = document.querySelector<HTMLInputElement>('[data-shortcut-search]')
    if (input) {
      input.focus()
      input.select()
      return
    }
    attempts += 1
    if (attempts < 20) window.setTimeout(() => window.requestAnimationFrame(tryFocus), 50)
  }
  window.requestAnimationFrame(() => window.requestAnimationFrame(tryFocus))
}

export function focusPrimarySearch(): void {
  const route = parseRoute(window.location.hash)
  if (route.kind === 'memories') {
    const escapeHref = detailEscapeHref(route)
    if (escapeHref !== null) {
      navigate(escapeHref)
    }
    schedulePrimarySearchFocus()
    return
  }
  if (route.kind === 'graph') {
    if (route.browser !== 'memories') {
      navigate(graphRouteHref(route, { browser: 'memories' }))
    }
  } else {
    navigate('#/graph?browser=memories')
  }
  // The memories browser may be unmounted behind the detail surface
  // even when the address already names it; the shell opens it.
  window.dispatchEvent(new CustomEvent('forgetful-ui:focus-search'))
  schedulePrimarySearchFocus()
}

export function useGraphInspectorClear(clearSelection: () => void): void {
  useEffect(() => {
    const handler = (): void => clearSelection()
    window.addEventListener(FORGETFUL_CLEAR_GRAPH_SELECTION, handler)
    return () => window.removeEventListener(FORGETFUL_CLEAR_GRAPH_SELECTION, handler)
  }, [clearSelection])
}

export function useKeyboardShortcuts(handlers: KeyboardShortcutHandlers, enabled = true): void {
  useEffect(() => {
    if (!enabled) return

    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target instanceof Element ? event.target : null

      if (event.key === 'Escape') {
        if (event.defaultPrevented || event.repeat || event.isComposing) return
        if (isContentEditableTrue(target)) {
          if (target instanceof HTMLElement) target.blur()
          return
        }
        if (target?.tagName === 'SELECT') return
        if (isEditableElement(target) && target instanceof HTMLElement) {
          target.blur()
          return
        }
        handlers.onEscape?.()
        return
      }

      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || event.isComposing)
        return
      if (isEditableElement(target)) return
      if (event.defaultPrevented) return

      event.preventDefault()
      focusPrimarySearch()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [enabled, handlers.onEscape])
}
