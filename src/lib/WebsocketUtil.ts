import { eventChannel, buffers } from 'redux-saga'
import Logger from './Logger'

/**
 * Event object routed to sagas via the global WebSocket channel.
 * `data` is the raw wire payload — it is NOT schema-validated here; sagas run
 * messages through MessageSchemaVerifier and their own guards before use.
 */
export type WsGlobalEvent = {
  type: string
  key?: string
  data?: any
  isBinary?: boolean
  status?: number | string
  code?: number
  wasClean?: boolean
  error?: unknown
}

/**
 * WebSocket connection configuration. The connection key is always the URL.
 */
export type WsServerConfig = {
  url: string
}

type WsChannelEntry = {
  ws: WebSocket | null
  config: WsServerConfig
  retryCount: number
  retryTimer: ReturnType<typeof setTimeout> | null
}

/**
 * Payloads accepted by the send helpers: text, objects (JSON-stringified), or binary.
 */
export type WsSendPayload = string | object | ArrayBuffer | Blob | ArrayBufferView

const manager = {
  channels: new Map<string, WsChannelEntry>(),
  RETRY_DELAY: 5000,
  MAX_RETRIES: 12
}

let globalEmitter: ((action: WsGlobalEvent) => void) | null = null

/**
 * Redux-Saga event channel that receives all WebSocket messages and status events.
 */
export const globalWsChannel = eventChannel<WsGlobalEvent>((emitter) => {
  globalEmitter = emitter
  return () => {
    globalEmitter = null
  }
}, buffers.expanding<WsGlobalEvent>())

/**
 * Push an action (message or status event) into the global Redux-Saga event channel.
 */
function emitToGlobal(action: WsGlobalEvent) {
  if (globalEmitter) {
    globalEmitter(action)
  }
}

/**
 * Close WebSocket connections that are no longer in the config list.
 */
export function cleanupRemovedConnections(configs: WsServerConfig[]) {
  const keepKeys = new Set(configs.map((c) => c.url))

  manager.channels.forEach((entry, key) => {
    if (!keepKeys.has(key)) {
      if (entry.retryTimer) {
        clearTimeout(entry.retryTimer)
      }
      if (entry.ws) {
        Logger.info(`[WS] Closing removed connection: ${key}`)
        entry.ws.close(1000, 'Removed from new config')
      }
      manager.channels.delete(key)
    }
  })
}

/**
 * Close all managed WebSocket connections and clear the channel map.
 */
export function disconnectAllWebsockets() {
  manager.channels.forEach((entry) => {
    if (entry.retryTimer) {
      clearTimeout(entry.retryTimer)
    }
    if (entry.ws) {
      entry.ws.close(1000, 'Intentional disconnect all')
    }
  })
  manager.channels.clear()
}

/**
 * Create or maintain WebSocket connections for the given server configurations.
 * Reuses existing open connections; reconnects dropped ones with backoff.
 * Returns a Redux-Saga event channel (no-op events) for lifecycle management.
 */
