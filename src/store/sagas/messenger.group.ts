import { all, call, delay, fork, put, select } from 'redux-saga/effects'
import { invoke } from '@tauri-apps/api/core'

import { SendMessage } from './messenger.core'
import { LoadSessionList } from './messenger.session'
import { dbAPI } from '../../db'
import { DefaultPartition, MessagePageSize, SessionType, FLASH_DURATION_MS } from '../../lib/AppConst'
import { AesEncrypt, QuarterSHA512Message, getErrorMessage, getErrorStack } from '../../lib/AppUtil'
import Logger from '../../lib/Logger'
import { mgAPI } from '../../lib/MessageGenerator'
import { GenesisHash, ObjectType, GroupMemberMax } from '../../lib/MessengerConst'
import { DHSequence } from '../../lib/MessengerUtil'
import type { GroupDeleteObject } from '@ripplemessenger/protocol'
import {
  setCurrentSession,
  setCurrentSessionMessageList,
  appendCurrentSessionMessage,
  prependCurrentSessionMessages,
  setComposeMemberList
} from '../slices/MessengerSlice'
import { setFlashNoticeMessage } from '../slices/CommonSlice'
import i18n from '../../i18n'

export function* RefreshGroupMessageList(): Generator<any, any, any> {
  try {
    const CurrentSession = yield select((state: import('../rootState').RootState) => state.Messenger.CurrentSession)
    if (!CurrentSession) {
      return
    }
    // Paged: newest MessagePageSize messages only (see messenger.private.js).
    const current_msg_list = yield call(() =>
      dbAPI.getGroupSessionPage(CurrentSession.hash, { limit: MessagePageSize })
    )
    yield put(setCurrentSessionMessageList(current_msg_list))
  } catch (e) {
    Logger.error('[RefreshGroupMessageList] failed:', getErrorMessage(e))
  }
}

/**
 * Scrollback for group chats: prepend the page older than what is on screen.
 */
export function* LoadOlderGroupMessages(): Generator<any, any, any> {
  try {
    const CurrentSession = yield select((state: import('../rootState').RootState) => state.Messenger.CurrentSession)
    if (!CurrentSession || CurrentSession.type !== SessionType.Group) {
      return
    }
    const loaded = yield select((state: import('../rootState').RootState) => state.Messenger.CurrentSessionMessageList)
    if (!loaded || loaded.length === 0) {
      return
    }
    const older = yield call(() =>
      dbAPI.getGroupSessionPage(CurrentSession.hash, {
        limit: MessagePageSize,
        beforeSignedAt: loaded[0].signed_at,
        beforeHash: loaded[0].hash
      })
    )
    if (older.length > 0) {
      yield put(prependCurrentSessionMessages(older))
    }
  } catch (e) {
    Logger.error('[LoadOlderGroupMessages] failed:', getErrorMessage(e))
  }
}

function* RequestGroupMessageSync({ payload }: { payload: { hash?: string } }): Generator<any, any, any> {
  try {
    const hash = payload.hash
    if (!hash) {
      return
    }
    const seed = yield select((state: import('../rootState').RootState) => state.User.Seed)
    if (!seed) {
      return
    }

    const latest_msg = yield call(() => dbAPI.getLastGroupMessage(hash))
    if (latest_msg) {
      const group_message_sync_request = yield call(() =>
        mgAPI.genGroupMessageSync(seed, hash, latest_msg.address, latest_msg.sequence)
      )
      yield call(SendMessage, { msg: JSON.stringify(group_message_sync_request) })
    } else {
      const address = yield select((state: import('../rootState').RootState) => state.User.Address)
      const group_message_sync_request = yield call(() => mgAPI.genGroupMessageSync(seed, hash, address, 0))
      yield call(SendMessage, { msg: JSON.stringify(group_message_sync_request) })
    }
  } catch (e) {
    Logger.error('[RequestGroupMessageSync] failed:', getErrorMessage(e))
  }
}

/**
 * Load a group chat session.
 */
