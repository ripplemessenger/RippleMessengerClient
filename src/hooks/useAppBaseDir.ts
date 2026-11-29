import { useSelector } from 'react-redux'
import type { RootState } from '../store/rootState'

/** Absolute path of the app data directory, or null before it is resolved. */
export function useAppBaseDir(): string | null {
  return useSelector((state: RootState) => state.Common.AppBaseDir)
}
