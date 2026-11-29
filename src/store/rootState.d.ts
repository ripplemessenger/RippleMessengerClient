/**
 * RootState — the shape of the Redux store.
 *
 * Hand-written rather than inferred. The store is built with `configureStore` from
 * `src/store/index.ts`; the slices are TypeScript but parameterize their reducers
 * as `PayloadAction<any>`, so an `infer`-based `ReturnType` helper degrades to
 * `any` and silently accepts wrong assignments (verified —
 * `const n: number = state.AppBaseDir` compiled without error). Explicit interfaces
 * fail loudly instead.
 *
 * The field lists mirror each slice's `initialState` in `src/store/slices/`, which
 * is the source of truth: the `state.<slice>.<field>` accesses in src/
 * were checked against it when this file was written. A newly added slice field must
 * be added here too — that is the point.
 */

/**
 * Confirmation dialog state, as set by `setConfirmPopup(...)` in
 * ContactPage / setting sections: `{ Content, Message, Result, Params? }`.
 * `Result` starts as false and is flipped to true by ConfirmDiv on confirm.
 */
export interface ConfirmPopupState {
  Content: string
  Message: string
  Result: boolean
  Params?: Record<string, string>
}

/** `src/store/slices/CommonSlice.js` — UI state. */
export interface CommonState {
  AppBaseDir: string | null
  ConfirmPopup: ConfirmPopupState | null
  FlashNoticeMessage: string | null
  FlashNoticeDuration: number
  DisplayJson: string | null
  DisplayJsonOption: boolean
  WindowFocused: boolean
  CurrentRoute: string
}

/** `src/store/slices/UserSlice.js` — account and social graph. */
export interface UserState {
  IsAuth: boolean
  Seed: string | null
  Address: string | null
  Nickname: string | null
  UserError: string | null
  AccountList: AccountRow[]
  ContactList: ContactRow[]
  ContactMap: Record<string, string>
  FollowList: string[]
  FriendList: string[]
}

/** An incoming group-invite request row. */
export interface GroupRequestRow {
  hash: string
  name?: string
  created_by?: string
  member?: string[]
  created_at?: number
}

/** A group record as stored in state (from db/groups.js + create/delete json). */
export interface GroupRow {
  hash: string
  name?: string
  member: string[]
  created_by?: string
  delete_json?: unknown
  create_json?: unknown
  is_accepted?: boolean
  created_at?: number
  updated_at?: number
}

/** A private/group chat message after parseMessageCommon(). */
export interface ChatMessageRow {
  hash: string
  /** String from SQLite; replaced in place by an object after safeJsonParseMsg(). */
  json?: any
  sequence: number
  /** Object when is_object, otherwise plain text. */
  content: any
  is_object: boolean
  is_marked: boolean
  is_confirmed: boolean
  is_readed: boolean
  sour?: string
  dest?: string
  /** Group message sender address (private rows use `sour`). */
  address?: string
  group_hash?: string
  signed_at: number
  marked_at?: number
}

/** A contact row (contact record + derived is_follow / is_friend flags). */
export interface ContactRow {
  address: string
  nickname?: string
  is_follow?: boolean
  is_friend?: boolean
  updated_at?: number
}

/** A stored account entry. */
export interface AccountRow {
  address: string
  nickname?: string
  salt?: string
  cipher_data?: string
  updated_at?: number
}

/**
 * A message-search result row (see searchMessages in db/messages.js):
 * `msg_type` decides which of peer/peer_name or sender/sender_name are set.
 */
export interface MessageSearchEntry {
  msg_type: string
  peer: string
  peer_name?: string | null
  sender: string
  sender_name?: string | null
  signed_at: number
  content_preview?: string | null
}

/** One entry of the bulletin address filter (address + optional nickname). */
export interface BulletinAddressEntry {
  address: string
  nickname?: string | null
  /** Present only for the management-filter query (COUNT(*) AS cnt). */
  cnt?: number
}