export function* LoadGroupSession({ payload }: { payload: { hash?: string; name?: string; member?: string[]; updated_at?: number } }): Generator<any, any, any> {
  const hash = payload.hash
  const member = payload.member
  try {
    if (!hash || !member) {
      return
    }
    const seed = yield select((state: import('../rootState').RootState) => state.User.Seed)
    if (!seed) {
      return
    }
    const self_address = yield select((state: import('../rootState').RootState) => state.User.Address)
    let group_session: import('../rootState').CurrentSessionState = {
      type: SessionType.Group,
      hash: hash,
      name: payload.name,
      member: member,
      updated_at: payload.updated_at,
      current_sequence: 0,
      current_hash: GenesisHash
    }
    if (member.includes(self_address)) {
      const current_group_msg = yield call(() => dbAPI.getMemberLastGroupMessage(hash, self_address))
      if (current_group_msg !== null) {
        group_session.current_sequence = current_group_msg.sequence
        group_session.current_hash = current_group_msg.hash
      }
      yield put(setCurrentSession(group_session))
      yield call(() => dbAPI.readGroupSession(hash))
      // User is now viewing this group chat — stop any in-progress tray flash.
      yield call(invoke, 'stop_message_flash')
      yield call(LoadSessionList)
      yield call(RefreshGroupMessageList)
      yield call(RequestGroupMessageSync, { payload: { hash: group_session.hash } })
    }
  } catch (e) {
    Logger.error('[LoadGroupSession] failed for', hash, getErrorMessage(e))
  }
}

/**
 * Encrypt and send a group message to a single member.
 */
function* SendGroupMessageToMember(group_hash: string, self_address: string, member: string, msg_json: Record<string, unknown>, seed: string, timestamp: number): Generator<any, any, any> {
  try {
    if (member === self_address) {
      return
    }
    const tmp_msg_json = JSON.parse(JSON.stringify(msg_json))
    const ecdh_sequence = DHSequence(DefaultPartition, timestamp, self_address, member)
    let ecdh = yield call(() => dbAPI.getHandshake(self_address, member, DefaultPartition, ecdh_sequence))

    if (ecdh === null) {
      Logger.info('[SendGroupMessageToMember] no ECDH, initiating handshake for', member)
      yield call(InitHandshake, { ecdh_sequence, pair_address: member })
      // Wait for handshake to complete (up to 3 seconds)
      for (let retry = 0; retry < 6; retry++) {
        yield call(delay, 500)
        ecdh = yield call(() => dbAPI.getHandshake(self_address, member, DefaultPartition, ecdh_sequence))
        if (ecdh && ecdh.aes_key) {
          Logger.info('[SendGroupMessageToMember] handshake ready for', member, 'after', retry + 1, 'retries')
          break
        }
      }
      if (!ecdh || !ecdh.aes_key) {
        Logger.error('[SendGroupMessageToMember] handshake timeout for', member)
        return
      }
    } else if (ecdh.aes_key === null) {
      Logger.info('[SendGroupMessageToMember] aes_key null, sending handshake for', member)
      yield fork(SendMessage, { msg: JSON.stringify(ecdh.self_json) })
      // Wait for handshake response (up to 3 seconds)
      for (let retry = 0; retry < 6; retry++) {
        yield call(delay, 500)
        ecdh = yield call(() => dbAPI.getHandshake(self_address, member, DefaultPartition, ecdh_sequence))
        if (ecdh && ecdh.aes_key) {
          Logger.info('[SendGroupMessageToMember] handshake ready for', member, 'after', retry + 1, 'retries')
          break
        }
      }
      if (!ecdh || !ecdh.aes_key) {
        Logger.error('[SendGroupMessageToMember] handshake timeout for', member)
        return
      }
    }

    Logger.info('[SendGroupMessageToMember] sending to', member)
    const encrypt_content = AesEncrypt(tmp_msg_json.Content, ecdh.aes_key)
    tmp_msg_json.Content = encrypt_content
    delete tmp_msg_json['ObjectType']
    delete tmp_msg_json['GroupHash']
    const group_msg_list_json = yield call(() =>
      mgAPI.genGroupMessageList(seed, group_hash, member, [tmp_msg_json], timestamp)
    )
    yield call(SendMessage, { msg: JSON.stringify(group_msg_list_json) })
    Logger.info('[SendGroupMessageToMember] sent to', member)
  } catch (e) {
    Logger.error('[SendGroupMessageToMember] failed for', member, getErrorMessage(e))
  }
}

/**
 * Send a message in the current group chat session.
 */
