// Region-selection overlay (feature 1). Vanilla JS, no React — this is a
// lightweight second Vite entry, not part of the SPA.
import { invoke } from '@tauri-apps/api/core'

const index = Number(new URLSearchParams(location.search).get('m') ?? 0)
const mask = document.querySelector('#mask')
const frame = document.querySelector('#frame')
const size = document.querySelector('#size')

/** Below this drag distance (CSS px) a press counts as "select the whole screen". */
const CLICK_THRESHOLD = 3

let origin = null
let dragging = false
let finished = false

function paint(x, y, w, h) {
  if (w <= 0 || h <= 0) {
    frame.hidden = true
    mask.hidden = false
    return
  }
  frame.hidden = false
  mask.hidden = true
  frame.style.left = `${x}px`
  frame.style.top = `${y}px`
  frame.style.width = `${w}px`
  frame.style.height = `${h}px`
  size.textContent = `${Math.round(w)} × ${Math.round(h)}`
}

function send(payload) {
  if (finished) return
  finished = true
  invoke('overlay_selection', { index, dpr: window.devicePixelRatio, ...payload }).catch(() => {})
}

function cancel() {
  if (finished) return
  finished = true
  invoke('overlay_cancel').catch(() => {})
}

document.addEventListener('mousedown', (event) => {
  if (event.button !== 0) {
    cancel()
    return
  }
  origin = { x: event.clientX, y: event.clientY }
  dragging = true
  paint(0, 0, 0, 0)
})

document.addEventListener('mousemove', (event) => {
  if (!dragging || !origin) return
  const x = Math.min(origin.x, event.clientX)
  const y = Math.min(origin.y, event.clientY)
  const w = Math.abs(event.clientX - origin.x)
  const h = Math.abs(event.clientY - origin.y)
  paint(x, y, w, h)
})

document.addEventListener('mouseup', (event) => {
  if (!dragging || !origin) return
  dragging = false

  const w = Math.abs(event.clientX - origin.x)
  const h = Math.abs(event.clientY - origin.y)
  const x = Math.min(origin.x, event.clientX)
  const y = Math.min(origin.y, event.clientY)
  const whole = w < CLICK_THRESHOLD || h < CLICK_THRESHOLD

  send(whole ? { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight, whole: true } : { x, y, w, h, whole: false })
})

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') cancel()
})

document.addEventListener('contextmenu', (event) => {
  event.preventDefault()
  cancel()
})
