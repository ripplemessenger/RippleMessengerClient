import { createSelector } from '@reduxjs/toolkit'
import type { RootState } from './store/rootState'

// Root slice accessors
export const selectMessenger = (state: RootState) => state.Messenger
export const selectUser = (state: RootState) => state.User
export const selectCommon = (state: RootState) => state.Common
export const selectUserAddress = (state: RootState) => state.User.Address

// ── Leaf-level field accessors (Messenger slice) ──
// Each selector only invalidates when its own field changes.
const selectMessengerConnStatusField = (state: RootState) => state.Messenger.MessengerConnStatus
const selectConnsStatus = (state: RootState) => state.Messenger.ConnsStatus
const selectPortalBulletinList = (state: RootState) => state.Messenger.PortalBulletinList
const selectPortalBulletinPage = (state: RootState) => state.Messenger.PortalBulletinPage
const selectPortalBulletinTotalPage = (state: RootState) => state.Messenger.PortalBulletinTotalPage
const selectShowPublishFlag = (state: RootState) => state.Messenger.ShowPublishFlag
const selectShowForwardFlag = (state: RootState) => state.Messenger.ShowForwardFlag
const selectShowPasteFlag = (state: RootState) => state.Messenger.ShowPasteFlag
const selectFollowBulletinList = (state: RootState) => state.Messenger.FollowBulletinList
const selectFollowBulletinPage = (state: RootState) => state.Messenger.FollowBulletinPage
const selectFollowBulletinTotalPage = (state: RootState) => state.Messenger.FollowBulletinTotalPage
const selectBookmarkBulletinList = (state: RootState) => state.Messenger.BookmarkBulletinList
const selectBookmarkBulletinPage = (state: RootState) => state.Messenger.BookmarkBulletinPage
const selectBookmarkBulletinTotalPage = (state: RootState) => state.Messenger.BookmarkBulletinTotalPage
const selectTagBulletinList = (state: RootState) => state.Messenger.TagBulletinList
const selectTagBulletinPage = (state: RootState) => state.Messenger.TagBulletinPage
const selectTagBulletinTotalPage = (state: RootState) => state.Messenger.TagBulletinTotalPage
// Exported for SearchTagItem; used internally by selectTagBulletins
export const selectSearchTagList = (state: RootState) => state.Messenger.SearchTagList
const selectAddressBulletinList = (state: RootState) => state.Messenger.AddressBulletinList
const selectAddressBulletinPage = (state: RootState) => state.Messenger.AddressBulletinPage
const selectAddressBulletinTotalPage = (state: RootState) => state.Messenger.AddressBulletinTotalPage
const selectBulletinAddress = (state: RootState) => state.Messenger.BulletinAddress

// Display bulletin + reply data
const selectDisplayBulletin = (state: RootState) => state.Messenger.DisplayBulletin
const selectDisplayBulletinReplyList = (state: RootState) => state.Messenger.DisplayBulletinReplyList
const selectDisplayBulletinReplyPage = (state: RootState) => state.Messenger.DisplayBulletinReplyPage
const selectDisplayBulletinReplyTotalPage = (state: RootState) => state.Messenger.DisplayBulletinReplyTotalPage

// Server address page data
const selectServerAddressPage = (state: RootState) => state.Messenger.ServerAddressPage
const selectServerAddressTotalPage = (state: RootState) => state.Messenger.ServerAddressTotalPage
const selectServerAddressList = (state: RootState) => state.Messenger.ServerAddressList

// Group tab fields
const selectGroupRequestList = (state: RootState) => state.Messenger.GroupRequestList
const selectComposeMemberList = (state: RootState) => state.Messenger.ComposeMemberList
const selectGroupList = (state: RootState) => state.Messenger.GroupList

// Server list + connections — ServerNetworkSection
const selectServerList = (state: RootState) => state.Messenger.ServerList

// ── Leaf-level field accessors (User slice) ──
const selectUserIsAuth = (state: RootState) => state.User.IsAuth
const selectUserNickname = (state: RootState) => state.User.Nickname
const selectUserSeed = (state: RootState) => state.User.Seed
const selectUserAccountList = (state: RootState) => state.User.AccountList
const selectContactList = (state: RootState) => state.User.ContactList
const selectContactMap = (state: RootState) => state.User.ContactMap

// ── Leaf-level field accessors (Common slice) ──
const selectFlashNoticeMessage = (state: RootState) => state.Common.FlashNoticeMessage
const selectFlashNoticeDuration = (state: RootState) => state.Common.FlashNoticeDuration
const selectDisplayJsonField = (state: RootState) => state.Common.DisplayJson
// Exported directly — single-leaf selector, no need for createSelector wrapper
export const selectDisplayJsonOption = (state: RootState) => state.Common.DisplayJsonOption

