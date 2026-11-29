import { useEffect } from 'react'

/**
 * Hook to trigger a callback when Escape key is pressed.
 * @param onEscape Callback to fire on Escape, or null to skip
 */
export function useEscapeKey(onEscape: (() => void) | null): void {
  useEffect(() => {
    if (!onEscape) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onEscape()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onEscape])
}
