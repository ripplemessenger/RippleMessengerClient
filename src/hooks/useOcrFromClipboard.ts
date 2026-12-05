import { useCallback, useRef } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { readImage } from '@tauri-apps/plugin-clipboard-manager'
import type { Image } from '@tauri-apps/api/image'

import Logger from '../lib/Logger'
import { imageToPngBlob } from '../lib/imageFileStaging'

/** Match the Rust-side backstop (is_oversized) so an oversized image fails fast on the front end. */
const MAX_DIMENSION = 10000

/** Read a Blob as a base64 string (no data-URL prefix). */
function readAsBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result)
      const comma = result.indexOf(',')
      resolve(comma >= 0 ? result.slice(comma + 1) : result)
    }
    reader.onerror = () => reject(reader.error ?? new Error('读取图片失败'))
    reader.readAsDataURL(blob)
  })
}

/**
 * OCR-from-clipboard hook.
 *
 * Reads an image off the system clipboard via the native
 * `tauri-plugin-clipboard-manager` (`readImage()`), re-encodes it as PNG,
 * runs the Rust OCR command on it, and hands the recognized text to `onText`.
 *
 * Why not `navigator.clipboard.read()`: the WebView2 webview does not expose
 * images copied from external Windows apps through the DOM async-clipboard API
 * (it resolves to an empty array). The native plugin reads the Windows
 * clipboard directly on the Rust side, which is reliable.
 *
 * The caller owns insertion: the textarea ref and the fill logic live in the
 * owner component (insert at cursor, no selection replacement, cursor at end of inserted text).
 *
 * @param onText - Called with the recognized text (non-empty, trimmed)
 * @returns A stable callback that kicks off the OCR flow. Safe to call on click.
 */
export function useOcrFromClipboard(onText: (text: string) => void): () => Promise<void> {
  const busyRef = useRef(false)

  return useCallback(async () => {
    if (busyRef.current) return
    busyRef.current = true
    let img: Image | null = null
    try {
      img = await readImage()

      // Front-end pre-check: refuse images larger than the engine limit before IPC.
      const { width, height } = await img.size()
      if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
        Logger.error('[useOcrFromClipboard] image exceeds', MAX_DIMENSION, 'px:', width, 'x', height)
        return
      }

      const blob = await imageToPngBlob(img)
      const b64 = await readAsBase64(blob)
      const outcome = await invoke<{ text: string }>('ocr_from_png_b64', { b64, lang: null })
      const text = (outcome?.text ?? '').trim()
      if (!text) {
        Logger.error('[useOcrFromClipboard] OCR returned empty text')
        return
      }
      onText(text)
    } catch (e) {
      // Covers "clipboard has no image" (readImage rejects) and any encode/OCR failure.
      Logger.error('[useOcrFromClipboard] failed:', e)
    } finally {
      img?.close()
      busyRef.current = false
    }
  }, [onText])
}
