import { memo, useCallback, useRef } from 'react'
import { useDispatch } from 'react-redux'
import { IoWarningOutline } from 'react-icons/io5'
import { setConfirmPopup } from '../store/slices/CommonSlice'
import { useConfirmPopup } from '../hooks/useConfirmPopup'
import { useEscapeKey } from '../hooks/useEscapeKey'
import { useFocusTrap } from '../hooks/useFocusTrap'

const ConfirmDiv = () => {
  const dispatch = useDispatch()
  const ConfirmPopup = useConfirmPopup()
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const cancelRef = useRef<HTMLButtonElement | null>(null)

  useEscapeKey(useCallback(() => dispatch(setConfirmPopup(null)), [dispatch]))
  useFocusTrap(dialogRef, cancelRef)

  const confirm = () => {
    if (!ConfirmPopup) return
    dispatch(setConfirmPopup({ ...ConfirmPopup, Result: true }))
  }

  return (
    <div className={`modal-overlay`} role="dialog" aria-modal="true">
      <div ref={dialogRef} className="w-full max-w-md mx-auto">
        <div className="modal-content-wrapper">
          <div className="flex items-center gap-3 mb-4">
            <IoWarningOutline className="text-2xl text-primary dark:text-dark-primary" />
            <h3 className="text-lg font-semibold text-text-primary dark:text-dark-text-primary">Confirm Action</h3>
          </div>
          {ConfirmPopup && (
            <p className="mb-6 text-text-secondary dark:text-dark-text-secondary">
              {ConfirmPopup.Message || ConfirmPopup.Content || 'Are you sure?'}
            </p>
          )}
          <div className="flex justify-end gap-3">
            <button
              ref={cancelRef}
              onClick={() => dispatch(setConfirmPopup(null))}
              className="btn-md bg-surface-alt/80 dark:bg-dark-surface-alt/80 text-text-secondary dark:text-dark-text-secondary border border-primary/20 dark:border-primary/30 hover:bg-primary/10 dark:hover:bg-primary/20"
            >
              Cancel
            </button>
            <button onClick={confirm} className="btn-md btn-red">
              Confirm
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export default memo(ConfirmDiv)
