import { useSelector } from 'react-redux'
import type { CommonState, RootState } from '../store/rootState'

/** Active confirm dialog, or null. */
export function useConfirmPopup(): CommonState['ConfirmPopup'] {
  return useSelector((state: RootState) => state.Common.ConfirmPopup)
}
