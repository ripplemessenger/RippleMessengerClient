import Elliptic from 'elliptic'
import { all, call, fork, put, select } from 'redux-saga/effects'
import { invoke } from '@tauri-apps/api/core'

// Module-level EC curve singleton — avoids re-initializing on every ECDH handshake.
const ec = new Elliptic.ec('secp256k1')

import { SendMessage } from './messenger.core'
import { LoadSessionList } from './messenger.session'
import { dbAPI } from '../../db'
import { FLASH_DURATION_MS, MessagePageSize, SessionType, DefaultPartition } from '../../lib/AppConst'
import { AesEncrypt, ConsoleError, HalfSHA512, QuarterSHA512Message, getErrorMessage } from '../../lib/AppUtil'
import Logger from '../../lib/Logger'
import { mgAPI } from '../../lib/MessageGenerator'
import { GenesisHash } from '../../lib/MessengerConst'
import { DHSequence } from '../../lib/MessengerUtil'
import { setFlashNoticeMessage } from '../slices/CommonSlice'
import {
  setCurrentSession,
  setCurrentSessionMessageList,
  appendCurrentSessionMessage,
  prependCurrentSessionMessages,
  setForwardBulletin,
  setForwardFlag
} from '../slices/MessengerSlice'

/**
 * Throttle for SyncPrivateMessage: prevents the same (local, remote, selfSeq, pairSeq)
 * request from being re-sent in a tight loop. If chain validation keeps misfiring
 * (e.g. a regression in the per-direction last_msg logic), this caps the storm at
 * one request per 5s per peer instead of an unbounded flood.
 */
const syncThrottle = new Map()
const SYNC_THROTTLE_MS = 5000

/**
 * Sync private message state with the remote peer via the server.
 */
export function* SyncPrivateMessage({ payload }: { payload: { local: string; remote: string; key?: string | null } }): Generator<any, any, any> {
  try {
    const seed = yield select((state: import('../rootState').RootState) => state.User.Seed)
    if (!seed) {
      return
    }

    const current_self_msg = yield call(() => dbAPI.getLastPrivateMessage(payload.local, payload.remote))
    let self_sequence = 0
    if (current_self_msg !== null) {
      self_sequence = current_self_msg.sequence
    }

    const current_pair_msg = yield call(() => dbAPI.getLastPrivateMessage(payload.remote, payload.local))
    let pair_sequence = 0
    if (current_pair_msg !== null) {
      pair_sequence = current_pair_msg.sequence
    }

    // Throttle: skip if the identical request was already sent recently.
    // The infinite-loop bug always re-sends the SAME self/pair sequence, so this
    // breaks the storm; a legitimate re-sync (after new messages land) has different
    // sequences and passes through.
    const throttleKey = `${payload.local}:${payload.remote}`
    const now = Date.now()
    const last = syncThrottle.get(throttleKey)
    if (last && last.selfSeq === self_sequence && last.pairSeq === pair_sequence && now - last.ts < SYNC_THROTTLE_MS) {
      return
    }
    syncThrottle.set(throttleKey, { selfSeq: self_sequence, pairSeq: pair_sequence, ts: now })

    const private_sync_request = yield call(() =>
      mgAPI.genPrivateMessageSync(seed, payload.remote, pair_sequence, self_sequence)
    )
    yield call(SendMessage, { key: payload.key, msg: private_sync_request })
  } catch (e) {
    Logger.error('[SyncPrivateMessage] failed:', getErrorMessage(e))
  }
}

/**
 * After Declare completes, silently sync private messages with ALL friends.
 * Runs in the background via fork — does not block WebSocket listener.
 */
export function* AutoSyncPrivateMessages(): Generator<any, any, any> {
  try {
    const self_address = yield select((state: import('../rootState').RootState) => state.User.Address)
    if (!self_address) {
      return
    }

    const friends = yield call(() => dbAPI.getMyFriends(self_address))
    if (!friends || friends.length === 0) {
      return
    }

    Logger.info(`[AutoSyncPrivateMessages] syncing ${friends.length} contacts...`)
    // Fork all syncs concurrently — they're fire-and-forget;
    // incoming messages will be handled by processPrivateMessage normally.
    yield all(
      friends.map((f: { remote: string }) => () => fork(SyncPrivateMessage, { payload: { local: self_address, remote: f.remote } }))
    )

    // Give server time to return synced messages (they arrive as normal WS messages)
    // Then refresh session list so badges reflect newly received unread counts.
    yield call(LoadSessionList)
    Logger.info('[AutoSyncPrivateMessages] done')
  } catch (e) {
    Logger.error('[AutoSyncPrivateMessages] failed:', getErrorMessage(e))
  }
}

/**
 * Initiate an ECDH handshake with a peer.
 */
