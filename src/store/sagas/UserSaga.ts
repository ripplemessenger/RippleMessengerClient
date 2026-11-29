import { all, call, fork, put, select, takeLatest } from 'redux-saga/effects'

// redux-saga's takeLatest typings require the handler to accept a redux
// Action ({ type: string }), but our handlers are typed as accepting the
// action's payload-only shape. This identity wrapper keeps the overloads
// satisfied; the handler bodies keep their precise types and runtime behavior.
const payloadOnly = <P>(fn: (action: { payload: P }) => Generator<any, any, any>) =>
  (action: { type: string; payload: P }) => fn(action)
import { invoke } from '@tauri-apps/api/core'
import * as rippleKeyPairs from 'ripple-keypairs'

import { dbAPI } from '../../db'
import Logger from '../../lib/Logger'
import { disconnectAllWebsockets } from '../../lib/WebsocketUtil'
import { clearMessageGenerator } from '../../lib/MessageGenerator'
import { setFileRequestList, safeFork } from './messenger.core'
import { PostAddress } from '../../lib/MessengerConst'
import { SessionType } from '../../lib/AppConst'
import {
  setCurrentSession,
  setGroupList,
  setSessionList,
  setPortalBulletinList,
  setRandomBulletinList,
  setAddressBulletinList,
  setFollowBulletinList,
  setBookmarkBulletinList,
  setDisplayBulletin,
  setDisplayBulletinReplyList,
  setPublishTagList,
  setPublishQuoteList,
  setPublishFileList,
  setForwardBulletin,
  setServerAddressList,
  setTagBulletinList,
  setSearchTagList,
  setBulletinAddress
} from '../slices/MessengerSlice'
import {
  loadAccountListStart,
  loadAccountListSuccess,
  loginStart,
  loginSuccess,
  logoutStart,
  setContactList,
  setFollowList,
  setFriendList,
  setUserError
} from '../slices/UserSlice'
import {
  AccountAdd as AccountAddAction,
  AccountDel as AccountDelAction,
  ContactAdd as ContactAddAction,
  ContactDel as ContactDelAction,
  ContactToggleIsFollow as ContactToggleIsFollowAction,
  ContactToggleIsFriend as ContactToggleIsFriendAction,
  LoadContactList as LoadContactListAction,
  PayloadOf
} from './messenger.actions'
import {
  LoadGroupList,
  LoadGroupRequestList,
  LoadMineBulletinSequence,
  LoadServerList,
  RefreshPortalBulletin,
  SubscribeFollow
} from './MessengerSaga'
import { LoadSessionList } from './messenger.session'
import { FetchFollowBulletin } from './messenger.bulletin'
import { getErrorMessage } from '../../lib/AppUtil'

function* handleLogin({ payload }: { payload: { seed: string; address: string | null } }): Generator<any, any, any> {
  try {
    let nickname = ''
    const address = payload.address
    if (address) {
      const contact = yield call(() => dbAPI.getContactByAddress(address))
      if (contact !== null) {
        nickname = contact.nickname
      }
      yield call(() => dbAPI.updateAccountUpdatedAt(address, Date.now()))
    }
    yield put(loginSuccess({ seed: payload.seed, address: payload.address, nickname: nickname }))

    // Set sync server pubkey for auth verification
    try {
      const keypair = rippleKeyPairs.deriveKeypair(payload.seed)
      yield call(() => invoke('set_sync_pubkey', { pubkey: keypair.publicKey }))
    } catch (e) {
      console.warn('[SyncServer] set_sync_pubkey failed:', getErrorMessage(e))
    }

    // Parallelize independent data loads
    yield all([
      call(loadContactList),
      call(LoadMineBulletinSequence),
      call(RefreshPortalBulletin),
      call(LoadGroupRequestList)
    ])

    // LoadGroupList must complete before LoadSessionList (reads GroupList from store)
    yield call(LoadGroupList)
    yield call(LoadSessionList)

    const contact_list = yield select((state: import('../rootState').RootState) => state.User.ContactList)
    if (contact_list.length === 0) {
      yield call(addContact, { payload: { address: PostAddress, nickname: 'London' } })
      yield call(toggleContactFollow, { payload: { contact_address: PostAddress } })
    }
    yield call(LoadServerList)
  } catch (e) {
    Logger.error('[handleLogin] failed for', payload.address, getErrorMessage(e))
    yield put(setUserError(getErrorMessage(e)))
  }
}