// Connection status — used by Header, ConnectionStatusBanner, useBulletinLoad
export const selectMessengerConnStatus = (state: RootState) => state.Messenger.MessengerConnStatus

// Connected server count derived from ConnsStatus — used by ServerNetworkSection
export const selectConnectedServerCount = createSelector([selectConnsStatus], (conns) => {
  if (!conns) return 0
  return Object.values(conns).filter((status) => status === WebSocket.OPEN).length
})

// Total new message count — leaf accessor already gives us the number
export const selectTotalNewMessages = (state: RootState) => state.Messenger.SessionNewMsgCount || 0

// Portal bulletin list with pagination — most visited page
export const selectPortalBulletins = createSelector(
  [selectPortalBulletinList, selectPortalBulletinPage, selectPortalBulletinTotalPage],
  (list, page, totalPage) => ({
    list: list || [],
    page: page || 1,
    totalPage: totalPage || 1
  })
)

// Portal publish UI flags — used by PortalPage
export const selectPublishFlags = createSelector(
  [selectShowPublishFlag, selectShowForwardFlag, selectShowPasteFlag],
  (showPublish, showForward, showPaste) => ({
    showPublish,
    showForward,
    showPaste
  })
)

// Follow bulletin list with pagination
export const selectFollowBulletins = createSelector(
  [selectFollowBulletinList, selectFollowBulletinPage, selectFollowBulletinTotalPage],
  (list, page, totalPage) => ({
    list: list || [],
    page: page || 1,
    totalPage: totalPage || 1
  })
)

// Bookmark bulletin list with pagination
export const selectBookmarkBulletins = createSelector(
  [selectBookmarkBulletinList, selectBookmarkBulletinPage, selectBookmarkBulletinTotalPage],
  (list, page, totalPage) => ({
    list: list || [],
    page: page || 1,
    totalPage: totalPage || 1
  })
)

// Tag bulletin list with pagination and search tags
export const selectTagBulletins = createSelector(
  [selectTagBulletinList, selectTagBulletinPage, selectTagBulletinTotalPage, selectSearchTagList],
  (list, page, totalPage, searchTags) => ({
    list: list || [],
    page: page || 1,
    totalPage: totalPage || 1,
    searchTags: searchTags || []
  })
)

// Address bulletin list with pagination
export const selectAddressBulletins = createSelector(
  [selectAddressBulletinList, selectAddressBulletinPage, selectAddressBulletinTotalPage, selectBulletinAddress],
  (list, page, totalPage, address) => ({
    list: list || [],
    page: page || 1,
    totalPage: totalPage || 1,
    address
  })
)

// Random bulletin list
export const selectRandomBulletins = (state: RootState) => state.Messenger.RandomBulletinList || []

// Chat session data — simple field accessors
export const selectChatSessions = (state: RootState) => state.Messenger.SessionList || []
export const selectCurrentSession = (state: RootState) => state.Messenger.CurrentSession
export const selectCurrentSessionMessages = (state: RootState) => state.Messenger.CurrentSessionMessageList || []
export const selectGroupMembers = (state: RootState) => state.Messenger.GroupMemberMap || {}

// Flash notice state — used by MainLayout
export const selectFlashNotice = createSelector(
  [selectFlashNoticeMessage, selectFlashNoticeDuration],
  (message, duration) => ({
    message,
    duration: duration || 0
  })
)

// JSON display modal state — used by MainLayout and JsonDiv
export const selectDisplayJson = createSelector(
  [selectDisplayJsonField, selectDisplayJsonOption],
  (json, isExpand) => ({
    json,
    isExpand
  })
)

// ─── Combined memoized selectors for page components ───

// BulletinAddressPage — address bulletins + publish/forward flags + connection status + bulletin address
export const selectBulletinAddressData = createSelector(
  [
    selectAddressBulletinList,
    selectAddressBulletinTotalPage,
    selectAddressBulletinPage,
    selectBulletinAddress,
    selectShowPublishFlag,
    selectShowForwardFlag,
    selectMessengerConnStatusField
  ],
  (list, totalPage, page, address, showPublish, showForward, connStatus) => ({
    AddressBulletinList: list || [],
    AddressBulletinTotalPage: totalPage || 0,
    AddressBulletinPage: page || 1,
    BulletinAddress: address,
    ShowPublishFlag: showPublish,
    ShowForwardFlag: showForward,
    MessengerConnStatus: connStatus
  })
)

// BulletinViewPage — display bulletin + replies with pagination
export const selectDisplayBulletins = createSelector(
  [
    selectDisplayBulletin,
    selectDisplayBulletinReplyList,
    selectDisplayBulletinReplyPage,
    selectDisplayBulletinReplyTotalPage
  ],
  (bulletin, replyList, replyPage, replyTotalPage) => ({
    DisplayBulletin: bulletin,
    DisplayBulletinReplyList: replyList || [],
    DisplayBulletinReplyPage: replyPage || 1,
    DisplayBulletinReplyTotalPage: replyTotalPage || 0
  })
)

