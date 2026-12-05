import { useEffect, useRef } from 'react'
import { useDispatch } from 'react-redux'
import { readImage } from '@tauri-apps/plugin-clipboard-manager'
import type { Image } from '@tauri-apps/api/image'

import Logger from '../lib/Logger'
import { useAppBaseDir } from './useAppBaseDir'
import { imageToPngBlob, stageImageBlob } from '../lib/imageFileStaging'
import { BulletinFileAdd } from '../store/sagas/messenger.actions'

/** Match the OCR hook's pre-check (Rust backstop is_oversized). */
const MAX_DIMENSION = 10000

/**
 * Read the clipboard image, stage it as a file, and dispatch the bulletin
 * attachment. Never throws; failures are logged only.
 */
async function stageClipboardImageAsFile(appBaseDir: string, dispatch: ReturnType<typeof useDispatch>): Promise<void> {
  let img: Image | null = null
  try {
    try {
      img = await readImage()
    } catch {
      return // no image in the clipboard — silent no-op
    }

    const { width, height } = await img.size()
    if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
      Logger.error('[useOutsideTextareaPasteAsFile] image exceeds', MAX_DIMENSION, 'px:', width, 'x', height)
      return
    }

    const blob = await imageToPngBlob(img)
    const stagingPath = await stageImageBlob(appBaseDir, blob, 'png')
    dispatch(BulletinFileAdd({ file_path: stagingPath, paste_staging: true }))
  } catch (e) {
    Logger.error('[useOutsideTextareaPasteAsFile] failed:', e)
  } finally {
    img?.close()
  }
}

/** Whether the given element is a text-editable control (any text paste target). */
function isTextualInput(el: Element | null): boolean {
  return el instanceof HTMLElement && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' || el.isContentEditable)
}

/**
 * Paste-image-as-file for focus OUTSIDE any text input (公告发布页).
 *
 * Document-level Ctrl+V (or Cmd+V) listener: when the user presses it while
 * focus is not inside a text-editable element, the clipboard image is staged
 * as a file under `<AppBaseDir>/paste-tmp/` and dispatched as a bulletin
 * attachment with `paste_staging: true`.
 *
 * Focus inside any text input is ignored: the content textarea keeps the
 * OCR-to-text paste behavior, and other text inputs keep normal text paste.
 *
 * Failures are logged only — never block the UI. Mirrors the OCR hook's busy
 * guard so rapid repeat presses don't stage duplicate files.
 */
export function useOutsideTextareaPasteAsFile(): void {
  const dispatch = useDispatch()
  const appBaseDir = useAppBaseDir()
  const busyRef = useRef(false)

  useEffect(() => {
    if (!appBaseDir) return

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'v' && e.key !== 'V') return
      if (!(e.ctrlKey || e.metaKey)) return
      if (isTextualInput(document.activeElement)) return
      e.preventDefault()
      if (busyRef.current) return
      busyRef.current = true
      void stageClipboardImageAsFile(appBaseDir, dispatch).finally(() => {
        busyRef.current = false
      })
    }

    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [appBaseDir, dispatch])
}
