import { fork, takeEvery, takeLatest } from 'redux-saga/effects'

// redux-saga's takeEvery/takeLatest typings require the handler to accept a
// redux Action ({ type: string }), but our handlers are typed as accepting the
// action's payload-only shape. This identity wrapper keeps the overloads
// satisfied; the handler bodies keep their precise types and runtime behavior.
const payloadOnly = <P>(fn: (action: { payload: P }) => Generator<any, any, any>) =>
  (action: { type: string; payload: P }) => fn(action)

// WebSocket listener
import { WebsocketListener } from './messenger.ws'

// Action creators for saga commands
import {
  LoadServerList as LoadServerListAction,
  ServerAdd,
  ServerDel,
  ServerSetDefault,
  ServerToggle,
  LoadPortalBulletin,
  LoadAddressBulletin,
  RequestAddressBulletin,
  LoadFollowBulletin,
  LoadBookmarkBulletin,
  LoadBulletin,
  RequestRandomBulletin,
  RequestMediaBulletin,
  RequestServerAddress,
  RequestReplyBulletin,
  RequestTagBulletin,
  CheckAvatar,
  SaveSelfAvatar,
  FetchBulletinFile,
  SaveBulletinFile,
  FetchPrivateChatFile,
  FetchGroupChatFile,
  FetchChatFile,
  SaveChatFile,
  CheckFileStatus,
  GenerateVideoCover,
  VideoFeedPreload,
  PublishBulletin,
  BulletinTagAdd,
  BulletinTagDel,
  BulletinQuoteAdd,
  BulletinQuoteDel,
  BulletinFileAdd,
  BulletinFileDel,
  BulletinReply,
  BulletinQuote,
  BulletinMarkToggle,
  UploadBulletin,
  LoadSessionList as LoadSessionListAction,
  LoadCurrentSession,
  LoadOlderMessages,
  SendFile,
  SendContent,
  ShowForwardBulletin,
  ForwardBulletin,
  ComposeMemberAdd,
  ComposeMemberDel,
  CreateGroup,
  DeleteGroup,
  AcceptGroupRequest,
  LoadGroupList as LoadGroupListAction,
  LoadStorageSummary,
  LoadBulletinManagementList,
  DeleteBulletinItem,
  BulkDeleteBulletins,
  SearchBulletinManagementList,
  SearchMessages,
  LoadBulletinManagementByTag,
  LoadAllTags,
  FetchCooccurringTags,
  LoadAllBulletinAddresses,
  LoadFileManagementList,
  DeleteFileItem,
  ClearOrphanedFiles,
  BulkDeleteFiles,
  ClearAvatarCache,
  LoadBulletinFileList,
  DeleteOthersFileReferences,
  BulkDeleteOthersFileReferences,
  LoadBulletinManagement,
  DeleteBulletin,
  ClearAllBulletins,
  LoadCachedFiles,
  DeleteCachedFile
} from './messenger.actions'

// Bulletin & avatar
import {
  UploadBulletin as UploadBulletinHandler,
  CheckAvatar as CheckAvatarHandler,
  SaveSelfAvatar as SaveSelfAvatarHandler,
  LoadPortalBulletin as LoadPortalBulletinHandler,
  LoadAddressBulletin as LoadAddressBulletinHandler,
  LoadFollowBulletin as LoadFollowBulletinHandler,
  LoadBookmarkBulletin as LoadBookmarkBulletinHandler,
  LoadBulletin as LoadBulletinHandler,
  RequestRandomBulletin as RequestRandomBulletinHandler,
  RequestMediaBulletin as RequestMediaBulletinHandler,
  RequestServerAddress as RequestServerAddressHandler,
  RequestReplyBulletin as RequestReplyBulletinHandler,
  RequestTagBulletin as RequestTagBulletinHandler,
  PublishBulletin as PublishBulletinHandler,
  BulletinTagAdd as BulletinTagAddHandler,
  BulletinTagDel as BulletinTagDelHandler,
  BulletinQuoteAdd as BulletinQuoteAddHandler,
  BulletinQuoteDel as BulletinQuoteDelHandler,
  BulletinReply as BulletinReplyHandler,
  BulletinQuote as BulletinQuoteHandler,
  BulletinFileAdd as BulletinFileAddHandler,
  BulletinFileDel as BulletinFileDelHandler,
  BulletinMarkToggle as BulletinMarkToggleHandler,
  RequestNextBulletin as RequestNextBulletinHandler
} from './messenger.bulletin'

