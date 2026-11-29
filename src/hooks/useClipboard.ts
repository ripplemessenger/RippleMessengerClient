import { useCallback } from 'react'

/**
 * Hook to copy text to clipboard with a success callback.
 * @param onSuccess Callback invoked with the message on successful copy
 * @returns Copy function that takes the text (and an optional message)
 */
export function useClipboard(onSuccess?: (message: string) => void): (text: string, message?: string) => Promise<void> {
  return useCallback(
    async (text: string, message = 'Copied!') => {
      try {
        await navigator.clipboard.writeText(text)
        if (onSuccess) onSuccess(message)
      } catch {
        // Copy failed silently
      }
    },
    [onSuccess]
  )
}
