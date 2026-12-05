import { createAction } from '@reduxjs/toolkit'
import type { BulletinItem } from '@ripplemessenger/protocol'

// These are command actions dispatched from components/sagas to trigger
// saga workers. They do not have corresponding reducers.

/**
 * Extract the payload type of a createAction creator.
 * Infers from the return type (PayloadAction has a `payload` field) — robust under
 * strictFunctionTypes, unlike matching the call signature's optional parameter.
 */
export type PayloadOf<A> = A extends (payload: any) => infer R ? (R extends { payload: infer P } ? P : never) : never

// ==================== Server Management ====================
export const LoadServerList = createAction('LoadServerList')
export const ServerAdd = createAction<{ url?: string }>('ServerAdd')
export const ServerDel = createAction<{ url?: string }>('ServerDel')
export const ServerSetDefault = createAction<{ url?: string }>('ServerSetDefault')
export const ServerToggle = createAction<{ is_connect?: boolean; url?: string }>('ServerToggle')

// ==================== Bulletin Loading ====================
export const LoadPortalBulletin = createAction<{ page?: number }>('LoadPortalBulletin')
export const LoadAddressBulletin = createAction<{ address?: string; page?: number }>('LoadAddressBulletin')
export const RequestAddressBulletin = createAction<{ address?: string }>('RequestAddressBulletin')
export const LoadFollowBulletin = createAction<{ page?: number }>('LoadFollowBulletin')
export const LoadBookmarkBulletin = createAction<{ page?: number }>('LoadBookmarkBulletin')
export const LoadBulletin = createAction<{
  address?: string | null
  hash?: string | null
  sequence?: number
  to?: string | null
}>('LoadBulletin')
export const RequestRandomBulletin = createAction('RequestRandomBulletin')
export const RequestMediaBulletin = createAction<{ limit?: number }>('RequestMediaBulletin')
export const RequestServerAddress = createAction<{ page?: number; url?: string }>('RequestServerAddress')
export const RequestReplyBulletin = createAction<{ hash?: string; page?: number }>('RequestReplyBulletin')
export const RequestTagBulletin = createAction<{ page?: number; tag?: string[] }>('RequestTagBulletin')

// ==================== Avatar ====================
export const CheckAvatar = createAction<{ address: string }>('CheckAvatar')
export const SaveSelfAvatar = createAction<{ hash: string; size: number; timestamp: number }>('SaveSelfAvatar')

// ==================== File ====================
export const FetchBulletinFile = createAction<{ hash: string; size?: number }>('FetchBulletinFile')
export const SaveBulletinFile = createAction<{
  autoOpen?: boolean
  ext?: string
  hash: string
  name?: string
  revealOnly?: boolean
  size?: number
}>('SaveBulletinFile')
export const FetchPrivateChatFile = createAction<{ hash: string; size: number; remote: string; key?: string | null }>(
  'FetchPrivateChatFile'
)
export const FetchGroupChatFile = createAction<{ hash: string; size: number; group_hash: string; key?: string | null }>(
  'FetchGroupChatFile'
)
export const FetchChatFile = createAction<{ hash: string; size: number; key?: string }>('FetchChatFile')
export const SaveChatFile = createAction<{
  autoOpen?: boolean
  ext: string
  hash: string
  name: string
  revealOnly?: boolean
  size: number
}>('SaveChatFile')
export const CheckFileStatus = createAction<{ hash: string }>('CheckFileStatus')
export const GenerateVideoCover = createAction<{ hash: string }>('GenerateVideoCover')
export const VideoFeedPreload = createAction<{ items?: { hash: string; size: number }[] }>('VideoFeedPreload')

// ==================== Bulletin Publish ====================
export const PublishBulletin = createAction<{ content?: string }>('PublishBulletin')
export const BulletinTagAdd = createAction<{ tag_list?: string[] }>('BulletinTagAdd')
export const BulletinTagDel = createAction<{ Tag?: string }>('BulletinTagDel')
export const BulletinQuoteAdd = createAction<{ Address: string; Hash: string; Sequence: number }>('BulletinQuoteAdd')
export const BulletinQuoteDel = createAction<{ Hash?: string }>('BulletinQuoteDel')
export const BulletinFileAdd = createAction<{ file_path?: string; paste_staging?: boolean }>('BulletinFileAdd')
export const BulletinFileDel = createAction<{ Hash?: string }>('BulletinFileDel')
export const BulletinReply = createAction<{ Address: string; Hash: string; Sequence: number }>('BulletinReply')
export const BulletinQuote = createAction<{ Address: string; Hash: string; Sequence: number }>('BulletinQuote')
export const BulletinMarkToggle = createAction<{ hash?: string }>('BulletinMarkToggle')

// ==================== Bulletin Local ====================
export const UploadBulletin = createAction<{ json?: BulletinItem }>('UploadBulletin')