export function* SendGroupContent({ payload }: { payload: { content?: string | Record<string, unknown> } }): Generator<any, any, any> {
  try {
    const seed = yield select((state: import('../rootState').RootState) => state.User.Seed)
    if (!seed) {
      return
    }
    let timestamp = Date.now()
    const content = payload.content
    if (typeof content !== 'string' || content === '') {
      return
    }
    const self_address = yield select((state: import('../rootState').RootState) => state.User.Address)
    const CurrentSession = yield select((state: import('../rootState').RootState) => state.Messenger.CurrentSession)
    if (!CurrentSession) {
      return
    }

    // Refuse to send in a deleted group
    const group = yield call(() => dbAPI.getGroupByHash(CurrentSession.hash))
    if (group !== null && group.delete_json !== null) {
      yield put(setFlashNoticeMessage({ message: i18n.t('group.deleted'), duration: FLASH_DURATION_MS }))
      return
    }

    // Result intentionally unused today (kept for parity with the private-chat
    // flow); the query still runs, so behaviour is unchanged.
    yield call(() => dbAPI.getLastConfirmGroupMessage(CurrentSession.hash, self_address))
    const last_unconfirm_message_group_list = yield call(() =>
      dbAPI.getLastUnconfirmGroupMessage(CurrentSession.hash, self_address)
    )
    let to_confirm_group_msg = null

    if (last_unconfirm_message_group_list !== null) {
      to_confirm_group_msg = {
        Address: last_unconfirm_message_group_list.address,
        Sequence: last_unconfirm_message_group_list.sequence,
        Hash: last_unconfirm_message_group_list.hash
      }
    }

    if (to_confirm_group_msg !== null) {
      yield call(() =>
        dbAPI.confirmGroupMessage(CurrentSession.hash, to_confirm_group_msg.Address, to_confirm_group_msg.Sequence)
      )
    }

    const group_msg_json = yield call(() =>
      mgAPI.genGroupMessage(
        seed,
        CurrentSession.hash,
        CurrentSession.current_sequence + 1,
        CurrentSession.current_hash,
        to_confirm_group_msg,
        content,
        timestamp
      )
    )
    let group_msg_hash = QuarterSHA512Message(group_msg_json)
    yield call(() =>
      dbAPI.addGroupMessage(
        group_msg_hash,
        CurrentSession.hash,
        self_address,
        CurrentSession.current_sequence + 1,
        CurrentSession.current_hash,
        payload.content,
        group_msg_json,
        group_msg_json.Timestamp,
        false,
        false,
        true,
        typeof payload.content === 'object'
      )
    )
    let tmp_group_session = { ...CurrentSession }
    tmp_group_session.current_sequence = CurrentSession.current_sequence + 1
    tmp_group_session.current_hash = group_msg_hash
    yield put(setCurrentSession(tmp_group_session))

    // Append our own message instead of re-reading the whole group history.
    const inserted_group_msg = yield call(() => dbAPI.getGroupMessageByHash(CurrentSession.hash, group_msg_hash))
    if (inserted_group_msg) {
      yield put(appendCurrentSessionMessage(inserted_group_msg))
    }

    // Send to all members concurrently
    yield all(
      (tmp_group_session.member ?? []).map((member: string) =>
        fork(SendGroupMessageToMember, CurrentSession.hash, self_address, member, group_msg_json, seed, timestamp)
      )
    )

    // Refresh session list so updated_at reflects the new message
    yield call(LoadSessionList)
  } catch (e) {
    Logger.error('[SendGroupContent] failed:', getErrorMessage(e))
  }
}

export function* ComposeMemberAdd({ payload }: { payload: { address?: string } }): Generator<any, any, any> {
  try {
    if (!payload.address) {
      return
    }
    const address = yield select((state: import('../rootState').RootState) => state.User.Address)
    const old_list = yield select((state: import('../rootState').RootState) => state.Messenger.ComposeMemberList) || []
    let new_list = [...old_list]
    new_list = new_list.filter((member: string) => member !== payload.address)
    new_list.unshift(payload.address)
    new_list = new_list.filter((member: string) => member !== address)
    if (new_list.length > GroupMemberMax) {
      new_list = new_list.slice(0, GroupMemberMax)
    }
    yield put(setComposeMemberList(new_list))
  } catch (e) {
    Logger.error('[ComposeMemberAdd] failed:', getErrorMessage(e))
  }
}

export function* ComposeMemberDel({ payload }: { payload: { address?: string } }): Generator<any, any, any> {
  try {
    if (!payload.address) {
      return
    }
    const old_list = yield select((state: import('../rootState').RootState) => state.Messenger.ComposeMemberList) || []
    let new_list = [...old_list]
    new_list = new_list.filter((member: string) => member !== payload.address)
    yield put(setComposeMemberList(new_list))
  } catch (e) {
    Logger.error('[ComposeMemberDel] failed:', getErrorMessage(e))
  }
}

