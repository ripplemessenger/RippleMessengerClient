import { useCallback, useState } from 'react'
import Logger from '../lib/Logger'

/**
 * localStorage-backed string state hook.
 *
 * Deliberately string-only: `localStorage` stores strings, so a generic `T`
 * would need serialization to round-trip safely. All current callers hold
 * strings (Seed, Address, TmpBulletin); widen this behind a JSON serializer
 * if a non-string value is ever needed.
 *
 * @param key Storage key
 * @param initialValue Value to use when the key is absent
 */
export function useLocalStorage(key: string, initialValue: string): [string, (value: string) => void] {
  const [storedValue, setStoredValue] = useState<string>(() => {
    try {
      const item = localStorage.getItem(key)
      return item ?? initialValue
    } catch {
      return initialValue
    }
  })

  const setValue = useCallback(
    (value: string) => {
      try {
        setStoredValue(value)
        localStorage.setItem(key, value)
      } catch (error) {
        Logger.error('write LocalStorage failed', error)
      }
    },
    [key]
  )

  return [storedValue, setValue]
}
