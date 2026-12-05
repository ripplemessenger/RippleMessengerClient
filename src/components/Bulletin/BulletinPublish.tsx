import { useCallback, useState, useRef } from 'react'
import type { ChangeEvent, KeyboardEvent } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { useTranslation } from 'react-i18next'
import { open } from '@tauri-apps/plugin-dialog'
import { IoAttachSharp, IoCloseOutline } from 'react-icons/io5'
import { MdPublish } from 'react-icons/md'

import PublishFileItem from './PublishFileItem'
import PublishQuoteItem from './PublishQuoteItem'
import PublishTagItem from './PublishTagItem'
import { useEscapeKey } from '../../hooks/useEscapeKey'
import { useFocusTrap } from '../../hooks/useFocusTrap'
import { useLocalStorage } from '../../hooks/useLocalStorage'
import { FLASH_DURATION_MS } from '../../lib/AppConst'
import { setFlashNoticeMessage } from '../../store/slices/CommonSlice'
import { setPublishFlag } from '../../store/slices/MessengerSlice'
import { BulletinFileAdd, BulletinTagAdd, PublishBulletin } from '../../store/sagas/messenger.actions'
import { useOcrFromClipboard } from '../../hooks/useOcrFromClipboard'
import { useOutsideTextareaPasteAsFile } from '../../hooks/useOutsideTextareaPasteAsFile'

