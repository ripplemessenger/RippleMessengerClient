import { Buffer } from 'buffer'
import { call, delay, select } from 'redux-saga/effects'
import Logger from '../../lib/Logger'
import { dbAPI } from '../../db'
import { createMultiWsChannel, sendToAllConn, sendToFirstConn, sendToSingleConn } from '../../lib/WebsocketUtil'
import { genNonce } from '../../lib/MessengerUtil'
import { FILE_REQUEST_TTL_MS } from '../../lib/AppConst'
import type { ServerEntry } from '../rootState'
import { getErrorMessage } from '../../lib/AppUtil'

/**
 * A pending file request tracked in the module-level `_FileRequestList`.
 */
export interface FileRequestItem {
  /**
 * Protocol FileRequestType numeric value.
 */
  Type: number
  Nonce: number
  /**
 * Hash of the (encrypted) file on disk.
 */
  Hash: string
  Timestamp: number
  EHash?: string
  ChunkCursor?: number
  Size?: number
  Address?: string
  GroupHash?: string
  GroupMember?: string[]
  SelfAddress?: string | null
  aes_key?: string
}

/**
 * Module-level mutable state for tracking active file transfer requests.
 */
let _FileRequestList: FileRequestItem[] = []

export function getFileRequestList(): FileRequestItem[] {
  return _FileRequestList
}

export function setFileRequestList(value: FileRequestItem[]) {
  _FileRequestList = value
}

export function pushFileRequest(item: FileRequestItem) {
  const now = Date.now()
  _FileRequestList = _FileRequestList.filter((r) => r.Timestamp + FILE_REQUEST_TTL_MS > now)
  _FileRequestList.push(item)
}

/**
 * Safe fork wrapper — runs a saga in the background and catches any errors.
 * `fork` never rejects its Task, so errors in forked sagas are silently swallowed.
 * Use as: yield fork(safeFork, sagaFn, ...args)
 */
export function* safeFork(
  sagaFn: (...args: any[]) => Generator<any, any, any>,
  ...args: any[]
): Generator<any, any, any> {
  try {
    yield call(sagaFn, ...args)
  } catch (e) {
    Logger.error(`[safeFork] error in ${sagaFn.name}:`, (e as Error).message)
  }
}

/**
 * Unified message sender.
 * Routes to a specific connection (payload.key), highest-priority server (payload.flag), or all connections.
 */
export function* SendMessage(payload: { key?: string | null; flag?: boolean; msg?: string | Buffer }): Generator<any, any, any> {
  try {
    if (payload.key) {
      Logger.info('[SendMessage] sending to single conn: ' + payload.key)
      const ok = yield call(sendToSingleConn, payload.key, payload.msg)
      Logger.info('[SendMessage] single conn result: ' + (ok ? 'sent' : 'FAILED'))
    } else if (payload.flag) {
      const priority_server_list = yield call(() => dbAPI.getServerListByPriority())
      Logger.info('[SendMessage] sending to first conn, server_list=' + priority_server_list.length)
      const ok = yield call(sendToFirstConn, priority_server_list, payload.msg)
      Logger.info('[SendMessage] first conn result: ' + (ok ? 'sent' : 'FAILED'))
    } else {
      Logger.info('[SendMessage] sending to all conns')
      const count = yield call(sendToAllConn, payload.msg)
      Logger.info('[SendMessage] all conns result: ' + count + ' sent')
    }
  } catch (e) {
    Logger.error('[SendMessage] failed to send message:', getErrorMessage(e), { key: payload.key, flag: payload.flag })
  }
}

/**
 * Connect to all servers marked as is_connect in the ServerList.
 */
export function* ConnectServer(): Generator<any, any, any> {
  try {
    const ServerList: ServerEntry[] = yield select((state: import('../rootState').RootState) => state.Messenger.ServerList)
    const configs = ServerList.filter((s) => s.is_connect)
    // 500ms grace before opening WebSocket connections: allows any pending
    // Redux actions (e.g., server list updates from a prior navigation) to
    // settle so we connect against the latest config rather than a stale one.
    yield delay(500)
    yield call(createMultiWsChannel, configs)
  } catch (e) {
    Logger.error('[ConnectServer] failed to connect servers:', getErrorMessage(e))
  }
}

/**
 * Generate a unique nonce that does not collide with existing file requests.
 */
export function genFileNonce() {
  for (let attempts = 0; attempts < 10; attempts++) {
    let nonce = genNonce()
    let collision = false
    for (let i = 0; i < _FileRequestList.length; i++) {
      if (_FileRequestList[i].Nonce === nonce) {
        collision = true
        break
      }
    }
    if (!collision) return nonce
  }
  throw new Error('Cannot generate unique file nonce after 10 attempts')
}
