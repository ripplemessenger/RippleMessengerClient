import { call, put, select } from 'redux-saga/effects'
import {
  ServerAdd as ServerAddAction,
  ServerDel as ServerDelAction,
  ServerSetDefault as ServerSetDefaultAction,
  ServerToggle as ServerToggleAction,
  LoadCurrentSession as LoadCurrentSessionAction,
  SendContent as SendContentAction,
  AcceptGroupRequest as AcceptGroupRequestAction,
  PayloadOf
} from './messenger.actions'
import Logger from '../../lib/Logger'
import { DefaultServer } from '../../lib/MessengerConst'
import { SessionType } from '../../lib/AppConst'
import { setGroupRequestList, setGroupList, updateMessengerConnStatus, setServerList } from '../slices/MessengerSlice'
import { dbAPI } from '../../db'

// ==================== Re-exports (backward compatibility) ====================
// External consumers (UserSaga, TaskSaga, store/index, messenger.group, messenger.file)
// import symbols from this file. They are defined in the messenger.* modules.

export { watchMessenger } from './messenger.watcher'

export { LoadSessionList } from './messenger.session'

export {
  SyncPrivateMessage,
  InitHandshake,
  LoadPrivateSession,
  SendPrivateContent,
  RefreshPrivateMessageList,
  LoadOlderPrivateMessages,
  ShowForwardBulletin,
  ForwardBulletin,
} from './messenger.private'

export {
  RefreshGroupMessageList,
  LoadOlderGroupMessages,
  LoadGroupSession,
  SendGroupContent,
  ComposeMemberAdd,
  ComposeMemberDel,
  CreateGroup,
  DeleteGroup,
  GroupSync,
} from './messenger.group'

export {
  FetchBulletinFile,
  SaveBulletinFile,
  FetchPrivateChatFile,
  FetchGroupChatFile,
  FetchChatFile,
  SaveChatFile,
  SendFile,
} from './messenger.file'

export {
  CacheBulletin,
  UploadBulletin,
  CheckAvatar,
  SaveSelfAvatar,
  AvatarRequest,
  RequestAvatarFile,
  RequestNextBulletin,
  LoadPortalBulletin,
  RefreshPortalBulletin,
  LoadMineBulletinSequence,
  LoadAddressBulletin,
  FetchFollowBulletin,
  LoadFollowBulletin,
  RefreshFollowBulletin,
  LoadBookmarkBulletin,
  LoadBulletin,
  RequestRandomBulletin,
  RequestServerAddress,
  RequestReplyBulletin,
  RequestTagBulletin,
  PublishBulletin,
  BulletinTagAdd,
  BulletinTagDel,
  BulletinQuoteAdd,
  BulletinQuoteDel,
  BulletinReply,
  BulletinQuote,
  saveLocalFile,
  BulletinFileAdd,
  BulletinFileDel,
  BulletinMarkToggle,
  SubscribeFollow,
} from './messenger.bulletin'

export {
  LoadStorageSummary,
  LoadBulletinManagementList,
  DeleteBulletinItem,
  BulkDeleteBulletins,
  LoadFileManagementList,
  DeleteFileItem,
  ClearOrphanedFiles,
  LoadAllTags,
  LoadAllBulletinAddresses,
} from './messenger.storage'

// Core messaging (needed by LoadServerList below)
import { ConnectServer } from './messenger.core'

// Private/Group session handlers (needed by dispatchers below)
// Already re-exported above; importing locally for direct use.
import { LoadPrivateSession, SendPrivateContent, LoadOlderPrivateMessages } from './messenger.private'
import { LoadGroupSession, SendGroupContent, LoadOlderGroupMessages } from './messenger.group'
import { getErrorMessage } from '../../lib/AppUtil'

// ==================== Server Management ====================

export function* LoadServerList(): Generator<any, any, any> {
  try {
    let server_list = yield call(() => dbAPI.getAllServers())
    if (server_list.length === 0) {
      const timestamp = Date.now()
      yield call(() => dbAPI.addServer(DefaultServer, timestamp))
      yield call(() => dbAPI.toggleServerConnect(DefaultServer, true, timestamp))
      server_list.push({
        key: DefaultServer,
        url: DefaultServer,
        updated_at: timestamp,
        is_connect: true
      })
    } else {
      for (let i = 0; i < server_list.length; i++) {
        let server = { ...server_list[i], key: server_list[i].url }
        server_list[i] = server
      }
    }
    yield put(setServerList(server_list))
    yield call(ConnectServer)
  } catch (e) {
    Logger.error('[LoadServerList] failed:', getErrorMessage(e))
  }
}

export function* UpdateConnStatus(action: { key?: string; status?: number | string }): Generator<any, any, any> {
  try {
    const key = action.key
    if (!key || action.status === undefined) {
      return
    }
    const ConnsStatus = yield select(state => state.Messenger.ConnsStatus)
    let tmp = { ...ConnsStatus }
    tmp[key] = action.status
    yield put(updateMessengerConnStatus(tmp))
  } catch (e) {
    Logger.error('[UpdateConnStatus] failed:', getErrorMessage(e))
  }
}

