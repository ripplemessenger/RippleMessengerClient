import { useEffect, useRef } from 'react'
import { useDispatch, useSelector } from 'react-redux'

import { selectUserAddress } from '../selectors'
import type { RootState } from '../store/rootState'

/**
 * Load a bulletin list when authenticated and connected.
 *
 * Dispatches once on initial mount (when connected), and again whenever the
 * guard or connection status changes. The effect is intentionally designed to
 * re-fire only on meaningful state transitions, not every render.
 *
 * @param actionType Redux action type string (e.g. 'LoadFollowBulletin').
 *   Must be a module-level constant, not an inline literal.
 * @param payload Dispatch payload; defaults to `{ page: 1 }`. Pass a stable
 *   reference or a module-level constant to avoid unnecessary re-dispatches.
 * @param guard Dispatch guard value:
 *   - `undefined` (default): no extra guard, fires whenever connected.
 *   - `null`: gates on `User.Address` being non-null.
 *   - any other value: used as the dependency-tracked guard directly.
 * @param extraDeps Additional stable dependencies for the effect.
 */
export function useBulletinLoad(
  actionType: string,
  payload?: Record<string, unknown>,
  guard?: unknown,
  extraDeps: unknown[] = []
): void {
  const dispatch = useDispatch()
  const Address = useSelector(selectUserAddress)
  const MessengerConnStatus = useSelector((s: RootState) => s.Messenger.MessengerConnStatus)

  // Stabilize payload reference so inline objects don't cause every-render re-dispatch.
  const payloadRef = useRef(payload ?? { page: 1 })
  if (payload !== payloadRef.current) {
    payloadRef.current = payload ?? { page: 1 }
  }

  useEffect(() => {
    if (MessengerConnStatus && (guard === undefined || guard !== null)) {
      dispatch({ type: actionType, payload: payloadRef.current })
    }
  }, [dispatch, MessengerConnStatus, guard ?? Address, actionType, payloadRef, ...extraDeps])
}
