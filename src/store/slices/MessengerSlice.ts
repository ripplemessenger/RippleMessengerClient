import { createSlice } from '@reduxjs/toolkit'
import type { PayloadAction } from '@reduxjs/toolkit'
import type {
  BulletinAddressEntry,
  BulletinManagementRow,
  BulletinRow,
  ForwardBulletinReference,
  ChatMessageRow,
  CurrentSessionState,
  FileManagementRow,
  GroupRequestRow,
  GroupRow,
  MessengerState,
  MessageSearchEntry,
  SessionEntry,
  ServerAddressEntry,
  ServerEntry,
  StorageSummaryEntry
} from '../rootState'

const initialState: MessengerState = {
    MessengerConnStatus: false,
    ConnsStatus: {},

    // server
    ServerList: [],
    SiteURL: null,

    // bulletin publish
    ShowPublishFlag: false,
    ShowForwardFlag: false,
    ShowPasteFlag: false,
    ForwardBulletin: null,
    CurrentBulletinSequence: 0,
    PublishTagList: [],
    PublishQuoteList: [],
    PublishFileList: [],

    // portal
    PortalBulletinList: [],
    PortalBulletinPage: 1,
    PortalBulletinTotalPage: 1,

    RandomBulletinList: [],
    RandomBulletinLoading: false,

    // bulletin display
    BulletinAddress: null,
    AddressBulletinList: [],
    AddressBulletinPage: 1,
    AddressBulletinTotalPage: 1,

    FollowBulletinList: [],
    FollowBulletinPage: 1,
    FollowBulletinTotalPage: 1,

    BookmarkBulletinList: [],
    BookmarkBulletinPage: 1,
    BookmarkBulletinTotalPage: 1,

    DisplayBulletin: null,
    DisplayBulletinReplyList: [],
    DisplayBulletinReplyPage: 1,
    DisplayBulletinReplyTotalPage: 1,

    ServerAddressPage: 1,
    ServerAddressTotalPage: 1,
    ServerAddressList: [],

    SearchTagList: [],
    TagBulletinList: [],
    TagBulletinPage: 1,
    TagBulletinTotalPage: 1,

    // private
    SessionList: [],
    SessionNewMsgCount: 0,
    CurrentSession: null,
    CurrentSessionMessageList: [],

    // group
    GroupList: [],
    GroupMemberMap: {},

    // for handshake
    TotalGroupMemberList: [],

    ComposeMemberList: [],
    GroupRequestList: [],

    // storage management
    StorageSummary: null,
    BulletinManagementList: [],
    BulletinManagementPage: 1,
    BulletinManagementTotalPage: 1,
    FileManagementList: [],
    FileManagementPage: 1,
    FileManagementTotalPage: 1,
    FileManagementFileExt: '',
    FileManagementOwnership: 'others', // default to others' files (the deletable cache)
    AllTagsList: [],
    CooccurringTagsList: [],
    AllBulletinAddressesList: [],
    MessageSearchList: [],
    MessageSearchPage: 1,
    MessageSearchTotalPage: 1,

    // hash -> timestamp of files that finished downloading this session;
    // chat/bulletin image components subscribe to this to re-try loading after download completes
    FileSavedMap: {},

    // hash -> { is_saved, cursor, length, failed } live download status for chat UI markers
    FileStatusMap: {}
  }

/** Wrapper the sagas dispatch for paginated lists. */
interface PagedList<T> {
  List: T[]
  Page: number
  TotalPage: number
}

interface FileManagementListPayload extends PagedList<FileManagementRow> {
  fileExt?: string
  ownership?: string
}

interface GroupListPayload {
  group_list: GroupRow[]
  address?: string | null
}

interface FileStatusPayload {
  hash: string
  is_saved: boolean
  cursor: number
  length: number
  failed?: boolean
}

interface MarkFileSavedPayload {
  hash: string
}

