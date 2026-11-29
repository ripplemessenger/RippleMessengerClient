import { useState, useRef } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { useEscapeKey } from '../hooks/useEscapeKey'
import { useFocusTrap } from '../hooks/useFocusTrap'
import { IoCloseOutline } from 'react-icons/io5'
import { useTranslation } from 'react-i18next'

import TextInput from '../components/Form/TextInput'
import FormButton from '../components/Form/FormButton'
import Logger from '../lib/Logger'
import { genSalt, encryptWithPassword, getErrorMessage } from '../lib/AppUtil'
import { getWallet } from '../lib/RippleUtil'

/**
 * AddAccountModal - Form for importing an existing account by seed.
 * Props:
 *   onClose            - () => void
 *   onAddAccount       - ({ seed, address, salt, cipher_data }) => void  called on successful encryption
 */
export default function AddAccountModal(opts: { onClose: () => void; onAddAccount: (payload: { seed: string; address: string; salt: string; cipher_data: string }) => void }) {
  const { onClose, onAddAccount } = opts
  const { t } = useTranslation()
  const [savePassword, setSavePassword] = useState('')
  const [saveSeed, setSaveSeed] = useState('')
  const [saveAddress, setSaveAddress] = useState('')
  
  const [addError, setAddError] = useState<string | null>(null)
  const [addLoading, setAddLoading] = useState(false)

  const addSeedRef = useRef<HTMLInputElement | null>(null)
  const dialogRef = useRef<HTMLDivElement | null>(null)

  useEscapeKey(onClose)
  useFocusTrap(dialogRef, addSeedRef)

  /**
   * @param {string} value
   */
  const updateSeed = (value: string) => {
    value = value.trim()
    setSaveSeed(value)
    setSaveAddress('')
    setAddError(null)

    if (value !== '') {
      try {
        const wallet = getWallet(value)
        setSaveAddress(wallet.classicAddress)
      } catch (error) {
        Logger.debug(getErrorMessage(error))
        setAddError(getErrorMessage(error))
      }
    }
  }

  const addAccount = () => {
    if (saveSeed === '' || savePassword.trim() === '') return
    setAddLoading(true)
    // Yield to UI so loading spinner renders before blocking crypto
    setTimeout(() => {
      try {
        const salt = genSalt()
        const cipherData = encryptWithPassword(saveSeed, savePassword, salt)
        onAddAccount({ seed: saveSeed, address: saveAddress, salt, cipher_data: cipherData })
        setSavePassword('')
        setSaveSeed('')
      } catch (e) {
        Logger.error('[addAccount] encryption failed:', getErrorMessage(e))
        setAddError(getErrorMessage(e))
      } finally {
        setAddLoading(false)
      }
    }, 50)
  }

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true">
      <div ref={dialogRef} className="max-w-md w-full mx-4 flex flex-col">
        <div className="modal-header-bar">
          <span className={`label text-base`}>{t('auth.add_account')}</span>
          <button
            onClick={onClose}
            className="p-1 rounded-md hover:bg-primary/10 dark:hover:bg-primary/20 transition-colors"
            aria-label={t('common.close')}
          >
            <IoCloseOutline className="text-lg text-text-secondary dark:text-dark-text-secondary" />
          </button>
        </div>
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            addAccount()
          }}
          className="modal-content-area gap-3"
        >
          <div className="mt-1">
            <TextInput
              ref={addSeedRef}
              label={t('auth.your_seed')}
              type="password"
              value={saveSeed}
              autoComplete={'off'}
              placeholder={'s..................................'}
              onChange={(e: ChangeEvent<HTMLInputElement>) => updateSeed(e.target.value)}
            />
          </div>
          <div className={`mt-1 ${saveSeed === '' ? 'hidden' : ''}`}>
            <TextInput
              label={t('auth.address')}
              value={saveAddress}
              disabled={true}
              autoComplete={'off'}
              placeholder={'r..................................'}
            />
          </div>
          {addError !== null && (
            <div className="p-3 rounded-xl border border-status-error/30 dark:border-status-error-dark/40 bg-status-error/5 dark:bg-status-error-dark/20">
              <span className="label-error break-all">{addError}</span>
            </div>
          )}
          <div className="mt-1">
            <TextInput
              label={t('auth.password')}
              type="password"
              value={savePassword}
              autoComplete={'off'}
              placeholder={'........'}
              onChange={(e: ChangeEvent<HTMLInputElement>) => setSavePassword(e.target.value)}
            />
          </div>
          <FormButton
            title={addLoading ? t('ui.encrypting') : t('ui.add_account')}
            disabled={saveSeed === '' || savePassword.trim() === '' || addLoading}
          >
            {addLoading && (
              <span className="animate-spin inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full mr-1 align-middle" />
            )}
          </FormButton>
        </form>
      </div>
    </div>
  )
}