export function* InitHandshake(payload: { ecdh_sequence: number; pair_address: string }): Generator<any, any, any> {
  try {
    const seed = yield select((state: import('../rootState').RootState) => state.User.Seed)
    if (!seed) {
      return
    }
    const self_address = yield select((state: import('../rootState').RootState) => state.User.Address)
    if (payload.pair_address === self_address) {
      return
    }
    let timestamp = Date.now()
    const ecdh_sk = HalfSHA512(GenesisHash + seed + self_address + payload.ecdh_sequence)
    const key_pair = ec.keyFromPrivate(ecdh_sk, 'hex')
    const ecdh_pk = key_pair.getPublic('hex')
    const self_json = yield call(() =>
      mgAPI.genECDHHandshake(
        seed,
        DefaultPartition,
        payload.ecdh_sequence,
        ecdh_pk,
        '',
        payload.pair_address,
        timestamp
      )
    )
    yield call(() =>
      dbAPI.initHandshakeFromLocal(
        self_address,
        payload.pair_address,
        DefaultPartition,
        payload.ecdh_sequence,
        ecdh_sk,
        ecdh_pk,
        self_json
      )
    )
    yield fork(SendMessage, { msg: JSON.stringify(self_json) })
  } catch (e) {
    Logger.error('[InitHandshake] failed with', payload.pair_address, getErrorMessage(e))
  }
}

/**
 * Load a private chat session, establishing ECDH if needed.
 */
export function* LoadPrivateSession({ payload }: { payload: { address?: string } }): Generator<any, any, any> {
  try {
    const pair_address = payload.address
    if (!pair_address) {
      return
    }
    const seed = yield select((state: import('../rootState').RootState) => state.User.Seed)
    if (!seed) {
      return
    }
    const self_address = yield select((state: import('../rootState').RootState) => state.User.Address)
    let timestamp = Date.now()
    const ecdh_sequence = DHSequence(DefaultPartition, timestamp, self_address, pair_address)
    let session: import('../rootState').CurrentSessionState = { type: SessionType.Private, remote: pair_address, partition_sequence: ecdh_sequence, current_sequence: 0, current_hash: GenesisHash }

    const ecdh = yield call(() => dbAPI.getHandshake(self_address, pair_address, DefaultPartition, ecdh_sequence))
    if (ecdh === null) {
      yield call(InitHandshake, { ecdh_sequence: ecdh_sequence, pair_address: pair_address })
    } else {
      if (ecdh.aes_key !== null) {
        session.aes_key = ecdh.aes_key
        yield call(SyncPrivateMessage, { payload: { local: self_address, remote: pair_address } })
      } else {
        yield fork(SendMessage, { msg: JSON.stringify(ecdh.self_json) })
      }
    }

    // Must use getLastPrivateMessage (single direction: self→remote) to get the
    // correct chain tip. getPrivateSession returns BOTH directions mixed together;
    // if the remote's last message (remote→self) is more recent, its sequence/hash
    // would be used as the starting point for self→remote, producing a wrong seq
    // and PreHash that breaks the hash chain.
    let current_msg = yield call(() => dbAPI.getLastPrivateMessage(self_address, pair_address))
    if (current_msg !== null) {
      session.current_sequence = current_msg.sequence
      session.current_hash = current_msg.hash
    }
    yield put(setCurrentSession(session))
    yield call(() => dbAPI.readPrivateSession(self_address, pair_address))
    // User is now viewing this chat — stop any in-progress tray flash.
    yield call(invoke, 'stop_message_flash')
    yield call(LoadSessionList)
    yield call(RefreshPrivateMessageList)
  } catch (e) {
    Logger.error('[LoadPrivateSession] failed with', payload.address, getErrorMessage(e))
  }
}

/**
 * Send a message in the current private chat session.
 */