export function* CreateGroup(action: { payload: { name?: string } }): Generator<any, any, any> {
  try {
    const name = action.payload.name
    if (!name) {
      Logger.warn('[CreateGroup] no name, aborting')
      return
    }
    Logger.info('[CreateGroup] START', { name })
    const seed = yield select((state: import('../rootState').RootState) => state.User.Seed)
    if (!seed) {
      Logger.warn('[CreateGroup] no seed, aborting')
      return
    }
    const address = yield select((state: import('../rootState').RootState) => state.User.Address)
    const member = yield select((state: import('../rootState').RootState) => state.Messenger.ComposeMemberList)

    let hash = QuarterSHA512Message({
      created_by: address,
      Member: member,
      Random: crypto.getRandomValues(new Uint32Array(1))[0] / 4294967295
    })
    let json = yield call(() => mgAPI.genGroupCreate(seed, hash, name, member))
    let result = yield call(() =>
      dbAPI.createGroup(json.Hash, name, address, json.Member, json.Timestamp, json, true)
    )
    Logger.info('[CreateGroup] dbAPI.createGroup result:', result)
    if (result) {
      let group_response = {
        ObjectType: ObjectType.GroupList,
        List: [json]
      }
      yield call(SendMessage, { msg: JSON.stringify(group_response) })
      Logger.info('[CreateGroup] calling LoadSessionList')
      yield call(LoadSessionList)
      Logger.info('[CreateGroup] calling LoadGroupList')
      yield call(LoadGroupList)
      Logger.info('[CreateGroup] LoadGroupList done')
    }
    yield put(setComposeMemberList([]))
    Logger.info('[CreateGroup] COMPLETE')
  } catch (e) {
    Logger.error('[CreateGroup] failed:', getErrorMessage(e), getErrorStack(e))
  }
}

export function* DeleteGroup(action: { payload: { hash?: string } }): Generator<any, any, any> {
  try {
    const hash = action.payload.hash
    if (!hash) {
      Logger.warn('[DeleteGroup] no hash, aborting')
      return
    }
    Logger.info('[DeleteGroup] START', { hash })
    const seed = yield select((state: import('../rootState').RootState) => state.User.Seed)
    if (!seed) {
      Logger.warn('[DeleteGroup] no seed, aborting')
      return
    }
    const address = yield select((state: import('../rootState').RootState) => state.User.Address)
    const group = yield call(() => dbAPI.getGroupByHash(hash))
    Logger.info(
      '[DeleteGroup] found group:',
      group ? 'yes' : 'no',
      'created_by match:',
      group?.created_by === address,
      'already deleted:',
      group?.delete_json !== null
    )

    let delete_json: GroupDeleteObject | null = null
    if (group !== null && group.created_by === address && group.delete_json === null) {
      const generated = yield call(() => mgAPI.genGroupDelete(seed, hash))
      delete_json = generated
      const result = yield call(() => dbAPI.updateGroupDelete(hash, generated))
      Logger.info('[DeleteGroup] dbAPI.updateGroupDelete result:', result)
    } else {
      Logger.warn('[DeleteGroup] group check failed — skipping DB update', {
        group: !!group,
        createdByMatch: group?.created_by === address,
        alreadyDeleted: group?.delete_json !== null
      })
    }

    // Always refresh after delete attempt, regardless of DB result
    if (delete_json) {
      let group_response = {
        ObjectType: ObjectType.GroupList,
        List: [delete_json]
      }
      yield call(SendMessage, { msg: JSON.stringify(group_response) })
    }
    Logger.info('[DeleteGroup] calling LoadSessionList')
    yield call(LoadSessionList)
    Logger.info('[DeleteGroup] calling LoadGroupList')
    yield call(LoadGroupList)
    Logger.info('[DeleteGroup] LoadGroupList done')
    Logger.info('[DeleteGroup] COMPLETE')
  } catch (e) {
    Logger.error('[DeleteGroup] failed:', getErrorMessage(e), getErrorStack(e))
  }
}

export function* GroupSync(payload: { key?: string | null }): Generator<any, any, any> {
  try {
    const seed = yield select((state: import('../rootState').RootState) => state.User.Seed)
    if (!seed) {
      return
    }
    const group_sync_request = yield call(() => mgAPI.genGroupSync(seed))
    yield call(SendMessage, { key: payload.key, msg: JSON.stringify(group_sync_request) })
  } catch (e) {
    Logger.error('[GroupSync] failed:', getErrorMessage(e))
  }
}

// Cross-module imports resolved at saga runtime (not module load) —
// MessengerSaga re-exports LoadGroupList; messenger.private exports InitHandshake.
import { InitHandshake } from './messenger.private'
import { LoadGroupList } from './MessengerSaga'
