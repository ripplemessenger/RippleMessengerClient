import { useState, useCallback, useRef } from 'react'
import { useEscapeKey } from '../hooks/useEscapeKey'
import { useFocusTrap } from '../hooks/useFocusTrap'
import { IoCloseOutline, IoCopyOutline } from 'react-icons/io5'
import { useTranslation } from 'react-i18next'

import { getWallet, generateSeed } from '../lib/RippleUtil'
import FormButton from '../components/Form/FormButton'

/**
 * GenerateAccountModal - Lets users generate a new XRP account and copy seed/address.
 * Props: onClose () => void
 */
export default function GenerateAccountModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const [newSeed, setNewSeed] = useState('')
  const [newAddress, setNewAddress] = useState('')
  
  const [copiedField, setCopiedField] = useState<string | null>(null)
  const dialogRef = useRef<HTMLDivElement | null>(null)

  useEscapeKey(onClose)
  useFocusTrap(dialogRef)

  const genNewAccount = useCallback(() => {
    const newSeed = generateSeed('ed25519')
    setNewSeed(newSeed)
    const wallet = getWallet(newSeed)
    setNewAddress(wallet.classicAddress)
  }, [])

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedField(label)
      setTimeout(() => setCopiedField(null), 1500)
    })
  }

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true">
      <div ref={dialogRef} className="max-w-md w-full mx-4 flex flex-col">
        <div className="modal-header-bar">
          <span className={`label text-base`}>{t('auth.generate')}</span>
          <button
            onClick={onClose}
            className="p-1 rounded-md hover:bg-primary/10 dark:hover:bg-primary/20 transition-colors"
            aria-label={t('common.close')}
          >
            <IoCloseOutline className="text-lg text-text-secondary dark:text-dark-text-secondary" />
          </button>
        </div>
        <div className="modal-content-area gap-3">
          <div className="w-full flex flex-col justify-center">
            <FormButton title={t('ui.generate_account')} onClick={genNewAccount} />
            <div className={`mt-2 ${newSeed === '' ? 'hidden' : ''}`}>
              <div className="justify-center flex flex-col">
                <label className="label flex items-center gap-1">
                  {t('auth.seed')}
                  <span className="text-xs font-normal text-text-secondary dark:text-dark-text-secondary">
                    {t('auth.click_to_copy')}
                  </span>
                </label>
                <div
                  onClick={() => copyToClipboard(newSeed, 'seed')}
                  className="w-full px-3 py-2 border rounded-lg shadow-sm cursor-pointer break-all select-all border-primary/30 dark:border-primary/40 input-color hover:border-status-success/60 dark:hover:border-status-success-dark/60 hover:bg-primary/5 dark:hover:bg-dark-primary/5 transition-all group relative"
                >
                  {newSeed}
                  <IoCopyOutline
                    className={`absolute top-2 right-2 opacity-0 group-hover:opacity-60 transition-opacity ${copiedField === 'seed' ? 'text-status-success dark:text-status-success-dark opacity-100' : 'text-text-secondary dark:text-dark-text-secondary'}`}
                  />
                </div>
                {copiedField === 'seed' && (
                  <span className="text-xs mt-1 text-status-success dark:text-status-success-dark font-medium">
                    ✓ {t('common.copied_to_clipboard')}
                  </span>
                )}
              </div>
            </div>
            <div className={`mt-2 ${newAddress === '' ? 'hidden' : ''}`}>
              <div className="justify-center flex flex-col">
                <label className="label flex items-center gap-1">
                  {t('auth.address')}
                  <span className="text-xs font-normal text-text-secondary dark:text-dark-text-secondary">
                    {t('auth.click_to_copy')}
                  </span>
                </label>
                <div
                  onClick={() => copyToClipboard(newAddress, 'address')}
                  className="w-full px-3 py-2 border rounded-lg shadow-sm cursor-pointer break-all select-all border-primary/30 dark:border-primary/40 input-color hover:border-status-success/60 dark:hover:border-status-success-dark/60 hover:bg-primary/5 dark:hover:bg-dark-primary/5 transition-all group relative"
                >
                  {newAddress}
                  <IoCopyOutline
                    className={`absolute top-2 right-2 opacity-0 group-hover:opacity-60 transition-opacity ${copiedField === 'address' ? 'text-status-success dark:text-status-success-dark opacity-100' : 'text-text-secondary dark:text-dark-text-secondary'}`}
                  />
                </div>
                {copiedField === 'address' && (
                  <span className="text-xs mt-1 text-status-success dark:text-status-success-dark font-medium">
                    ✓ {t('common.copied_to_clipboard')}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