function* handleLogout(): Generator<any, any, any> {
  try {
    localStorage.removeItem('Seed')
    localStorage.removeItem('Address')
    yield put(setContactList({ contact_list: [], contact_map: {} }))
    yield put(setFollowList([]))
    yield put(setFriendList([]))
    yield put(setSessionList([]))
    yield put(setGroupList({ group_list: [] }))
    yield put(setCurrentSession(null))
    // Clear all bulletin-related state
    yield put(setPortalBulletinList({ List: [], Page: 1, TotalPage: 1 }))
    yield put(setRandomBulletinList([]))
    yield put(setAddressBulletinList({ List: [], Page: 1, TotalPage: 1 }))
    yield put(setFollowBulletinList({ List: [], Page: 1, TotalPage: 1 }))
    yield put(setBookmarkBulletinList({ List: [], Page: 1, TotalPage: 1 }))
    yield put(setDisplayBulletin(null))
    yield put(setDisplayBulletinReplyList({ List: [], Page: 1, TotalPage: 1 }))
    yield put(setPublishTagList([]))
    yield put(setPublishQuoteList([]))
    yield put(setPublishFileList([]))
    yield put(setForwardBulletin(null))
    yield put(setServerAddressList({ List: [], Page: 1, TotalPage: 1 }))
    yield put(setTagBulletinList({ List: [], Page: 1, TotalPage: 1 }))
    yield put(setSearchTagList([]))
    yield put(setBulletinAddress(null))
    setFileRequestList([])
    clearMessageGenerator()
    yield call(disconnectAllWebsockets)
  } catch (e) {
    Logger.error('[handleLogout] failed:', getErrorMessage(e))
  }
}

// Account
function* loadAccountList(): Generator<any, any, any> {
  try {
    let account_list = yield call(() => dbAPI.getAllAccounts())
    yield put(loadAccountListSuccess({ account_list: account_list }))
  } catch (e) {
    Logger.error('[loadAccountList] failed:', getErrorMessage(e))
  }
}

function* addAccount({ payload }: { payload: PayloadOf<typeof AccountAddAction> }): Generator<any, any, any> {
  try {
    let local_account = yield call(() => dbAPI.getAccountByAddress(payload.address))
    if (local_account !== null) {
      yield call(() => dbAPI.updateAccount(payload.address, payload.salt, payload.cipher_data, Date.now()))
    } else {
      yield call(() => dbAPI.addAccount(payload.address, payload.salt, payload.cipher_data, Date.now()))
    }
    yield put(loadAccountListStart())
  } catch (e) {
    Logger.error('[addAccount] failed:', getErrorMessage(e))
  }
}

function* delAccount({ payload }: { payload: PayloadOf<typeof AccountDelAction> }): Generator<any, any, any> {
  try {
    let account = yield call(() => dbAPI.getAccountByAddress(payload.address))
    if (account !== null) {
      yield call(() => dbAPI.deleteAccountByAddress(payload.address))
      yield put(loadAccountListStart())
    }
  } catch (e) {
    Logger.error('[delAccount] failed:', getErrorMessage(e))
  }
}

// Contact
function* loadContactList(): Generator<any, any, any> {
  try {
    const address = yield select((state: import('../rootState').RootState) => state.User.Address)
    let tmp_contact_list = yield call(() => dbAPI.getAllContacts())
    let tmp_follow_list = yield call(() => dbAPI.getMyFollows(address))
    let tmp_friend_list = yield call(() => dbAPI.getMyFriends(address))
    let contact_list: import('../rootState').ContactRow[] = []
    let contact_map: Record<string, string> = {}
    let follow_list: string[] = []
    let friend_list: string[] = []

    const followSet = new Set(tmp_follow_list.map((f: { remote: string }) => f.remote))
    const friendSet = new Set(tmp_friend_list.map((f: { remote: string }) => f.remote))

    for (let i = 0; i < tmp_contact_list.length; i++) {
      let contact = tmp_contact_list[i]
      if (address !== contact.address) {
        contact_map[contact.address] = contact.nickname
        const isFollow = followSet.has(contact.address)
        const isFriend = friendSet.has(contact.address)
        if (isFollow) {
          follow_list.push(contact.address)
        }
        if (isFriend) {
          friend_list.push(contact.address)
        }
        contact_list.push({ ...contact, is_follow: isFollow, is_friend: isFriend })
      }
    }
    yield put(setContactList({ contact_list: contact_list, contact_map: contact_map }))
    yield put(setFollowList(follow_list))
    yield fork(safeFork, SubscribeFollow)
    yield put(setFriendList(friend_list))
  } catch (e) {
    Logger.error('[loadContactList] failed:', getErrorMessage(e))
  }
}