// Group data — group requests + compose members + group list (used by ContactPage)
export const selectGroupData = createSelector(
  [selectGroupRequestList, selectComposeMemberList, selectGroupList],
  (requests, composeMembers, groups) => ({
    GroupRequestList: requests || [],
    ComposeMemberList: composeMembers || [],
    GroupList: groups || []
  })
)

// ProfileSection — user profile fields
export const selectUserTabMe = createSelector(
  [selectUserAddress, selectUserNickname, selectUserSeed, selectUserAccountList],
  (address, nickname, seed, accounts) => ({
    Address: address,
    Nickname: nickname,
    Seed: seed,
    AccountList: accounts || []
  })
)

// ServerAddressPage — server address list with pagination
export const selectServerAddressData = createSelector(
  [selectServerAddressList, selectServerAddressPage, selectServerAddressTotalPage],
  (list, page, totalPage) => ({
    ServerAddressList: list || [],
    ServerAddressPage: page || 1,
    ServerAddressTotalPage: totalPage || 0
  })
)

// ServerNetworkSection — server list + connection statuses
export const selectServerNetworkData = createSelector([selectServerList, selectConnsStatus], (servers, conns) => ({
  ServerList: servers || [],
  ConnsStatus: conns || {}
}))

// AvatarName — Address + ContactMap for nickname lookup
export const selectAvatarNameData = createSelector([selectUserAddress, selectContactMap], (address, contactMap) => ({
  Address: address,
  ContactMap: contactMap || {}
}))

// AuthProvider — IsAuth only
export const selectIsAuth = (state: RootState) => state.User.IsAuth

// BulletinForward — SessionList
// (selectChatSessions already exists and returns SessionList)

// ContactPage — ContactList
export const selectTabContactData = createSelector([selectContactList], (contacts) => ({
  ContactList: contacts || []
}))

// Leaf-level field accessors for storage management
const selectStorageSummary = (state: RootState) => state.Messenger.StorageSummary
const selectBulletinManagementList = (state: RootState) => state.Messenger.BulletinManagementList
const selectBulletinManagementPage = (state: RootState) => state.Messenger.BulletinManagementPage
const selectBulletinManagementTotalPage = (state: RootState) => state.Messenger.BulletinManagementTotalPage
const selectFileManagementList = (state: RootState) => state.Messenger.FileManagementList
const selectFileManagementPage = (state: RootState) => state.Messenger.FileManagementPage
const selectFileManagementTotalPage = (state: RootState) => state.Messenger.FileManagementTotalPage
const selectFileManagementOwnership = (state: RootState) => state.Messenger.FileManagementOwnership
const selectAllTagsList = (state: RootState) => state.Messenger.AllTagsList
const selectCooccurringTagsList = (state: RootState) => state.Messenger.CooccurringTagsList
const selectAllBulletinAddressesList = (state: RootState) => state.Messenger.AllBulletinAddressesList
const selectMessageSearchList = (state: RootState) => state.Messenger.MessageSearchList
const selectMessageSearchPage = (state: RootState) => state.Messenger.MessageSearchPage
const selectMessageSearchTotalPage = (state: RootState) => state.Messenger.MessageSearchTotalPage

export { selectAllTagsList, selectCooccurringTagsList, selectAllBulletinAddressesList }

// Storage summary
export { selectStorageSummary }

// Bulletin management data with pagination
export const selectBulletinManagementData = createSelector(
  [selectBulletinManagementList, selectBulletinManagementPage, selectBulletinManagementTotalPage],
  (list, page, totalPage) => ({ list: list || [], page: page || 1, totalPage: totalPage || 1 })
)

// Message search data with pagination
export const selectMessageSearchData = createSelector(
  [selectMessageSearchList, selectMessageSearchPage, selectMessageSearchTotalPage],
  (list, page, totalPage) => ({ list: list || [], page: page || 1, totalPage: totalPage || 1 })
)

// File management data with pagination + ownership filter
export const selectFileManagementData = createSelector(
  [selectFileManagementList, selectFileManagementPage, selectFileManagementTotalPage, selectFileManagementOwnership],
  (list, page, totalPage, ownership) => ({
    list: list || [],
    page: page || 1,
    totalPage: totalPage || 1,
    ownership: ownership || 'others'
  })
)

// OpenPage — IsAuth + AccountList + Seed
export const selectOpenPageData = createSelector(
  [selectUserIsAuth, selectUserAccountList, selectUserSeed],
  (isAuth, accounts, seed) => ({
    IsAuth: isAuth,
    AccountList: accounts || [],
    Seed: seed
  })
)