// ==================== Session ====================
export const LoadSessionList = createAction('LoadSessionList')
export const LoadCurrentSession = createAction<{
  address?: string
  hash?: string
  member?: string[]
  name?: string
  updated_at?: number
  type?: number
}>('LoadCurrentSession')
/** Scrollback: prepend the previous page of messages for the open session. */
export const LoadOlderMessages = createAction('LoadOlderMessages')

// ==================== File Send ====================
export const SendFile = createAction<{ file_path?: string; paste_staging?: boolean }>('SendFile')

// ==================== Chat ====================
export const SendContent = createAction<{ content?: string | Record<string, unknown> }>('SendContent')
export const ShowForwardBulletin = createAction<{
  Address?: string
  Hash?: string
  ObjectType?: number
  Sequence?: number
}>('ShowForwardBulletin')
export const ForwardBulletin = createAction<{
  session?: {
    address?: string
    hash?: string
    member?: string[]
    name?: string
    new_msg_count?: number
    remote?: string
    type: number
    updated_at?: number
  }
}>('ForwardBulletin')

// ==================== Group Compose ====================
export const ComposeMemberAdd = createAction<{ address?: string }>('ComposeMemberAdd')
export const ComposeMemberDel = createAction<{ address?: string }>('ComposeMemberDel')

// ==================== Group Management ====================
export const LoadGroupList = createAction('LoadGroupList')
export const CreateGroup = createAction<{ name?: string }>('CreateGroup')
export const DeleteGroup = createAction<{ hash?: string }>('DeleteGroup')
export const AcceptGroupRequest = createAction<{ hash: string }>('AcceptGroupRequest')

// ==================== Account (UserSaga) ====================
export const AccountAdd = createAction<{ address: string; cipher_data: string; salt: string }>('AccountAdd')
export const AccountDel = createAction<{ address: string }>('AccountDel')

// ==================== Contact (UserSaga) ====================
export const LoadContactList = createAction('LoadContactList')
export const ContactAdd = createAction<{ address: string; nickname: string }>('ContactAdd')
export const ContactDel = createAction<{ contact_address: string }>('ContactDel')
export const ContactToggleIsFollow = createAction<{ contact_address: string }>('ContactToggleIsFollow')
export const ContactToggleIsFriend = createAction<{ contact_address: string }>('ContactToggleIsFriend')

// ==================== Storage Management ====================
export const LoadStorageSummary = createAction('LoadStorageSummary')
export const LoadBulletinManagementList = createAction<{ addressFilter?: string; filter?: string; page?: number }>(
  'LoadBulletinManagementList'
)
export const DeleteBulletinItem = createAction<{ addressFilter?: string; filter?: string; hash?: string }>(
  'DeleteBulletinItem'
)
export const BulkDeleteBulletins = createAction<{ addressFilter?: string; filter?: string; hashes?: string[] }>(
  'BulkDeleteBulletins'
)
export const SearchBulletinManagementList = createAction<{
  addressFilter?: string
  filter?: string
  hasAttachment?: string
  page?: number
  query?: string
  tags?: string[]
}>('SearchBulletinManagementList')
export const SearchMessages = createAction<{ page?: number; query?: string }>('SearchMessages')
export const LoadBulletinManagementByTag = createAction<{ page?: number; tagName?: string }>(
  'LoadBulletinManagementByTag'
)
export const LoadAllTags = createAction('LoadAllTags')
export const FetchCooccurringTags = createAction<{ selectedTags?: string[] }>('FetchCooccurringTags')
export const LoadAllBulletinAddresses = createAction('LoadAllBulletinAddresses')
export const LoadFileManagementList = createAction<{ category: string; fileExt?: string; page?: number }>(
  'LoadFileManagementList'
)
export const DeleteFileItem = createAction<{ hash: string }>('DeleteFileItem')
export const ClearOrphanedFiles = createAction('ClearOrphanedFiles')
export const BulkDeleteFiles = createAction<{ hashes: string[] }>('BulkDeleteFiles')
export const ClearAvatarCache = createAction('ClearAvatarCache')

// ==================== Bulletin Management ====================
export const LoadBulletinManagement = createAction<{ filter?: string; page?: number }>('LoadBulletinManagement')
export const DeleteBulletin = createAction<{ filter?: string; hash?: string; page?: number }>('DeleteBulletin')
export const ClearAllBulletins = createAction('ClearAllBulletins')

// ==================== File Management ====================
export const LoadCachedFiles = createAction<{ category?: string; page?: number }>('LoadCachedFiles')
export const DeleteCachedFile = createAction<{ category?: string; hash?: string; page?: number }>('DeleteCachedFile')

// ==================== Bulletin File Ownership ====================
export const LoadBulletinFileList = createAction<{ fileExt?: string; ownership?: string; page?: number }>(
  'LoadBulletinFileList'
)
export const DeleteOthersFileReferences = createAction<{ hash: string }>('DeleteOthersFileReferences')
export const BulkDeleteOthersFileReferences = createAction<{ hashes?: string[] }>('BulkDeleteOthersFileReferences')