export function createMultiWsChannel(configs: WsServerConfig[]) {
  cleanupRemovedConnections(configs)

  configs.forEach((cfg) => {
    const key = cfg.url
    const existing = manager.channels.get(key)
    if (existing && existing.ws && existing.ws.readyState === WebSocket.OPEN) {
      Logger.info(`[WS] Keeping existing connection: ${key}`)
      return
    }
    // Reset retry count on each fresh attempt so temporary flapping doesn't permanently kill the channel
    if (existing) {
      manager.channels.set(key, { ...existing, retryCount: 0 })
    } else {
      // No entry yet (e.g., first login or post-disconnect re-login) — create one
      manager.channels.set(key, { ws: null, config: cfg, retryCount: 0, retryTimer: null })
    }

    let retryCount = 0

    function connect() {
      const entry = manager.channels.get(key)
      if (!entry) return
      retryCount = entry.retryCount || 0

      const ws = new WebSocket(cfg.url)
      ws.binaryType = 'arraybuffer'

      ws.onopen = () => {
        const entry = manager.channels.get(key)
        if (entry && entry.retryTimer) {
          clearTimeout(entry.retryTimer)
          entry.retryTimer = null
        }
        manager.channels.set(key, { ws, config: cfg, retryCount: 0, retryTimer: null })
        Logger.info(`[WS] Connected: ${key} → ${cfg.url}`)
        emitToGlobal({ type: 'status', key, status: WebSocket.OPEN })
      }

      ws.onclose = (ev) => {
        Logger.info(`[WS] Closed: ${key} (code: ${ev.code}) (wasClean: ${ev.wasClean})`)
        const shouldRetry = (!ev.wasClean || (ev.code !== 1000 && ev.code !== 1001)) && retryCount < manager.MAX_RETRIES

        if (shouldRetry) {
          retryCount++
          const timerId = setTimeout(connect, manager.RETRY_DELAY)
          manager.channels.set(key, { ws: null, config: cfg, retryCount, retryTimer: timerId })
          Logger.info(`[WS] Reconnecting ${key} in ${manager.RETRY_DELAY / 1000}s (attempt ${retryCount})`)
        } else if (retryCount >= manager.MAX_RETRIES) {
          Logger.warn(`[WS] Retries exhausted for ${key} -- pausing (will retry on next createMultiWsChannel call)`)
          ws.onclose = null
          ws.onerror = null
          ws.onmessage = null
          if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
            ws.close(1000, 'Retries exhausted')
          }
          emitToGlobal({ type: 'status', key, status: 'retries_exhausted', code: ev.code })
          manager.channels.delete(key)
        } else {
          emitToGlobal({ type: 'status', key, status: WebSocket.CLOSED, code: ev.code, wasClean: ev.wasClean })
          manager.channels.delete(key)
        }
      }

      ws.onerror = (err) => {
        emitToGlobal({ type: 'status', key, status: 'error', error: err })
        Logger.error(`[WS] Error: ${key}`, err)
      }

      ws.onmessage = (event) => {
        let data: unknown = event.data
        let isBinary = false

        if (data instanceof ArrayBuffer) {
          isBinary = true
        } else if (typeof data === 'string') {
          try {
            data = JSON.parse(data)
          } catch {
            Logger.debug('WebSocket: failed to parse message:', data)
          }
        } else if (data instanceof Blob) {
          isBinary = true
        }

        emitToGlobal({ type: 'message', key, data, isBinary })
      }
    }

    connect()
  })

  return eventChannel(() => () => {})
}

/**
 * Convert a payload to the appropriate WebSocket send format.
 * Binary types (ArrayBuffer, Blob, TypedArray) are returned as-is.
 * Non-binary types are stringified (objects via JSON.stringify, strings passed through).
 * Returns undefined for null/undefined payloads (nothing to send).
 */
function serializePayload(payload: WsSendPayload | null | undefined): string | ArrayBuffer | Blob | ArrayBufferView | undefined {
  if (payload === null || payload === undefined) return undefined
  if (payload instanceof ArrayBuffer || payload instanceof Blob || ArrayBuffer.isView(payload)) {
    return payload
  }
  return typeof payload === 'string' ? payload : JSON.stringify(payload)
}

/**
 * Send a payload to a specific WebSocket connection by key.
 * Automatically handles binary (ArrayBuffer/Blob/TypedArray) and text (string/object) payloads.
 */
export function sendToSingleConn(key: string, payload: WsSendPayload | null | undefined): boolean {
  const entry = manager.channels.get(key)
  if (!entry || !entry.ws || entry.ws.readyState !== WebSocket.OPEN) {
    Logger.warn(`[WS] Send failed: ${key} not open`)
    return false
  }
  const serialized = serializePayload(payload)
  if (serialized === undefined) {
    Logger.warn(`[WS] Send failed: empty payload for ${key}`)
    return false
  }
  entry.ws.send(serialized)
  return true
}

/**
 * Send a payload to all open WebSocket connections.
 */
export function sendToAllConn(payload: WsSendPayload | null | undefined): number {
  let count = 0
  manager.channels.forEach((entry, key) => {
    if (entry.ws && entry.ws.readyState === WebSocket.OPEN) {
      if (sendToSingleConn(key, payload)) {
        count++
      }
    }
  })
  return count
}

/**
 * Send a payload to the first open server from a server list.
 * Iterates until it finds an open connection and sends.
 */
export function sendToFirstConn(server_list: WsServerConfig[], payload: WsSendPayload | null | undefined): boolean {
  for (let i = 0; i < server_list.length; i++) {
    const server = server_list[i]
    const entry = manager.channels.get(server.url)
    if (!entry || !entry.ws || entry.ws.readyState !== WebSocket.OPEN) {
      Logger.warn(`[WS] Send failed: ${server.url} not open`)
      continue
    }

    const serialized = serializePayload(payload)
    if (serialized === undefined) {
      Logger.warn(`[WS] Send failed: empty payload for ${server.url}`)
      return false
    }

    entry.ws.send(serialized)
    return true
  }
  return false
}