function* addContact({ payload }: { payload: PayloadOf<typeof ContactAddAction> }): Generator<any, any, any> {
  try {
    let contact = yield call(() => dbAPI.getContactByAddress(payload.address))
    if (contact === null) {
      yield call(dbAPI.addContact, payload.address, payload.nickname, Date.now())
    } else {
      yield call(dbAPI.updateContactNickname, payload.address, payload.nickname, Date.now())
    }
    yield call(loadContactList)
  } catch (e) {
    Logger.error('[addContact] failed:', getErrorMessage(e))
  }
}

function* delContact({ payload }: { payload: PayloadOf<typeof ContactDelAction> }): Generator<any, any, any> {
  try {
    yield call(dbAPI.deleteContactByAddress, payload.contact_address)
    yield call(loadContactList)
  } catch (e) {
    Logger.error('[delContact] failed:', getErrorMessage(e))
  }
}

function* toggleContactFollow({ payload }: { payload: PayloadOf<typeof ContactToggleIsFollowAction> }): Generator<any, any, any> {
  try {
    const address = yield select((state: import('../rootState').RootState) => state.User.Address)
    const contact_address = payload.contact_address
    const follow = yield call(() => dbAPI.getFollow(address, contact_address))
    let didAddFollow = false
    if (follow !== null) {
      yield call(() => dbAPI.deleteFollow(address, contact_address))
    } else {
      yield call(() => dbAPI.addFollow(address, contact_address, Date.now()))
      didAddFollow = true
    }
    yield call(loadContactList)
    // After adding a follow, fetch that user's bulletins immediately
    if (didAddFollow) {
      yield fork(safeFork, FetchFollowBulletin)
    }
  } catch (e) {
    Logger.error('[toggleContactFollow] failed:', getErrorMessage(e))
  }
}

function* toggleContactFriend({ payload }: { payload: PayloadOf<typeof ContactToggleIsFriendAction> }): Generator<any, any, any> {
  try {
    const address = yield select((state: import('../rootState').RootState) => state.User.Address)
    const session_list_old: import('../rootState').SessionEntry[] = yield select(
      (state: import('../rootState').RootState) => state.Messenger.SessionList
    )
    const contact_address = payload.contact_address
    const friend = yield call(() => dbAPI.getFriend(address, contact_address))
    if (friend !== null) {
      yield call(() => dbAPI.deleteFriend(address, contact_address))
      yield put(setSessionList(session_list_old.filter((s) => s.address !== contact_address)))
    } else {
      yield call(() => dbAPI.addFriend(address, contact_address, Date.now()))
      yield put(
        setSessionList([
          ...session_list_old,
          { type: SessionType.Private, address: contact_address, new_msg_count: 0, updated_at: Date.now() }
        ])
      )
    }
    yield call(loadContactList)
    yield call(LoadSessionList)
  } catch (e) {
    Logger.error('[toggleContactFriend] failed:', getErrorMessage(e))
  }
}

export function* watchUser(): Generator<any, any, any> {
  yield takeLatest(loginStart.type, payloadOnly(handleLogin))
  yield takeLatest(logoutStart.type, payloadOnly(handleLogout))

  yield takeLatest(loadAccountListStart.type, payloadOnly(loadAccountList))
  yield takeLatest(AccountAddAction.type, payloadOnly(addAccount))
  yield takeLatest(AccountDelAction.type, payloadOnly(delAccount))

  yield takeLatest(LoadContactListAction.type, payloadOnly(loadContactList))
  yield takeLatest(ContactAddAction.type, payloadOnly(addContact))
  yield takeLatest(ContactDelAction.type, payloadOnly(delContact))
  yield takeLatest(ContactToggleIsFollowAction.type, payloadOnly(toggleContactFollow))
  yield takeLatest(ContactToggleIsFriendAction.type, payloadOnly(toggleContactFriend))
}
