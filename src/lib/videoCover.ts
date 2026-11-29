import { readFile } from '@tauri-apps/plugin-fs'

/**
 * Capture a single frame from a local video file and return it as a JPEG Blob.
 * Used to generate a cover thumbnail for video bulletins. Runs entirely in the
 * browser context (WebView2): reads the file via Tauri FS, plays it in an
 * offscreen <video>, seeks to a short offset, and draws the frame to a canvas.
 * Fails soft: returns null on any error (unsupported codec, decode failure,
 * timeout) so callers can fall back to a placeholder without blocking.
 */
export function generateVideoCoverBlob(
  filePath: string,
  { maxWidth = 640, quality = 0.8, seekTime = 0.1, timeoutMs = 8000 }: {
    maxWidth?: number
    quality?: number
    seekTime?: number
    timeoutMs?: number
  } = {}
): Promise<Blob | null> {
  return new Promise((resolve) => {
    let settled = false
    let video: HTMLVideoElement | null = null
    let objectUrl: string | null = null
    let timer: number | null = null

    const cleanup = () => {
      if (timer) clearTimeout(timer)
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      if (video) {
        video.removeAttribute('src')
        video.load()
        if (video.parentNode) video.parentNode.removeChild(video)
      }
    }

    const fail = () => {
      if (settled) return
      settled = true
      cleanup()
      resolve(null)
    }

    const succeed = (blob: Blob) => {
      if (settled) return
      settled = true
      cleanup()
      resolve(blob)
    }

    // Hard timeout so a stuck decode never hangs the caller
    timer = setTimeout(fail, timeoutMs)

    const loadFile = async () => {
      try {
        const bytes = await readFile(filePath)
        const blob = new Blob([new Uint8Array(bytes)])
        objectUrl = URL.createObjectURL(blob)

        video = document.createElement('video')
        const v = video
        v.muted = true
        v.playsInline = true
        v.preload = 'auto'
        // Keep it out of the visible layout but in the DOM so WebView2 decodes it
        v.style.cssText = 'position:fixed;left:-99999px;top:0;width:2px;height:2px;opacity:0;pointer-events:none;'
        document.body.appendChild(v)
        v.src = objectUrl

        const onReady = () => {
          v.removeEventListener('loadeddata', onReady)
          // Seek to a short offset so we get a real frame (t=0 is often black)
          try {
            v.currentTime = seekTime
          } catch {
            // Some codecs reject seeks before metadata; fall through to capture at t=0
            capture()
            return
          }
          v.addEventListener('seeked', onSeeked, { once: true })
          // Safety: if seeked never fires, capture at current position
          setTimeout(
            () => {
              if (!settled) capture()
            },
            Math.min(3000, timeoutMs / 2)
          )
        }

        const onSeeked = () => capture()

        const capture = () => {
          if (settled) return
          const vw = v.videoWidth
          const vh = v.videoHeight
          if (!vw || !vh) {
            fail()
            return
          }
          // Scale down to maxWidth, preserve aspect ratio
          const scale = Math.min(1, maxWidth / vw)
          const w = Math.round(vw * scale)
          const h = Math.round(vh * scale)
          const canvas = document.createElement('canvas')
          canvas.width = w
          canvas.height = h
          const ctx = canvas.getContext('2d')
          if (!ctx) {
            fail()
            return
          }
          ctx.drawImage(v, 0, 0, w, h)
          canvas.toBlob(
            (out: Blob | null) => {
              if (out) succeed(out)
              else fail()
            },
            'image/jpeg',
            quality
          )
        }

        v.addEventListener('loadeddata', onReady, { once: true })
        v.addEventListener('error', fail, { once: true })
      } catch {
        fail()
      }
    }

    loadFile()
  })
}