// Session management
import { LoadSessionList } from './messenger.session'

// File transfer
import {
  FetchBulletinFile as FetchBulletinFileHandler,
  SaveBulletinFile as SaveBulletinFileHandler,
  FetchPrivateChatFile as FetchPrivateChatFileHandler,
  FetchGroupChatFile as FetchGroupChatFileHandler,
  FetchChatFile as FetchChatFileHandler,
  SaveChatFile as SaveChatFileHandler,
  CheckFileStatus as CheckFileStatusHandler,
  SendFile as SendFileHandler
} from './messenger.file'

// Video cover generation
import { GenerateVideoCover as GenerateVideoCoverHandler } from './messenger.cover'

// Video feed preload queue
import { VideoFeedPreload as VideoFeedPreloadHandler } from './messenger.video'

// Private chat
import {
  ShowForwardBulletin as ShowForwardBulletinHandler,
  ForwardBulletin as ForwardBulletinHandler
} from './messenger.private'

// Group chat
import {
  ComposeMemberAdd as ComposeMemberAddHandler,
  ComposeMemberDel as ComposeMemberDelHandler,
  CreateGroup as CreateGroupHandler,
  DeleteGroup as DeleteGroupHandler
} from './messenger.group'

// Storage management
import {
  LoadStorageSummary as LoadStorageSummaryHandler,
  LoadBulletinManagementList as LoadBulletinManagementListHandler,
  DeleteBulletinItem as DeleteBulletinItemHandler,
  BulkDeleteBulletins as BulkDeleteBulletinsHandler,
  SearchBulletinManagementList as SearchBulletinManagementListHandler,
  SearchMessagesHandler,
  LoadBulletinManagementByTag as LoadBulletinManagementByTagHandler,
  LoadAllTags as LoadAllTagsHandler,
  FetchCooccurringTagsHandler,
  LoadAllBulletinAddresses as LoadAllBulletinAddressesHandler,
  LoadFileManagementList as LoadFileManagementListHandler,
  DeleteFileItem as DeleteFileItemHandler,
  ClearOrphanedFiles as ClearOrphanedFilesHandler,
  BulkDeleteFiles as BulkDeleteFilesHandler,
  ClearAvatarCache as ClearAvatarCacheHandler,
  LoadBulletinFileList as LoadBulletinFileListHandler,
  DeleteOthersFileReferences as DeleteOthersFileReferencesHandler,
  BulkDeleteOthersFileReferences as BulkDeleteOthersFileReferencesHandler
} from './messenger.storage'

// Bulletin & File management (simpler API)
import {
  LoadBulletinManagement as LoadBulletinManagementHandler,
  DeleteBulletin as DeleteBulletinHandler,
  ClearAllBulletins as ClearAllBulletinsHandler,
  LoadCachedFiles as LoadCachedFilesHandler,
  DeleteCachedFile as DeleteCachedFileHandler
} from './messenger.bulletin'

// Server management & session dispatchers (defined in MessengerSaga.js)
import {
  LoadServerList,
  LoadGroupList,
  ServerAdd as ServerAddHandler,
  ServerDel as ServerDelHandler,
  ServerSetDefault as ServerSetDefaultHandler,
  ServerToggle as ServerToggleHandler,
  LoadCurrentSession as LoadCurrentSessionHandler,
  LoadOlderMessages as LoadOlderMessagesHandler,
  SendContent as SendContentHandler,
  AcceptGroupRequest as AcceptGroupRequestHandler
} from './MessengerSaga'

export { WebsocketListener } from './messenger.ws'

/**
 * Root messenger watcher.
 * Registers all takeEvery/takeLatest sagas and forks the WebSocket listener.
 */
