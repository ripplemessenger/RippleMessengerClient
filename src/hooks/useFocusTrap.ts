import { useEffect } from 'react'
import type { RefObject } from 'react'

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'

/**
 * Trap keyboard focus within a dialog.
 *
 * On mount, moves focus to `initialFocusRef` (or the first focusable element
 * inside the container if not provided), and keeps Tab / Shift+Tab cycling
 * inside the dialog so focus never escapes to the background.
 *
 * @param containerRef ref to the dialog root that wraps the focusable elements
 * @param initialFocusRef element to focus first (defaults to first focusable)
 */
export function useFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  initialFocusRef?: RefObject<HTMLElement | null>
): void {
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    // querySelector returns Element, but FOCUSABLE only matches interactive
    // controls, which all expose focus(); `disabled` exists on the form
    // controls in that set (links simply read undefined, which is falsy).
    const target: HTMLElement | undefined =
      initialFocusRef?.current || (container.querySelector(FOCUSABLE) as HTMLElement | null) || undefined
    target?.focus()

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      const nodes = Array.from(container.querySelectorAll(FOCUSABLE))
        .filter((el) => !(el as HTMLElement & { disabled?: boolean }).disabled)
        .map((el) => el as HTMLElement)
      if (nodes.length === 0) return
      const first = nodes[0]
      const last = nodes.at(-1)
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last?.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first?.focus()
      }
    }
    container.addEventListener('keydown', onKey)
    return () => container.removeEventListener('keydown', onKey)
  }, [containerRef, initialFocusRef])
}