const BulletinPublish = ({}) => {
  const { t } = useTranslation()
  const [tag, setTag] = useState('')
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const dialogRef = useRef<HTMLDivElement | null>(null)

  const [tmpBulletin, setTmpBulletin] = useLocalStorage('TmpBulletin', '')
  const { CurrentBulletinSequence, PublishTagList, PublishQuoteList, PublishFileList } = useSelector(
    (state: import('../../store/rootState').RootState) => state.Messenger
  )
  const dispatch = useDispatch()

  const handleCancel = useCallback(() => dispatch(setPublishFlag(false)), [dispatch])

  useEscapeKey(() => dispatch(setPublishFlag(false)))
  useFocusTrap(dialogRef, textareaRef)

  const handleTmpBulletin = useCallback(
    (value: string) => {
      if (value.trim() !== '') {
        setTmpBulletin(value)
      } else {
        setTmpBulletin('')
      }
    },
    [setTmpBulletin]
  )

  // Paste image with focus OUTSIDE any text input → attach as file (global listener).
  useOutsideTextareaPasteAsFile()

  // OCR (content-textarea ctrl+v): recognize clipboard image → insert text at cursor (no selection replacement).
  const handleOcrApply = useCallback(
    (text: string) => {
      const textarea = textareaRef.current
      const selStart = textarea?.selectionStart ?? tmpBulletin.length
      // Insert at the cursor; do NOT replace the selection or delete text —
      // append (insert) the OCR text, keep the rest of the draft.
      const newValue = tmpBulletin.slice(0, selStart) + text + tmpBulletin.slice(selStart)
      handleTmpBulletin(newValue)
      // React re-renders the controlled textarea on the new value; restore focus + cursor after.
      requestAnimationFrame(() => {
        const el = textareaRef.current
        if (!el) return
        el.focus()
        const pos = selStart + text.length
        el.setSelectionRange(pos, pos)
      })
    },
    [tmpBulletin, handleTmpBulletin]
  )

  const recognizeClipboardImage = useOcrFromClipboard(handleOcrApply)

  // Textarea ctrl+v: image → OCR → insert text at cursor; plain text paste falls through.
  const handleTextareaPaste = useCallback(
    (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const items = event.clipboardData?.items
      if (!items) return
      const hasImage = Array.from(items).some((item) => item.kind === 'file' && item.type.startsWith('image/'))
      if (!hasImage) return // not an image — normal text paste continues
      event.preventDefault()
      void recognizeClipboardImage()
    },
    [recognizeClipboardImage]
  )

  const browseFile = useCallback(async () => {
    const result = await open({
      multiple: true,
      directory: false
    })
    if (result) {
      const paths = Array.isArray(result) ? result : [result]
      for (const file_path of paths) {
        dispatch(BulletinFileAdd({ file_path }))
      }
    }
  }, [dispatch])

  const publish = useCallback(async () => {
    if (tmpBulletin !== '') {
      let payload = {
        content: tmpBulletin
      }
      dispatch(PublishBulletin(payload))

      // reset
      setTmpBulletin('')
      dispatch(setPublishFlag(false))
    } else {
      dispatch(setFlashNoticeMessage({ message: t('chat.content_empty'), duration: FLASH_DURATION_MS }))
    }
  }, [tmpBulletin, dispatch, setTmpBulletin])

  const addTag = useCallback(
    (text: string) => {
      // Split by commas, trim each, filter empties
      const tag_list = text
        .split(',')
        .map((t) => t.trim())
        .filter((t) => t !== '')
      if (tag_list.length > 0) {
        dispatch(BulletinTagAdd({ tag_list }))
        setTag('')
      }
    },
    [dispatch]
  )

  const handleTagChange = (e: ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value
    setTag(value)
    // Only auto-add when text ends with a comma (preserves original behavior)
    if (value.endsWith(',')) {
      addTag(value)
    }
  }

  const handleTagKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      addTag(tag)
    }
  }

  return (
    <div className={`modal-overlay`} role="dialog" aria-modal="true">
      <div ref={dialogRef} className="max-w-3xl w-full mx-4 flex flex-col max-h-[85vh]">
        {/* Header */}
        <div className="modal-header-bar">
          <span className={`label text-base`}>{t('ui.bulletin_number', { seq: CurrentBulletinSequence + 1 })}</span>
          <button
            onClick={handleCancel}
            className="p-1 rounded-md hover:bg-primary/10 dark:hover:bg-primary/20 transition-colors"
            aria-label={t('common.close')}
          >
            <IoCloseOutline className="text-lg text-text-secondary dark:text-dark-text-secondary" />
          </button>
        </div>

        {/* Content */}
        <div className="modal-content-area">
          {/* Textarea with file button */}
          <div className="relative">
            <textarea
              ref={textareaRef}
              id="new-bulletin-textarea"
              name={t('ui.new_bulletin')}
              value={tmpBulletin}
              rows={8}
              onChange={(e) => handleTmpBulletin(e.target.value)}
              onPaste={handleTextareaPaste}
              className={`w-full p-3 border rounded-lg shadow-sm appearance-none input-color input-hover resize-none`}
              placeholder={t('ui.write_your_bulletin')}
            />
            <div className="absolute bottom-2 right-3 text-xs text-text-secondary/60 dark:text-dark-text-secondary/60">
              {tmpBulletin.length}
              {t('ui.chars')}
            </div>
          </div>

          {/* Action bar: file attach */}
          <div className="mt-2 flex items-center gap-2">
            <button
              onClick={() => browseFile()}
              className="btn-sm bg-primary/10 hover:bg-primary/20 dark:bg-primary/20 dark:hover:bg-primary/30 text-text-primary dark:text-dark-text-primary border border-primary/20 dark:border-primary/30"
            >
              <IoAttachSharp className="text-base" />
              {t('ui.attach_file')}
            </button>
          </div>

          {/* Tag input */}
          <div className="mt-3 flex flex-col gap-1">
            <span className={`label text-sm`}>{t('ui.tags_enter_to_add')}</span>
            <input
              type="text"
              id="bulletin-tag-input"
              name={'Tag:'}
              placeholder={','}
              value={tag}
              onChange={handleTagChange}
              onKeyDown={handleTagKeyDown}
              className={`w-full px-3 py-2 border rounded-lg shadow-sm appearance-none input-hover input-color`}
            />
          </div>

          {/* Attached sections */}
          {PublishTagList.length > 0 && (
            <div className="mt-3">
              <span className={`label text-xs`}>{t('ui.tags')}</span>
              <div className="flex flex-wrap mt-1">
                {PublishTagList.map((t) => (
                  <div key={t} className="mt-1 px-1">
                    <PublishTagItem tag={t} />
                  </div>
                ))}
              </div>
            </div>
          )}

          {PublishQuoteList.length > 0 && (
            <div className="mt-3">
              <span className={`label text-xs`}>{t('ui.quotes')}</span>
              <div className="flex flex-wrap mt-1">
                {PublishQuoteList.map((quote) => (
                  <div key={quote.Hash} className="mt-1 px-1">
                    <PublishQuoteItem address={quote.Address} sequence={quote.Sequence} hash={quote.Hash} />
                  </div>
                ))}
              </div>
            </div>
          )}

          {PublishFileList.length > 0 && (
            <div className="mt-3">
              <span className={`label text-xs`}>{t('ui.attachments')}</span>
              <div className="flex flex-wrap mt-1">
                {PublishFileList.map((file) => (
                  <div key={file.Hash} className="mt-1 px-1">
                    <PublishFileItem name={file.Name} ext={file.Ext} size={file.Size} hash={file.Hash} />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-center gap-3 px-4 py-3 border-t border-primary/20 dark:border-primary/30 rounded-b-xl bg-surface dark:bg-dark-surface shadow-lg">
          <button onClick={() => publish()} className="btn-sm btn-gold flex items-center gap-1">
            <MdPublish className="inline mr-1" /> {t('ui.publish')}
          </button>
        </div>
      </div>
    </div>
  )
}

export default BulletinPublish
