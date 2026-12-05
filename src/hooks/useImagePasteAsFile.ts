import { useCallback } from 'react'
import { useDispatch } from 'react-redux'

import Logger from '../lib/Logger'
import { useAppBaseDir } from './useAppBaseDir'
import { extForMime, stageImageBlob } from '../lib/imageFileStaging'
import { BulletinFileAdd, SendFile } from '../store/sagas/messenger.actions'

/**
 * Image-paste-as-file hook.
 *
 * Attach to a textarea's `onPaste`. When the clipboard carries an image, the
 * image is staged as a file under `<AppBaseDir>/paste-tmp/` and dispatched as a
 * file attachment (`BulletinFileAdd` for the publish page, `SendFile` for chat)
 * with `paste_staging: true` — the saga deletes the staging file after the
 * attachment has been hashed and saved locally. Non-image pastes fall through
 * with no `preventDefault`, so normal text paste is untouched.
 *
 * @param target - 'bulletin' (公告发布页) or 'chat' (聊天输入框)
 */
export function useImagePasteAsFile(target: 'bulletin' | 'chat') {
  const dispatch = useDispatch()
  const appBaseDir = useAppBaseDir()

  return useCallback(
    async (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const items = event.clipboardData?.items
      if (!items) return

      let imageFile: File | null = null
      for (let i = 0; i < items.length; i++) {
        const item = items[i]
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          imageFile = item.getAsFile()
          break
        }
      }
      if (!imageFile) return // not an image — normal text paste continues
      event.preventDefault()

      if (!appBaseDir) {
        Logger.error('[useImagePasteAsFile] AppBaseDir unavailable; cannot stage image')
        return
      }

      try {
        const ext = extForMime(imageFile.type)
        const stagingPath = await stageImageBlob(appBaseDir, imageFile, ext)
        if (target === 'bulletin') {
          dispatch(BulletinFileAdd({ file_path: stagingPath, paste_staging: true }))
        } else {
          dispatch(SendFile({ file_path: stagingPath, paste_staging: true }))
        }
      } catch (e) {
        Logger.error('[useImagePasteAsFile] failed:', e)
      }
    },
    [dispatch, appBaseDir, target]
  )
}