export function* SendPrivateContent({ payload }: { payload: { content?: string | object } }): Generator<any, any, any> {
  try {
    const seed = yield select((state: import('../rootState').RootState) => state.User.Seed)
    if (!seed) {
      return
    }
    let timestamp = Date.now()
    const self_address = yield select((state: import('../rootState').RootState) => state.User.Address)
    const CurrentSession = yield select((state: import('../rootState').RootState) => state.Messenger.CurrentSession)
    if (!CurrentSession) {
      return
    }

    if (CurrentSession.aes_key !== undefined) {
      if (payload.content === undefined) {
        Logger.error('[SendPrivateContent] missing content, skipped')
        return
      }
      let content = AesEncrypt(payload.content, CurrentSession.aes_key)

      // Result intentionally unused today; the query still runs (behaviour unchanged).
      yield call(() => dbAPI.getLastConfirmPrivateMessage(CurrentSession.remote, self_address))
      const last_unconfirmed_msg = yield call(() =>
        dbAPI.getLastUnconfirmPrivateMessage(CurrentSession.remote, self_address)
      )
      let to_confirm_msg = null

      if (last_unconfirmed_msg !== null) {
        to_confirm_msg = {
          Sequence: last_unconfirmed_msg.sequence,
          Hash: last_unconfirmed_msg.hash
        }
      }

      if (to_confirm_msg !== null) {
        yield call(() => dbAPI.confirmPrivateMessage(CurrentSession.remote, self_address, to_confirm_msg.Sequence))
      }

      const msg_json = yield call(() =>
        mgAPI.genPrivateMessage(
          seed,
          CurrentSession.current_sequence + 1,
          CurrentSession.current_hash,
          to_confirm_msg,
          content,
          CurrentSession.remote,
          timestamp
        )
      )
      let hash = QuarterSHA512Message(msg_json)
      yield call(() =>
        dbAPI.addPrivateMessage(
          hash,
          self_address,
          CurrentSession.remote,
          CurrentSession.current_sequence + 1,
          CurrentSession.current_hash,
          payload.content,
          msg_json,
          timestamp,
          false,
          false,
          true,
          typeof payload.content === 'object'
        )
      )

      let tmp_session = { ...CurrentSession }
      tmp_session.current_sequence = CurrentSession.current_sequence + 1
      tmp_session.current_hash = hash
      yield put(setCurrentSession(tmp_session))

      // Append our own message instead of re-reading the whole conversation.
      const inserted = yield call(() => dbAPI.getPrivateMessageByHash(hash))
      if (inserted) {
        yield put(appendCurrentSessionMessage(inserted))
      }

      yield call(SendMessage, { msg: JSON.stringify(msg_json) })
    } else {
      ConsoleError('aeskey not ready...')
    }
  } catch (e) {
    Logger.error('[SendPrivateContent] failed:', getErrorMessage(e))
  }
}

export function* RefreshPrivateMessageList(): Generator<any, any, any> {
  try {
    const CurrentSession = yield select((state: import('../rootState').RootState) => state.Messenger.CurrentSession)
    if (!CurrentSession) {
      return
    }
    const self_address = yield select((state: import('../rootState').RootState) => state.User.Address)
    // Paged: only the newest MessagePageSize messages. Loading the whole
    // conversation here made an open chat O(n) on every refresh.
    const current_msg_list = yield call(() =>
      dbAPI.getPrivateSessionPage(self_address, CurrentSession.remote, { limit: MessagePageSize })
    )
    yield put(setCurrentSessionMessageList(current_msg_list))
  } catch (e) {
    Logger.error('[RefreshPrivateMessageList] failed:', getErrorMessage(e))
  }
}

/**
 * Scrollback: prepend the page of messages older than the oldest one on screen.
 * No-op when the loaded page is not full (we are already at the start of history).
 */
export function* LoadOlderPrivateMessages(): Generator<any, any, any> {
  try {
    const CurrentSession = yield select((state: import('../rootState').RootState) => state.Messenger.CurrentSession)
    if (!CurrentSession || CurrentSession.type !== SessionType.Private) {
      return
    }
    const loaded = yield select((state: import('../rootState').RootState) => state.Messenger.CurrentSessionMessageList)
    if (!loaded || loaded.length === 0) {
      return
    }
    const self_address = yield select((state: import('../rootState').RootState) => state.User.Address)
    const oldest = loaded[0]
    const older = yield call(() =>
      dbAPI.getPrivateSessionPage(self_address, CurrentSession.remote, {
        limit: MessagePageSize,
        beforeSignedAt: oldest.signed_at,
        beforeHash: oldest.hash
      })
    )
    if (older.length > 0) {
      yield put(prependCurrentSessionMessages(older))
    }
  } catch (e) {
    Logger.error('[LoadOlderPrivateMessages] failed:', getErrorMessage(e))
  }
}

export function* ShowForwardBulletin({ payload }: { payload: { Address?: string; Hash?: string; ObjectType?: number; Sequence?: number } }): Generator<any, any, any> {
  yield put(setForwardBulletin(payload))
  yield put(setForwardFlag(true))
}

export function* ForwardBulletin({ payload }: { payload: { session?: { address?: string; hash?: string; member?: string[]; name?: string; new_msg_count?: number; remote?: string; type: number; updated_at?: number } } }): Generator<any, any, any> {
  try {
    if (!payload.session) {
      return
    }
    yield put(setForwardFlag(false))
    yield call(LoadPrivateSession, { payload: payload.session })
    const forward_bulletin = yield select((state: import('../rootState').RootState) => state.Messenger.ForwardBulletin)
    yield call(SendPrivateContent, {
      payload: {
        content: forward_bulletin
      }
    })
    yield put(setFlashNoticeMessage({ message: `bulletin forward success`, duration: FLASH_DURATION_MS }))
  } catch (e) {
    Logger.error('[ForwardBulletin] failed:', getErrorMessage(e))
  }
}