/** A configured relay server entry. */
export interface ServerEntry {
  /** Connection key (the server URL in practice). */
  key: string
  url: string
  is_connect?: boolean
  is_default?: boolean
}

/** A cached-file row in the file management view. */
export interface FileManagementRow {
  hash: string
  size: number
  file_name?: string | null
  file_ext?: string | null
  category?: string
  is_saved?: boolean
  /** Reference counters returned by getFilesForManagement. */
  total_refs?: number
  ref_count?: number
  chunk_cursor?: number
  chunk_length?: number
  updated_at?: number
  ownership?: string
}

/** Storage usage summary shown in the settings panel. */
export interface StorageSummaryEntry {
  fileCount: number
  fileSizeSum: number
  avatarCount: number
  avatarSizeSum: number
  bulletinCount: number
  dbFileSize: number
  groupMsgCount: number
  privateMsgCount: number
  totalDbRecords: number
}

/**
 * A bulletin as the UI consumes it: the DB row plus the fields that
 * `bulletin2Display` in src/lib/MessengerUtil.js fills in from the signed JSON.
 */
export interface BulletinFileEntry {
  Hash: string
  Name?: string
  Ext?: string
  Size?: number
}

export interface BulletinQuoteRef {
  Hash: string
  /** 引用公告的作者与序号，签名 JSON 中始终存在 */
  Address: string
  Sequence: number
}

export interface BulletinRow {
  hash: string
  address: string
  sequence: number
  content: string
  /** String from SQLite; replaced in place by an object after safeJsonParseMsg(). */
  json: any
  signed_at: number
  pre_hash?: string
  next_hash?: string | null
  is_marked: boolean
  tag: string[]
  file: BulletinFileEntry[]
  quote: BulletinQuoteRef[]
  /** Set by the management view when a delete attempt failed. */
  delete_failed?: boolean
}

/**
 * Management-view row: getBulletinsForManagement LEFT JOINs contacts for the
 * nickname, then applies the display transform (tag/file/quote parsed from the
 * JSON payload) exactly like a regular BulletinRow.
 */
export interface BulletinManagementRow extends BulletinRow {
  /** Truncated content for the management list. */
  content_preview?: string
  /** Approx. raw JSON size (management tag query). */
  estimated_size?: number
  nickname?: string | null
  /** Whether the local user follows the address (from the management query). */
  is_followed?: boolean
  /** Present when the row came from a bulletin↔file join (file reference modal). */
  file_name?: string
  file_ext?: string
}

/** Row returned by getBulletinsByFileHash — no content, no json, no display transform. */
export interface FileRefRow {
  hash: string
  address: string
  sequence: number
  signed_at: number
  /** Truncated content for the reference modal. */
  content_preview: string
  file_name?: string
  file_ext?: string
}

/** Row returned by getLocalVideoBulletins — display-transformed + the attached video's fields. */
export interface BulletinVideoRow extends BulletinRow {
  video_hash: string
  video_name?: string
  video_ext?: string
}

/** An address + count row from the server address list. */
export interface ServerAddressEntry {
  Address: string
  Count: number
}

/**
 * One row of the chat session list, as built by LoadSessionList in
 * `src/store/sagas/messenger.session.js`:
 *   private → { type, address, new_msg_count, updated_at }
 *   group   → { type, hash, name, member, new_msg_count, updated_at }
 */
export interface SessionEntry {
  type: number
  address?: string
  hash?: string
  name?: string
  member?: string[]
  /** Only present on search-result rows; used as a key fallback. */
  remote?: string
  new_msg_count: number
  updated_at: number
}

/**
 * The session currently open in the chat view.
 *
 * Two shapes, built in LoadPrivateSession / LoadGroupSession:
 *   private → { type, remote, partition_sequence, aes_key?, current_sequence, current_hash }
 *   group   → { type, hash, name, member, updated_at, current_sequence, current_hash }
 */
