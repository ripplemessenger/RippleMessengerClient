import * as path from '@tauri-apps/api/path'
import { mkdir, writeFile } from '@tauri-apps/plugin-fs'
import type { Image } from '@tauri-apps/api/image'

const IMAGE_EXT_BY_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/bmp': 'bmp'
}

export function extForMime(mime: string): string {
  const normalized = mime.toLowerCase().split(';')[0].trim()
  return IMAGE_EXT_BY_MIME[normalized] ?? 'png'
}

/** Encode an `Image` (raw RGBA from the native clipboard) as a PNG Blob. */
export async function imageToPngBlob(img: Image): Promise<Blob> {
  const { width, height } = await img.size()
  const rgba = await img.rgba()
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas 2d 上下文不可用')
  // `rgba()` yields a plain Uint8Array; ImageData requires a Uint8ClampedArray.
  ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0)
  // DOM `toBlob` is callback-based, not Promise-based — wrap it.
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result)
      else reject(new Error('PNG 编码失败'))
    }, 'image/png')
  })
  return blob
}

export function formatTimestamp(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-` +
    `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  )
}

export function randomSuffix(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4))
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

/**
 * Stage a blob as a file under `<AppBaseDir>/paste-tmp/` and return the path.
 * The caller dispatches the attachment with `paste_staging: true`; the saga
 * deletes the staging file once the attachment is hashed and saved locally.
 */
export async function stageImageBlob(appBaseDir: string, blob: Blob, ext: string): Promise<string> {
  const tmpDir = await path.join(appBaseDir, 'paste-tmp')
  await mkdir(tmpDir, { recursive: true })
  const stagingPath = await path.join(tmpDir, `${formatTimestamp(new Date())}-${randomSuffix()}.${ext}`)
  await writeFile(stagingPath, new Uint8Array(await blob.arrayBuffer()))
  return stagingPath
}