export function* watchMessenger(): Generator<any, any, any> {
  yield fork(WebsocketListener)

  // Server management
  yield takeLatest(LoadServerListAction.type, payloadOnly(LoadServerList))
  yield takeLatest(ServerAdd.type, payloadOnly(ServerAddHandler))
  yield takeLatest(ServerDel.type, payloadOnly(ServerDelHandler))
  yield takeLatest(ServerSetDefault.type, payloadOnly(ServerSetDefaultHandler))
  yield takeLatest(ServerToggle.type, payloadOnly(ServerToggleHandler))

  // Bulletin loading
  yield takeEvery(LoadPortalBulletin.type, payloadOnly(LoadPortalBulletinHandler))
  yield takeEvery(LoadAddressBulletin.type, payloadOnly(LoadAddressBulletinHandler))
  yield takeEvery(RequestAddressBulletin.type, payloadOnly(RequestNextBulletinHandler))
  yield takeEvery(LoadFollowBulletin.type, payloadOnly(LoadFollowBulletinHandler))
  yield takeEvery(LoadBookmarkBulletin.type, payloadOnly(LoadBookmarkBulletinHandler))
  yield takeLatest(LoadBulletin.type, payloadOnly(LoadBulletinHandler))
  yield takeLatest(RequestRandomBulletin.type, payloadOnly(RequestRandomBulletinHandler))
  yield takeLatest(RequestMediaBulletin.type, payloadOnly(RequestMediaBulletinHandler))
  yield takeLatest(RequestServerAddress.type, payloadOnly(RequestServerAddressHandler))
  yield takeLatest(RequestReplyBulletin.type, payloadOnly(RequestReplyBulletinHandler))
  yield takeLatest(RequestTagBulletin.type, payloadOnly(RequestTagBulletinHandler))

  // Avatar
  yield takeEvery(CheckAvatar.type, payloadOnly(CheckAvatarHandler))
  yield takeLatest(SaveSelfAvatar.type, payloadOnly(SaveSelfAvatarHandler))

  // File
  yield takeLatest(FetchBulletinFile.type, payloadOnly(FetchBulletinFileHandler))
  yield takeLatest(SaveBulletinFile.type, payloadOnly(SaveBulletinFileHandler))
  yield takeLatest(FetchPrivateChatFile.type, payloadOnly(FetchPrivateChatFileHandler))
  yield takeLatest(FetchGroupChatFile.type, payloadOnly(FetchGroupChatFileHandler))
  yield takeLatest(FetchChatFile.type, payloadOnly(FetchChatFileHandler))
  yield takeLatest(SaveChatFile.type, payloadOnly(SaveChatFileHandler))
  // takeEvery: many ChatFileLink components mount at once, each must be served
  yield takeEvery(CheckFileStatus.type, payloadOnly(CheckFileStatusHandler))
  // takeEvery: video cover generation is idempotent (skips if cover exists)
  yield takeEvery(GenerateVideoCover.type, payloadOnly(GenerateVideoCoverHandler))
  // takeEvery: feed preload may be requested for several hashes at once
  yield takeEvery(VideoFeedPreload.type, payloadOnly(VideoFeedPreloadHandler))

  // Bulletin publish
  yield takeLatest(PublishBulletin.type, payloadOnly(PublishBulletinHandler))
  yield takeLatest(BulletinTagAdd.type, payloadOnly(BulletinTagAddHandler))
  yield takeLatest(BulletinTagDel.type, payloadOnly(BulletinTagDelHandler))
  yield takeLatest(BulletinQuoteAdd.type, payloadOnly(BulletinQuoteAddHandler))
  yield takeLatest(BulletinQuoteDel.type, payloadOnly(BulletinQuoteDelHandler))
  yield takeEvery(BulletinFileAdd.type, payloadOnly(BulletinFileAddHandler))
  yield takeLatest(BulletinFileDel.type, payloadOnly(BulletinFileDelHandler))
  yield takeLatest(BulletinReply.type, payloadOnly(BulletinReplyHandler))
  yield takeLatest(BulletinQuote.type, payloadOnly(BulletinQuoteHandler))

  yield takeLatest(BulletinMarkToggle.type, payloadOnly(BulletinMarkToggleHandler))

  yield takeLatest(UploadBulletin.type, payloadOnly(UploadBulletinHandler))

  // Session
  yield takeLatest(LoadSessionListAction.type, payloadOnly(LoadSessionList))
  yield takeLatest(LoadCurrentSession.type, payloadOnly(LoadCurrentSessionHandler))
  yield takeLatest(LoadOlderMessages.type, payloadOnly(LoadOlderMessagesHandler))
  yield takeEvery(SendFile.type, payloadOnly(SendFileHandler))

  // Chat
  yield takeEvery(SendContent.type, payloadOnly(SendContentHandler))
  yield takeLatest(ShowForwardBulletin.type, payloadOnly(ShowForwardBulletinHandler))
  yield takeLatest(ForwardBulletin.type, payloadOnly(ForwardBulletinHandler))

  // Group
  yield takeLatest(ComposeMemberAdd.type, payloadOnly(ComposeMemberAddHandler))
  yield takeLatest(ComposeMemberDel.type, payloadOnly(ComposeMemberDelHandler))
  yield takeLatest(CreateGroup.type, payloadOnly(CreateGroupHandler))
  yield takeLatest(DeleteGroup.type, payloadOnly(DeleteGroupHandler))
  yield takeLatest(AcceptGroupRequest.type, payloadOnly(AcceptGroupRequestHandler))
  yield takeLatest(LoadGroupListAction.type, payloadOnly(LoadGroupList))

  // Storage management
  yield takeLatest(LoadStorageSummary.type, payloadOnly(LoadStorageSummaryHandler))
  yield takeLatest(LoadBulletinManagementList.type, payloadOnly(LoadBulletinManagementListHandler))
  yield takeLatest(DeleteBulletinItem.type, payloadOnly(DeleteBulletinItemHandler))
  yield takeLatest(BulkDeleteBulletins.type, payloadOnly(BulkDeleteBulletinsHandler))
  yield takeLatest(SearchBulletinManagementList.type, payloadOnly(SearchBulletinManagementListHandler))
  yield takeLatest(SearchMessages.type, payloadOnly(SearchMessagesHandler))
  yield takeLatest(LoadBulletinManagementByTag.type, payloadOnly(LoadBulletinManagementByTagHandler))
  yield takeLatest(LoadAllTags.type, payloadOnly(LoadAllTagsHandler))
  yield takeLatest(FetchCooccurringTags.type, payloadOnly(FetchCooccurringTagsHandler))
  yield takeLatest(LoadAllBulletinAddresses.type, payloadOnly(LoadAllBulletinAddressesHandler))
  yield takeLatest(LoadFileManagementList.type, payloadOnly(LoadFileManagementListHandler))
  yield takeLatest(DeleteFileItem.type, payloadOnly(DeleteFileItemHandler))
  yield takeLatest(ClearOrphanedFiles.type, payloadOnly(ClearOrphanedFilesHandler))
  yield takeLatest(BulkDeleteFiles.type, payloadOnly(BulkDeleteFilesHandler))
  yield takeLatest(ClearAvatarCache.type, payloadOnly(ClearAvatarCacheHandler))

  // Bulletin file ownership management
  yield takeLatest(LoadBulletinFileList.type, payloadOnly(LoadBulletinFileListHandler))
  yield takeLatest(DeleteOthersFileReferences.type, payloadOnly(DeleteOthersFileReferencesHandler))
  yield takeLatest(BulkDeleteOthersFileReferences.type, payloadOnly(BulkDeleteOthersFileReferencesHandler))

  // Bulletin management
  yield takeEvery(LoadBulletinManagement.type, payloadOnly(LoadBulletinManagementHandler))
  yield takeLatest(DeleteBulletin.type, payloadOnly(DeleteBulletinHandler))
  yield takeLatest(ClearAllBulletins.type, payloadOnly(ClearAllBulletinsHandler))

  // File management
  yield takeEvery(LoadCachedFiles.type, payloadOnly(LoadCachedFilesHandler))
  yield takeLatest(DeleteCachedFile.type, payloadOnly(DeleteCachedFileHandler))
}