const MessengerSlice = createSlice({
  name: 'Messenger',
  initialState,
  reducers: {
    updateMessengerConnStatus: (state, action: PayloadAction<Record<string, unknown>>) => {
      state.ConnsStatus = action.payload
      let flag = false
      for (const [_key, value] of Object.entries(action.payload)) {
        if (value === WebSocket.OPEN) {
          flag = true
        }
      }
      state.MessengerConnStatus = flag
    },

    setServerList: (state, action: PayloadAction<ServerEntry[]>) => {
      state.ServerList = action.payload
    },

    setSiteURL: (state, action: PayloadAction<string | null>) => {
      state.SiteURL = action.payload
    },

    setPublishFlag: (state, action: PayloadAction<boolean>) => {
      state.ShowPublishFlag = action.payload
    },
    setForwardFlag: (state, action: PayloadAction<boolean>) => {
      state.ShowForwardFlag = action.payload
    },
    setPasteFlag: (state, action: PayloadAction<boolean>) => {
      state.ShowPasteFlag = action.payload
    },
    setForwardBulletin: (state, action: PayloadAction<ForwardBulletinReference | null>) => {
      state.ForwardBulletin = action.payload
    },
    setCurrentBulletinSequence: (state, action: PayloadAction<number>) => {
      state.CurrentBulletinSequence = action.payload
    },
    setPublishTagList: (state, action: PayloadAction<string[]>) => {
      state.PublishTagList = action.payload
    },
    setPublishQuoteList: (state, action: PayloadAction<{ Hash: string; Address: string; Sequence: number }[]>) => {
      state.PublishQuoteList = action.payload
    },
    setPublishFileList: (state, action: PayloadAction<{ Hash: string; Name: string; Ext: string; Size: number }[]>) => {
      state.PublishFileList = action.payload
    },

    // bulletin
    setDisplayBulletin: (state, action: PayloadAction<BulletinRow | null>) => {
      state.DisplayBulletin = action.payload
      state.DisplayBulletinReplyList = []
    },
    setDisplayBulletinReplyList: (state, action: PayloadAction<PagedList<BulletinRow>>) => {
      state.DisplayBulletinReplyList = action.payload.List
      state.DisplayBulletinReplyPage = action.payload.Page
      state.DisplayBulletinReplyTotalPage = action.payload.TotalPage
    },
    setRandomBulletinList: (state, action: PayloadAction<BulletinRow[]>) => {
      state.RandomBulletinList = action.payload
    },
    appendRandomBulletins: (state, action: PayloadAction<BulletinRow[]>) => {
      const existing = new Set(state.RandomBulletinList.map((b: BulletinRow) => b.hash))
      const seen = new Set()
      const fresh = action.payload.filter((b: BulletinRow) => {
        if (existing.has(b.hash) || seen.has(b.hash)) return false
        seen.add(b.hash)
        return true
      })
      state.RandomBulletinList = [...state.RandomBulletinList, ...fresh]
    },
    setRandomBulletinLoading: (state, action: PayloadAction<boolean>) => {
      state.RandomBulletinLoading = action.payload
    },
    setPortalBulletinList: (state, action: PayloadAction<PagedList<BulletinRow>>) => {
      state.PortalBulletinPage = action.payload.Page
      state.PortalBulletinTotalPage = action.payload.TotalPage
      state.PortalBulletinList = action.payload.List
    },

    setBulletinAddress: (state, action: PayloadAction<string | null>) => {
      state.BulletinAddress = action.payload
    },
    setAddressBulletinList: (state, action: PayloadAction<PagedList<BulletinRow>>) => {
      state.AddressBulletinPage = action.payload.Page
      state.AddressBulletinTotalPage = action.payload.TotalPage
      state.AddressBulletinList = action.payload.List
    },

    setFollowBulletinList: (state, action: PayloadAction<PagedList<BulletinRow>>) => {
      state.FollowBulletinPage = action.payload.Page
      state.FollowBulletinTotalPage = action.payload.TotalPage
      state.FollowBulletinList = action.payload.List
    },
    setBookmarkBulletinList: (state, action: PayloadAction<PagedList<BulletinRow>>) => {
      state.BookmarkBulletinPage = action.payload.Page
      state.BookmarkBulletinTotalPage = action.payload.TotalPage
      state.BookmarkBulletinList = action.payload.List
    },
    setServerAddressList: (state, action: PayloadAction<PagedList<ServerAddressEntry>>) => {
      state.ServerAddressPage = action.payload.Page
      state.ServerAddressTotalPage = action.payload.TotalPage
      state.ServerAddressList = action.payload.List
    },
    setTagBulletinList: (state, action: PayloadAction<PagedList<BulletinRow>>) => {
      state.TagBulletinList = action.payload.List
      state.TagBulletinPage = action.payload.Page
      state.TagBulletinTotalPage = action.payload.TotalPage
    },
    setSearchTagList: (state, action: PayloadAction<string[]>) => {
      state.SearchTagList = action.payload
    },

    // session
    setSessionList: (state, action: PayloadAction<SessionEntry[]>) => {
      state.SessionList = action.payload
      let count = 0
      for (let i = 0; i < action.payload.length; i++) {
        const session = action.payload[i]
        count += session.new_msg_count
      }
      state.SessionNewMsgCount = count
    },
    setCurrentSession: (state, action: PayloadAction<CurrentSessionState | null>) => {
      state.CurrentSession = action.payload
    },
    setCurrentSessionMessageList: (state, action: PayloadAction<ChatMessageRow[]>) => {
      state.CurrentSessionMessageList = action.payload
    },
    /**
     * Append one message to the open session without re-reading history.
     * Dedupes against the current tail (the realistic duplicate case is a
     * re-delivered message) so this stays O(1) instead of scanning the list.
     */
    appendCurrentSessionMessage: (state, action: PayloadAction<ChatMessageRow>) => {
      const msg = action.payload
      if (!msg || !msg.hash) return
      const list = state.CurrentSessionMessageList
      const last = list[list.length - 1]
      if (last && last.hash === msg.hash) return
      list.push(msg)
    },
    /**
     * Prepend a page of older messages (scrolling back). Keeps ascending order
     * and drops anything already present.
     */
    prependCurrentSessionMessages: (state, action: PayloadAction<ChatMessageRow[]>) => {
      const older = action.payload
      if (!Array.isArray(older) || older.length === 0) return
      const existing = new Set(state.CurrentSessionMessageList.map((m: ChatMessageRow) => m.hash))
      const fresh = older.filter((m: ChatMessageRow) => m && m.hash && !existing.has(m.hash))
      if (fresh.length === 0) return
      state.CurrentSessionMessageList = [...fresh, ...state.CurrentSessionMessageList]
    },

    // group
    setGroupList: (state, action: PayloadAction<GroupListPayload>) => {
      const group_list = action.payload.group_list
      state.GroupList = group_list

      const group_member_map: Record<string, string[]> = {}
      for (let i = 0; i < group_list.length; i++) {
        const group = group_list[i]
        group_member_map[group.hash] = group.created_by ? [...group.member, group.created_by] : [...group.member]
      }
      state.GroupMemberMap = group_member_map

      const seen = new Set<string>()
      for (const group of group_list) {
        if (group.created_by) seen.add(group.created_by)
        for (const m of group.member) seen.add(m)
      }
      if (action.payload.address) seen.delete(action.payload.address)
      state.TotalGroupMemberList = [...seen]
    },
    setComposeMemberList: (state, action: PayloadAction<string[]>) => {
      state.ComposeMemberList = action.payload
    },
    setGroupRequestList: (state, action: PayloadAction<GroupRequestRow[]>) => {
      state.GroupRequestList = action.payload
    },

    // storage management
    setStorageSummary: (state, action: PayloadAction<StorageSummaryEntry | null>) => {
      state.StorageSummary = action.payload
    },
    setBulletinManagementList: (state, action: PayloadAction<PagedList<BulletinManagementRow>>) => {
      state.BulletinManagementPage = action.payload.Page
      state.BulletinManagementTotalPage = action.payload.TotalPage
      state.BulletinManagementList = action.payload.List
    },
    setMessageSearchList: (state, action: PayloadAction<PagedList<MessageSearchEntry>>) => {
      state.MessageSearchPage = action.payload.Page
      state.MessageSearchTotalPage = action.payload.TotalPage
      state.MessageSearchList = action.payload.List
    },
    setFileManagementList: (state, action: PayloadAction<FileManagementListPayload>) => {
      state.FileManagementPage = action.payload.Page
      state.FileManagementTotalPage = action.payload.TotalPage
      state.FileManagementList = action.payload.List
      if (action.payload.fileExt !== undefined) {
        state.FileManagementFileExt = action.payload.fileExt || ''
      }
      if (action.payload.ownership !== undefined) {
        state.FileManagementOwnership = action.payload.ownership || 'others'
      }
    },
    setAllTagsList: (state, action: PayloadAction<string[]>) => {
      state.AllTagsList = action.payload
    },
    setCooccurringTagsList: (state, action: PayloadAction<string[]>) => {
      state.CooccurringTagsList = action.payload
    },
    setAllBulletinAddressesList: (state, action: PayloadAction<BulletinAddressEntry[]>) => {
      state.AllBulletinAddressesList = action.payload
    },
    markFileSaved: (state, action: PayloadAction<MarkFileSavedPayload>) => {
      state.FileSavedMap[action.payload.hash] = Date.now()
    },
    setFileStatus: (state, action: PayloadAction<FileStatusPayload>) => {
      state.FileStatusMap[action.payload.hash] = {
        is_saved: action.payload.is_saved,
        cursor: action.payload.cursor,
        length: action.payload.length,
        failed: action.payload.failed ?? false
      }
    }
  }
})