export function* ServerAdd({ payload }: { payload: PayloadOf<typeof ServerAddAction> }): Generator<any, any, any> {
  try {
    const url = payload.url
    if (!url) return
    const server = yield call(() => dbAPI.getServerByURL(url))
    if (server === null) {
      yield call(() => dbAPI.addServer(url, Date.now()))
      yield call(() => dbAPI.updateServerPriority())
      yield call(LoadServerList)
    }
  } catch (e) {
    Logger.error('[ServerAdd] failed:', getErrorMessage(e))
  }
}

export function* ServerDel({ payload }: { payload: PayloadOf<typeof ServerDelAction> }): Generator<any, any, any> {
  try {
    const url = payload.url
    if (!url) return
    yield call(() => dbAPI.deleteServer(url))
    yield call(LoadServerList)
  } catch (e) {
    Logger.error('[ServerDel] failed:', getErrorMessage(e))
  }
}

export function* ServerSetDefault({ payload }: { payload: PayloadOf<typeof ServerSetDefaultAction> }): Generator<any, any, any> {
  try {
    const url = payload.url
    if (!url) return
    yield call(() => dbAPI.updateServerDefault(url))
    yield call(() => dbAPI.updateServerPriority())
    yield call(LoadServerList)
  } catch (e) {
    Logger.error('[ServerSetDefault] failed:', getErrorMessage(e))
  }
}

export function* ServerToggle({ payload }: { payload: PayloadOf<typeof ServerToggleAction> }): Generator<any, any, any> {
  try {
    const url = payload.url
    const is_connect = payload.is_connect
    if (!url || is_connect === undefined) return
    yield call(() => dbAPI.toggleServerConnect(url, is_connect, Date.now()))
    yield call(LoadServerList)
  } catch (e) {
    Logger.error('[ServerToggle] failed:', getErrorMessage(e))
  }
}

// ==================== Session Dispatcher ====================

/**
 * Route session load to the appropriate private/group handler.
 */
export function* LoadCurrentSession({ payload }: { payload: PayloadOf<typeof LoadCurrentSessionAction> }): Generator<any, any, any> {
  try {
    if (payload.type === SessionType.Private) {
      yield call(LoadPrivateSession, { payload })
    } else if (payload.type === SessionType.Group) {
      yield call(LoadGroupSession, { payload })
    }
  } catch (e) {
    Logger.error('[LoadCurrentSession] failed:', getErrorMessage(e))
  }
}

/**
 * Route content send to the appropriate private/group handler.
 */
export function* SendContent({ payload }: { payload: PayloadOf<typeof SendContentAction> }): Generator<any, any, any> {
  try {
    const CurrentSession = yield select(state => state.Messenger.CurrentSession)
    if (CurrentSession.type === SessionType.Private) {
      yield call(SendPrivateContent, { payload })
    } else if (CurrentSession.type === SessionType.Group) {
      yield call(SendGroupContent, { payload })
    }
  } catch (e) {
    Logger.error('[SendContent] failed:', getErrorMessage(e))
  }
}

/**
 * Scrollback dispatcher: load the previous page for whichever session is open.
 */
export function* LoadOlderMessages(): Generator<any, any, any> {
  try {
    const CurrentSession = yield select(state => state.Messenger.CurrentSession)
    if (!CurrentSession) {
      return
    }
    if (CurrentSession.type === SessionType.Private) {
      yield call(LoadOlderPrivateMessages)
    } else if (CurrentSession.type === SessionType.Group) {
      yield call(LoadOlderGroupMessages)
    }
  } catch (e) {
    Logger.error('[LoadOlderMessages] failed:', getErrorMessage(e))
  }
}

// ==================== Group List ====================

export function* LoadGroupList(): Generator<any, any, any> {
  try {
    const address = yield select(state => state.User.Address)
    let group_list: import('../rootState').GroupRow[] = yield call(() => dbAPI.getGroups())
    group_list = group_list.filter((g) => g.is_accepted === true && (g.created_by === address || g.member.includes(address)))
    yield put(setGroupList({ group_list: group_list, address: address }))
  } catch (e) {
    Logger.error('[LoadGroupList] failed:', getErrorMessage(e))
  }
}

export function* LoadGroupRequestList(): Generator<any, any, any> {
  try {
    const address = yield select(state => state.User.Address)
    let group_list: import('../rootState').GroupRow[] = yield call(() => dbAPI.getGroups())
    group_list = group_list.filter((g) => g.is_accepted === false && (g.created_by === address || g.member.includes(address)))
    yield put(setGroupRequestList(group_list))
  } catch (e) {
    Logger.error('[LoadGroupRequestList] failed:', getErrorMessage(e))
  }
}

export function* AcceptGroupRequest({ payload }: { payload: PayloadOf<typeof AcceptGroupRequestAction> }): Generator<any, any, any> {
  try {
    const address = yield select(state => state.User.Address)
    const group_request = yield call(() => dbAPI.getGroupByHash(payload.hash))
    if (group_request !== null && group_request.is_accepted === false && (group_request.created_by === address || group_request.member.includes(address))) {
      yield call(() => dbAPI.acceptGroupRequest(payload.hash))
      yield call(LoadGroupRequestList)
      yield call(LoadGroupList)
    }
  } catch (e) {
    Logger.error('[AcceptGroupRequest] failed:', getErrorMessage(e))
  }
}