export interface CurrentSessionState {
  type: number
  remote?: string
  hash?: string
  name?: string
  member?: string[]
  updated_at?: number
  partition_sequence?: number
  aes_key?: string
  current_sequence: number
  current_hash: string
}

/** Forward-source reference stored alongside the forward-flag modal. */
export interface ForwardBulletinReference {
  Address?: string
  Hash?: string
  ObjectType?: number
  Sequence?: number
}

/** `src/store/slices/MessengerSlice.js` — connection, feeds and chat sessions. */
export interface MessengerState {
  MessengerConnStatus: boolean
  ConnsStatus: Record<string, unknown>

  ServerList: ServerEntry[]
  SiteURL: string | null

  ShowPublishFlag: boolean
  ShowForwardFlag: boolean
  ShowPasteFlag: boolean
  ForwardBulletin: ForwardBulletinReference | null
  CurrentBulletinSequence: number
  PublishTagList: string[]
  PublishQuoteList: { Hash: string; Address: string; Sequence: number }[]
  PublishFileList: { Hash: string; Name: string; Ext: string; Size: number }[]

  PortalBulletinList: BulletinRow[]
  PortalBulletinPage: number
  PortalBulletinTotalPage: number

  RandomBulletinList: BulletinRow[]
  RandomBulletinLoading: boolean

  BulletinAddress: string | null
  AddressBulletinList: BulletinRow[]
  AddressBulletinPage: number
  AddressBulletinTotalPage: number

  FollowBulletinList: BulletinRow[]
  FollowBulletinPage: number
  FollowBulletinTotalPage: number

  BookmarkBulletinList: BulletinRow[]
  BookmarkBulletinPage: number
  BookmarkBulletinTotalPage: number

  DisplayBulletin: BulletinRow | null
  DisplayBulletinReplyList: BulletinRow[]
  DisplayBulletinReplyPage: number
  DisplayBulletinReplyTotalPage: number

  ServerAddressPage: number
  ServerAddressTotalPage: number
  ServerAddressList: ServerAddressEntry[]

  SearchTagList: string[]
  TagBulletinList: BulletinRow[]
  TagBulletinPage: number
  TagBulletinTotalPage: number

  SessionList: SessionEntry[]
  SessionNewMsgCount: number
  CurrentSession: CurrentSessionState | null
  CurrentSessionMessageList: ChatMessageRow[]

  GroupList: GroupRow[]
  GroupMemberMap: Record<string, string[]>

  TotalGroupMemberList: string[]

  ComposeMemberList: string[]
  GroupRequestList: GroupRequestRow[]

  StorageSummary: StorageSummaryEntry | null
  BulletinManagementList: BulletinManagementRow[]
  BulletinManagementPage: number
  BulletinManagementTotalPage: number
  FileManagementList: FileManagementRow[]
  FileManagementPage: number
  FileManagementTotalPage: number
  FileManagementFileExt: string
  FileManagementOwnership: string
  AllTagsList: string[]
  CooccurringTagsList: string[]
  AllBulletinAddressesList: BulletinAddressEntry[]
  MessageSearchList: MessageSearchEntry[]
  MessageSearchPage: number
  MessageSearchTotalPage: number

  FileSavedMap: Record<string, number>
  FileStatusMap: Record<string, { is_saved: boolean; cursor: number; length: number; failed: boolean }>
}

export interface RootState {
  Common: CommonState
  User: UserState
  Messenger: MessengerState
}

/**
 * `useSelector` typing helper.
 *
 * `@reduxjs/toolkit` ships `TypedUseSelectorHook`, but pulling a toolkit type
 * into a `.d.ts` here would not help JS call sites — they pass plain arrow
 * functions. Annotating the selector parameter is enough, e.g.
 * `useSelector((/** @type {RootState} *\/ state) => state.Common.AppBaseDir)`.
 */
export type Selector<T> = (state: RootState) => T
