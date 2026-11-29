import { useRef } from 'react'
import type { ChangeEvent } from 'react'
import { useEscapeKey } from '../hooks/useEscapeKey'
import { useFocusTrap } from '../hooks/useFocusTrap'
import { IoCloseOutline } from 'react-icons/io5'
import { useTranslation } from 'react-i18next'

import TextInput from '../components/Form/TextInput'

/**
 * TempLoginModal - Temporary login via seed paste.
 * Props:
 *   displaySeed       - current seed text in the input
 *   tmpError          - error message string or null
 *   Seed              - Redux Seed (when non-null, input is hidden since login succeeded)
 *   onClose           - () => void
 *   onSeedUpdate      - (value: string) => void  called onChange
 */
export default function TempLoginModal({ displaySeed, tmpError, Seed, onClose, onSeedUpdate }: { displaySeed: string; tmpError: string | null; Seed: string | null; onClose: () => void; onSeedUpdate: (value: string) => void }) {
  const { t } = useTranslation()
  const tmpSeedRef = useRef<HTMLInputElement | null>(null)
  const dialogRef = useRef<HTMLDivElement | null>(null)

  useEscapeKey(onClose)
  useFocusTrap(dialogRef, tmpSeedRef)

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true">
      <div ref={dialogRef} className="max-w-md w-full mx-4 flex flex-col">
        <div className="modal-header-bar">
          <span className={`label text-base`}>{t('auth.temporary_login')}</span>
          <button
            onClick={onClose}
            className="p-1 rounded-md hover:bg-primary/10 dark:hover:bg-primary/20 transition-colors"
            aria-label={t('common.close')}
          >
            <IoCloseOutline className="text-lg text-text-secondary dark:text-dark-text-secondary" />
          </button>
        </div>
        <div className="modal-content-area gap-3">
          {Seed === null && (
            <div className="form-card-container mb-6">
              <div className="space-y-4 flex flex-col justify-center">
                <div className="mt-1">
                  <TextInput
                    ref={tmpSeedRef}
                    label={t('auth.your_seed')}
                    type="password"
                    value={displaySeed}
                    autoComplete={'off'}
                    placeholder={'s..................................'}
                    onChange={(e: ChangeEvent<HTMLInputElement>) => onSeedUpdate(e.target.value)}
                  />
                </div>
              </div>
            </div>
          )}
          {tmpError !== null && (
            <div className="p-3 rounded-xl border border-status-error/30 dark:border-status-error-dark/40 bg-status-error/5 dark:bg-status-error-dark/20 max-w-md mx-auto mb-4">
              <span className="text-sm font-medium block w-full break-words text-status-error dark:text-status-error-dark">
                {tmpError}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