export const {
  updateMessengerConnStatus,

  setServerList,
  setSiteURL,

  setPublishFlag,
  setForwardFlag,
  setPasteFlag,
  setForwardBulletin,
  setCurrentBulletinSequence,
  setPublishTagList,
  setPublishQuoteList,
  setPublishFileList,

  setDisplayBulletin,
  setDisplayBulletinReplyList,
  setRandomBulletinList,
  appendRandomBulletins,
  setRandomBulletinLoading,
  setPortalBulletinList,

  setBulletinAddress,
  setAddressBulletinList,

  setFollowBulletinList,
  setBookmarkBulletinList,
  setServerAddressList,
  setTagBulletinList,
  setSearchTagList,

  // session
  setSessionList,
  setCurrentSession,
  setCurrentSessionMessageList,
  appendCurrentSessionMessage,
  prependCurrentSessionMessages,

  // group
  setGroupList,
  setComposeMemberList,
  setGroupRequestList,

  // storage management
  setStorageSummary,
  setBulletinManagementList,
  setMessageSearchList,
  setFileManagementList,
  setAllTagsList,
  setCooccurringTagsList,
  setAllBulletinAddressesList,
  markFileSaved,
  setFileStatus
} = MessengerSlice.actions
export default MessengerSlice.reducer
