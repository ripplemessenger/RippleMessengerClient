import * as path from '@tauri-apps/api/path'
import { mkdir, readFile, writeFile, stat, remove } from '@tauri-apps/plugin-fs'
import * as rippleKeyPairs from 'ripple-keypairs'
import { all, call, fork, put, select } from 'redux-saga/effects'

import { SendMessage, genFileNonce, pushFileRequest, safeFork, getFileRequestList } from './messenger.core'
import { FetchBulletinFile } from './messenger.file'
import { dbAPI } from '../../db'
import {
  BulletinPageSize,
  FileChunkSize,
  FileDir,
  FileMaxSize,
  FLASH_DURATION_MS,
  Hour
} from '../../lib/AppConst'
import { filesize_format, QuarterSHA512Message, FileHashAsync, getErrorMessage, getErrorStack } from '../../lib/AppUtil'
import Logger from '../../lib/Logger'
import { mgAPI } from '../../lib/MessageGenerator'
import { Epoch, FileRequestType, GenesisHash, ListItemMax, ObjectType } from '../../lib/MessengerConst'
import { calcTotalPage, buildFileSubPath } from '../../lib/MessengerUtil'
import { setFlashNoticeMessage } from '../slices/CommonSlice'
import {
  setCurrentBulletinSequence,
  setPublishFileList,
  setPublishQuoteList,
  setFollowBulletinList,
  setPublishFlag,
  setPublishTagList,
  setDisplayBulletin,
  setDisplayBulletinReplyList,
  setTagBulletinList,
  setBookmarkBulletinList,
  setFileManagementList,
  setPortalBulletinList,
  setAddressBulletinList,
  setRandomBulletinList,
  setRandomBulletinLoading,
  setAllTagsList,
  setAllBulletinAddressesList
} from '../slices/MessengerSlice'
import { deleteFile, statFile, getFileFullPath } from '../../services/fileService'
import i18n from '../../i18n'
import {
  PayloadOf,
  UploadBulletin as UploadBulletinAction,
  CheckAvatar as CheckAvatarAction,
  SaveSelfAvatar as SaveSelfAvatarAction,
  LoadPortalBulletin as LoadPortalBulletinAction,
  LoadAddressBulletin as LoadAddressBulletinAction,
  LoadFollowBulletin as LoadFollowBulletinAction,
  LoadBookmarkBulletin as LoadBookmarkBulletinAction,
  LoadBulletin as LoadBulletinAction,
  RequestMediaBulletin as RequestMediaBulletinAction,
  RequestServerAddress as RequestServerAddressAction,
  RequestReplyBulletin as RequestReplyBulletinAction,
  RequestTagBulletin as RequestTagBulletinAction,
  PublishBulletin as PublishBulletinAction,
  BulletinTagAdd as BulletinTagAddAction,
  BulletinTagDel as BulletinTagDelAction,
  BulletinQuoteAdd as BulletinQuoteAddAction,
  BulletinQuoteDel as BulletinQuoteDelAction,
  BulletinReply as BulletinReplyAction,
  BulletinQuote as BulletinQuoteAction,
  BulletinFileAdd as BulletinFileAddAction,
  BulletinFileDel as BulletinFileDelAction,
  BulletinMarkToggle as BulletinMarkToggleAction,
  LoadBulletinManagement as LoadBulletinManagementAction,
  DeleteBulletin as DeleteBulletinAction,
  LoadCachedFiles as LoadCachedFilesAction,
  DeleteCachedFile as DeleteCachedFileAction
} from './messenger.actions'
import type { BulletinItem } from '@ripplemessenger/protocol'
import type { AvatarRequestEntry } from '../../lib/MessageGenerator'
import type { FileManagementRow } from '../rootState'

// ==================== Bulletin Cache & Upload ====================

export function* CacheBulletin(bulletin_json: BulletinItem & { Hash?: string }, autoDownload: boolean = true): Generator<any, any, any> {
  try {
    const address = rippleKeyPairs.deriveAddress(bulletin_json.PublicKey)
    let bulletin_db = yield call(() => dbAPI.getBulletinBySequence(address, bulletin_json.Sequence))
    if (bulletin_db === null) {
      const new_bulletin_hash = QuarterSHA512Message(bulletin_json)
      const result = yield call(() =>
        dbAPI.addBulletin(
          new_bulletin_hash,
          address,
          bulletin_json.Sequence,
          bulletin_json.PreHash,
          bulletin_json.Content,
          bulletin_json,
          bulletin_json.Timestamp
        )
      )
      if (result) {
        if (bulletin_json.Tag) {
          const tags = bulletin_json.Tag
          yield call(() => dbAPI.addTagsToBulletin(new_bulletin_hash, bulletin_json.Timestamp, tags))
        }
        if (bulletin_json.Quote) {
          const quotes = bulletin_json.Quote
          yield call(() => dbAPI.addReplyToBulletins(quotes, new_bulletin_hash, bulletin_json.Timestamp))
        }
        if (bulletin_json.File) {
          const files = bulletin_json.File
          const pendingHashes = new Set(getFileRequestList().map((r) => r.Hash))
          for (let i = 0; i < files.length; i++) {
            const f = files[i]
            const chunk_length = Math.ceil(f.Size / FileChunkSize)
            let file = yield call(() => dbAPI.getFileByHash(f.Hash))
            if (file === null) {
              yield call(() => dbAPI.addFile(f.Hash, f.Size, Date.now(), chunk_length, 0, false))
              file = { is_saved: false }
            }
            // Skip fork if file is already saved, an active fetch request exists, or auto-download is disabled
            if (autoDownload && !file.is_saved && !pendingHashes.has(f.Hash)) {
              yield fork(safeFork, FetchBulletinFile, { payload: { hash: f.Hash } })
            }
          }
          yield call(() => dbAPI.addFilesToBulletin(new_bulletin_hash, files))
        }
        yield fork(safeFork, RefreshPortalBulletin)
        yield fork(safeFork, RefreshFollowBulletin)
      }
      bulletin_db = yield call(() => dbAPI.getBulletinBySequence(address, bulletin_json.Sequence))
    }
    return bulletin_db
  } catch (e) {
    Logger.error('[CacheBulletin] failed for', bulletin_json.Hash, getErrorMessage(e))
    Logger.error(
      '[CacheBulletin] details:',
      JSON.stringify({
        PublicKey: bulletin_json.PublicKey,
        Sequence: bulletin_json.Sequence,
        PreHash: bulletin_json.PreHash,
        Content: typeof bulletin_json.Content,
        Tag: bulletin_json.Tag,
        Quote: bulletin_json.Quote,
        File: bulletin_json.File ? bulletin_json.File.length : 0,
        Timestamp: bulletin_json.Timestamp,
        stack: getErrorStack(e)
      })
    )
    return null
  }
}

export function* UploadBulletin({ payload }: { payload: PayloadOf<typeof UploadBulletinAction> }): Generator<any, any, any> {
  if (!payload.json) {
    Logger.error('[UploadBulletin] missing json')
    return
  }
  const bulletin = yield call(CacheBulletin, payload.json, false)
  if (bulletin !== null) {
    yield put(setFlashNoticeMessage({ message: i18n.t('bulletin.saved'), duration: FLASH_DURATION_MS }))
  } else {
    yield put(setFlashNoticeMessage({ message: i18n.t('bulletin.save_failed'), duration: FLASH_DURATION_MS }))
  }
}

// ==================== Avatar ====================

export function* CheckAvatar({ payload }: { payload: PayloadOf<typeof CheckAvatarAction> }): Generator<any, any, any> {
  try {
    const db_avatar = yield call(() => dbAPI.getAvatarByAddress(payload.address))
    if (db_avatar === null) {
      yield call(() => dbAPI.addAvatar(payload.address, GenesisHash, 0, Epoch, Epoch, null, false))
    } else if (db_avatar.is_saved === false && db_avatar.json !== null) {
      yield call(RequestAvatarFile, { address: db_avatar.address, hash: db_avatar.hash })
    }
  } catch (e) {
    Logger.error('[CheckAvatar] failed for', payload.address, getErrorMessage(e))
  }
}

export function* SaveSelfAvatar({ payload }: { payload: PayloadOf<typeof SaveSelfAvatarAction> }): Generator<any, any, any> {
  try {
    const seed = yield select((state: import('../rootState').RootState) => state.User.Seed)
    if (!seed) {
      return
    }
    const address = yield select((state: import('../rootState').RootState) => state.User.Address)
    const db_avatar = yield call(() => dbAPI.getAvatarByAddress(address))
    const avatar_json = yield call(() => mgAPI.genAvatarJson(seed, payload.hash, payload.size, payload.timestamp))
    if (db_avatar !== null) {
      yield call(() =>
        dbAPI.updateAvatar(address, payload.hash, payload.size, payload.timestamp, payload.timestamp, avatar_json, true)
      )
    } else {
      yield call(() =>
        dbAPI.addAvatar(address, payload.hash, payload.size, payload.timestamp, payload.timestamp, avatar_json, true)
      )
    }

    const avatar_response = {
      ObjectType: ObjectType.AvatarList,
      List: [avatar_json]
    }
    yield call(SendMessage, { msg: JSON.stringify(avatar_response) })
  } catch (e) {
    Logger.error('[SaveSelfAvatar] failed:', getErrorMessage(e))
  }
}

export function* AvatarRequest({ payload }: { payload: { flag?: boolean } }): Generator<any, any, any> {
  try {
    const seed = yield select((state: import('../rootState').RootState) => state.User.Seed)
    if (!seed) {
      return
    }
    let timestamp = Date.now()
    const old_avatar_list = yield call(() => dbAPI.getAvatarOldList())
    let list: AvatarRequestEntry[] = []
    for (let i = 0; i < old_avatar_list.length; i++) {
      const avatar = old_avatar_list[i]
      if (avatar.updated_at < timestamp - Hour || payload.flag) {
        list.push({ Address: avatar.address, SignedAt: avatar.signed_at })
        yield call(() => dbAPI.updateAvatarUpdatedAt(avatar.address, timestamp))
      }
    }
    if (list.length > 0) {
      const avatar_request = yield call(() => mgAPI.genAvatarRequest(seed, list))
      yield call(SendMessage, { msg: avatar_request })
    }
  } catch (e) {
    Logger.error('[AvatarRequest] failed:', getErrorMessage(e))
  }
}

export function* RequestAvatarFile(payload: { key?: string | null; address?: string; hash?: string | null }): Generator<any, any, any> {
  const hash = payload.hash
  if (!hash || hash === GenesisHash) {
    return
  }
  const address = payload.address
  const key = payload.key
  const seed = yield select((state: import('../rootState').RootState) => state.User.Seed)
  if (!seed) {
    return
  }

  const nonce = genFileNonce()
  const tmp = {
    Type: FileRequestType.Avatar,
    Nonce: nonce,
    Hash: hash,
    Address: address,
    Timestamp: Date.now()
  }
  pushFileRequest(tmp)

  const avatar_file_request = yield call(() =>
    mgAPI.genFileRequest(seed, FileRequestType.Avatar, hash, nonce, 1)
  )
  yield call(SendMessage, { key, msg: avatar_file_request })
}

// ==================== Bulletin Loading ====================

/**
 * Fetch the next bulletin page for an address.
 * Worker for takeEvery, so the action is a plain Redux Action with our payload.
 * Called both as a takeEvery worker (full Action) and directly via call/fork
 * (bare payload object), so `type` is optional.
 */
// NOTE (preserved as-is): historical callers pass `key` at the TOP level and ignore it here,
// so the bulletin request is sent to every connection. The `payload.key` quirk below is unchanged.
export function* RequestNextBulletin({ payload }: { key?: string | null; payload?: { address?: string; key?: string | null } }): Generator<any, any, any> {
  const seed = yield select((state: import('../rootState').RootState) => state.User.Seed)
  if (!seed) {
    return
  }
  const address = payload?.address
  if (!address) return
  const last_bulletin = yield call(() => dbAPI.getLastBulletin(address))
  let request_sequence = 1
  if (last_bulletin !== null) {
    request_sequence = last_bulletin.sequence + 1
  }
  const bulletin_request = yield call(() =>
    mgAPI.genBulletinRequest(seed, address, request_sequence, address)
  )
  yield call(SendMessage, { key: payload?.key, msg: bulletin_request })
}

export function* LoadPortalBulletin({ payload }: { payload: PayloadOf<typeof LoadPortalBulletinAction> }): Generator<any, any, any> {
  try {
    const bulletins = yield call(() => dbAPI.getPortalBulletins(payload.page ?? 1))
    const total = yield call(() => dbAPI.getPortalBulletinCount())
    const total_page = calcTotalPage(total, BulletinPageSize)
    yield put(setPortalBulletinList({ List: bulletins, Page: payload.page ?? 1, TotalPage: total_page }))
  } catch (e) {
    Logger.error('[LoadPortalBulletin] failed:', getErrorMessage(e))
  }
}

export function* RefreshPortalBulletin(): Generator<any, any, any> {
  const page = yield select((state: import('../rootState').RootState) => state.Messenger.PortalBulletinPage)
  yield fork(LoadPortalBulletin, { payload: { page: page } })
}

export function* LoadMineBulletinSequence(): Generator<any, any, any> {
  try {
    const seed = yield select((state: import('../rootState').RootState) => state.User.Seed)
    if (!seed) {
      return
    }
    const address = yield select((state: import('../rootState').RootState) => state.User.Address)
    const bulletin_count = yield call(() => dbAPI.getAddressBulletinCount(address))
    yield put(setCurrentBulletinSequence(bulletin_count))
    // Also request own bulletins from server (for first login on new device or after DB clear)
    yield call(FetchMineBulletin)
  } catch (e) {
    Logger.error('[LoadMineBulletinSequence] failed:', getErrorMessage(e))
    yield put(setFlashNoticeMessage({ message: i18n.t('bulletin.load_sequence_failed'), duration: 3000 }))
  }
}

/**
 * Fetch the current user's own bulletins from the server.
 * Requests the next sequence number that is missing from local DB,
 * so the server can push any bulletins not yet cached locally.
 */
export function* FetchMineBulletin(): Generator<any, any, any> {
  try {
    const seed = yield select((state: import('../rootState').RootState) => state.User.Seed)
    const address = yield select((state: import('../rootState').RootState) => state.User.Address)
    if (!seed || !address) return

    const local_last = yield call(() => dbAPI.getLastBulletin(address))
    const request_sequence = local_last === null ? 1 : local_last.sequence + 1

    // Request from server starting at the next missing sequence
    const bulletin_request = yield call(() => mgAPI.genBulletinRequest(seed, address, request_sequence, address))
    yield call(SendMessage, { msg: bulletin_request })
  } catch (e) {
    Logger.error('[FetchMineBulletin] failed:', getErrorMessage(e))
  }
}

export function* LoadAddressBulletin({ payload }: { payload: PayloadOf<typeof LoadAddressBulletinAction> }): Generator<any, any, any> {
  try {
    if (!payload.address) {
      Logger.error('[LoadAddressBulletin] missing address')
      return
    }
    const address = payload.address
    const bulletins = yield call(() => dbAPI.getAddressBulletins(address, payload.page ?? 1))
    const total = yield call(() => dbAPI.getAddressBulletinCount(address))
    const total_page = calcTotalPage(total, BulletinPageSize)
    yield put(setAddressBulletinList({ List: bulletins, Page: payload.page ?? 1, TotalPage: total_page }))
  } catch (e) {
    Logger.error('[LoadAddressBulletin] failed:', getErrorMessage(e))
  }
}

export function* FetchFollowBulletin(): Generator<any, any, any> {
  try {
    const address = yield select((state: import('../rootState').RootState) => state.User.Address)
    const seed = yield select((state: import('../rootState').RootState) => state.User.Seed)
    const follow_list = yield call(() => dbAPI.getMyFollows(address))
    if (follow_list.length === 0) return

    const remote_addresses = follow_list.map((f: { remote: string }) => f.remote)

    // --- Batch 1: latest bulletin per address (single query) ---
    const lastByAddr = yield call(() => dbAPI.getLastBulletinByAddresses(remote_addresses))

    // --- Batch 2: total count per address (single GROUP BY query) ---
    const countsMap = yield call(() => dbAPI.getBulletinCountsByAddresses(remote_addresses))

    // --- Classify: which addresses need sync, which need gap-check ---
    const needSync: string[] = [] // no bulletins yet or already up to date
    const needGapCheck: { address: string; maxSeq: number; count: number }[] = [] // has some but may have holes

    for (let i = 0; i < remote_addresses.length; i++) {
      const addr = remote_addresses[i]
      const last = lastByAddr[addr] || null
      const count = countsMap[addr] || 0

      if (last === null) {
        needSync.push(addr)
      } else if (last.sequence === count) {
        needSync.push(addr)
      } else {
        needGapCheck.push({ address: addr, maxSeq: last.sequence, count })
      }
    }

    // --- Fork sync requests for addresses that are empty or already complete ---
    for (const addr of needSync) {
      yield fork(RequestNextBulletin, { payload: { address: addr } })
    }

    // --- Gap-check: batch all (address, sequence) pairs into one query per address ---
    const CHUNK_SIZE = 50
    for (const { address: addr, maxSeq } of needGapCheck) {
      for (let start = 1; start <= maxSeq; start += CHUNK_SIZE) {
        const end = Math.min(start + CHUNK_SIZE - 1, maxSeq)
        const pairs: { address: string; sequence: number }[] = []
        for (let j = start; j <= end; j++) {
          pairs.push({ address: addr, sequence: j })
        }

        // Single batch query returns set of "addr:seq" strings that exist
        const existingSet = yield call(() => dbAPI.getBulletinSequencesBatch(pairs))

        for (let k = 0; k < pairs.length; k++) {
          if (!existingSet.has(`${addr}:${pairs[k].sequence}`)) {
            const bulletin_request = yield call(() => mgAPI.genBulletinRequest(seed, addr, pairs[k].sequence, addr))
            yield call(SendMessage, { msg: bulletin_request })
          }
        }
      }
    }
  } catch (e) {
    Logger.error('[FetchFollowBulletin] failed:', getErrorMessage(e))
  }
}

export function* LoadFollowBulletin({ payload }: { payload: PayloadOf<typeof LoadFollowBulletinAction> }): Generator<any, any, any> {
  try {
    const address = yield select((state: import('../rootState').RootState) => state.User.Address)
    const follow_list = yield call(() => dbAPI.getMyFollows(address))
    if (follow_list.length > 0) {
      const follow_address_list: string[] = []
      for (let i = 0; i < follow_list.length; i++) {
        const follow = follow_list[i]
        follow_address_list.push(follow.remote)
      }
      const bulletins = yield call(() => dbAPI.getBulletinListByAddresses(follow_address_list, payload.page ?? 1, 'DESC'))
      const total = yield call(() => dbAPI.getBulletinCountByAddresses(follow_address_list))
      const total_page = calcTotalPage(total, BulletinPageSize)
      yield put(setFollowBulletinList({ List: bulletins, Page: payload.page ?? 1, TotalPage: total_page }))
    } else {
      yield put(setFollowBulletinList({ List: [], Page: 0, TotalPage: 0 }))
    }
  } catch (e) {
    Logger.error('[LoadFollowBulletin] failed:', getErrorMessage(e))
  }
}

export function* RefreshFollowBulletin(): Generator<any, any, any> {
  const page = yield select((state: import('../rootState').RootState) => state.Messenger.FollowBulletinPage)
  yield fork(LoadFollowBulletin, { payload: { page: page } })
}

export function* LoadBookmarkBulletin({ payload }: { payload: PayloadOf<typeof LoadBookmarkBulletinAction> }): Generator<any, any, any> {
  try {
    const bulletins = yield call(() => dbAPI.getBulletinListByIsmark(payload.page ?? 1))
    const total = yield call(() => dbAPI.getBulletinCountByIsmark())
    const total_page = calcTotalPage(total, BulletinPageSize)
    yield put(setBookmarkBulletinList({ List: bulletins, Page: payload.page ?? 1, TotalPage: total_page }))
  } catch (e) {
    Logger.error('[LoadBookmarkBulletin] failed:', getErrorMessage(e))
  }
}

export function* LoadBulletin({ payload }: { payload: PayloadOf<typeof LoadBulletinAction> }): Generator<any, any, any> {
  try {
    yield put(setDisplayBulletin(null))
    const seed = yield select((state: import('../rootState').RootState) => state.User.Seed)
    if (!seed) {
      return
    }

    const address = payload.address
    const sequence = payload.sequence
    if (!payload.hash) {
      Logger.error('[LoadBulletin] missing hash')
      return
    }
    const bulletin = yield call(() => dbAPI.getBulletinByHash(payload.hash as string))
    if (bulletin === null) {
      if (!address || !sequence) {
        Logger.error('[LoadBulletin] missing address/sequence')
        return
      }
      let to = address
      if (payload.to) {
        to = payload.to
      }
      const msg = yield call(() => mgAPI.genBulletinRequest(seed, address, sequence, to))
      yield call(SendMessage, { msg: msg })
    }
    yield put(setDisplayBulletin(bulletin))
  } catch (e) {
    Logger.error('[LoadBulletin] failed for', payload.hash, getErrorMessage(e))
  }
}

export function* RequestRandomBulletin(): Generator<any, any, any> {
  try {
    yield put(setRandomBulletinLoading(true))
    const seed = yield select((state: import('../rootState').RootState) => state.User.Seed)
    if (!seed) {
      yield put(setRandomBulletinLoading(false))
      return
    }
    const random_bulletin_request = yield call(() => mgAPI.genRandomBulletinRequest(seed))
    yield call(SendMessage, { msg: random_bulletin_request })
  } catch (e) {
    Logger.error('[RequestRandomBulletin] failed:', getErrorMessage(e))
    yield put(setRandomBulletinLoading(false))
    yield put(setFlashNoticeMessage({ message: i18n.t('bulletin.load_random_failed'), duration: 3000 }))
  }
}

export function* RequestMediaBulletin({ payload }: { payload: PayloadOf<typeof RequestMediaBulletinAction> }): Generator<any, any, any> {
  try {
    yield put(setRandomBulletinLoading(true))
    const seed = yield select((state: import('../rootState').RootState) => state.User.Seed)
    if (!seed) {
      yield put(setRandomBulletinLoading(false))
      return
    }
    const limit = (payload && payload.limit) || 20
    const media_bulletin_request = yield call(() => mgAPI.genMediaBulletinRequest(seed, limit))
    yield call(SendMessage, { msg: media_bulletin_request })
  } catch (e) {
    Logger.error('[RequestMediaBulletin] failed:', getErrorMessage(e))
    yield put(setRandomBulletinLoading(false))
    yield put(setFlashNoticeMessage({ message: i18n.t('bulletin.load_random_failed'), duration: 3000 }))
  }
}

export function* RequestServerAddress({ payload }: { payload: PayloadOf<typeof RequestServerAddressAction> }): Generator<any, any, any> {
  try {
    const seed = yield select((state: import('../rootState').RootState) => state.User.Seed)
    if (!seed) {
      return
    }
    const page = payload.page ?? 1
    const bulletin_address_request = yield call(() => mgAPI.genServerAddressRequest(seed, page))
    yield call(SendMessage, { key: payload.url, msg: bulletin_address_request })
  } catch (e) {
    Logger.error('[RequestServerAddress] failed:', getErrorMessage(e))
  }
}

export function* RequestReplyBulletin({ payload }: { payload: PayloadOf<typeof RequestReplyBulletinAction> }): Generator<any, any, any> {
  try {
    yield put(setDisplayBulletinReplyList({ List: [], Page: 1, TotalPage: 1 }))
    const connect_status = yield select((state: import('../rootState').RootState) => state.Messenger.MessengerConnStatus)
    if (!connect_status) {
      const display_bulletin = yield select((state: import('../rootState').RootState) => state.Messenger.DisplayBulletin)
      if (!display_bulletin) {
        return
      }
      const reply_hash_list = yield call(() =>
        dbAPI.getReplyHashListByBulletinHash(display_bulletin.hash, payload.page ?? 1)
      )
      const replys = yield call(() => dbAPI.getBulletinListByHash(reply_hash_list))
      const reply_count = yield call(() => dbAPI.getReplyCount(display_bulletin.hash))
      const total_page = calcTotalPage(reply_count, BulletinPageSize)
      yield put(setDisplayBulletinReplyList({ List: replys, Page: 1, TotalPage: total_page }))
    } else {
      const seed = yield select((state: import('../rootState').RootState) => state.User.Seed)
      if (!seed) {
        return
      }
      const hash = payload.hash
      if (!hash) {
        Logger.error('[RequestReplyBulletin] missing hash')
        return
      }
      const reply_page = payload.page ?? 1
      const reply_bulletin_request = yield call(() => mgAPI.genReplyBulletinRequest(seed, hash, reply_page))
      yield call(SendMessage, { msg: reply_bulletin_request })
    }
  } catch (e) {
    Logger.error('[RequestReplyBulletin] failed:', getErrorMessage(e))
  }
}

export function* RequestTagBulletin({ payload }: { payload: PayloadOf<typeof RequestTagBulletinAction> }): Generator<any, any, any> {
  try {
    yield put(setTagBulletinList({ List: [], Page: 1, TotalPage: 1 }))
    const connect_status = yield select((state: import('../rootState').RootState) => state.Messenger.MessengerConnStatus)
    if (!connect_status) {
      const tag = payload.tag ?? []
      const tag_ids = yield call(() => dbAPI.getTagIdListByName(tag))
      const bulletin_hashes = yield call(() => dbAPI.getBulletinHashListByTagId(tag_ids, payload.page ?? 1))
      const bulletins = yield call(() => dbAPI.getBulletinListByHash(bulletin_hashes))
      const total = yield call(() => dbAPI.getBulletinHashCountByTagId(tag_ids))
      const total_page = calcTotalPage(total, BulletinPageSize)
      yield put(setTagBulletinList({ List: bulletins, Page: 1, TotalPage: total_page }))
    } else {
      const seed = yield select((state: import('../rootState').RootState) => state.User.Seed)
      if (!seed) {
        return
      }
      const tag_page = payload.page ?? 1
      const tag = payload.tag || []
      const tag_bulletin_request = yield call(() => mgAPI.genTagBulletinRequest(seed, tag, tag_page))
      yield call(SendMessage, { msg: tag_bulletin_request })
    }
  } catch (e) {
    Logger.error('[RequestTagBulletin] failed:', getErrorMessage(e))
  }
}

// ==================== Bulletin Publish ====================

export function* PublishBulletin({ payload }: { payload: PayloadOf<typeof PublishBulletinAction> }): Generator<any, any, any> {
  try {
    const seed = yield select((state: import('../rootState').RootState) => state.User.Seed)
    if (!seed) {
      return
    }
    const address = yield select((state: import('../rootState').RootState) => state.User.Address)
    const tag = yield select((state: import('../rootState').RootState) => state.Messenger.PublishTagList)
    const quote = yield select((state: import('../rootState').RootState) => state.Messenger.PublishQuoteList)
    const file = yield select((state: import('../rootState').RootState) => state.Messenger.PublishFileList)
    const last_bulletin = yield call(() => dbAPI.getLastBulletin(address))
    const content = payload.content
    if (!content) {
      Logger.error('[PublishBulletin] missing content')
      return
    }
    let bulletin_json: BulletinItem
    let timestamp = Date.now()
    if (last_bulletin === null) {
      bulletin_json = (yield call(() =>
        mgAPI.genBulletinJson(seed, 1, GenesisHash, tag, quote, file, content, timestamp)
      )) as BulletinItem
    } else {
      bulletin_json = (yield call(() =>
        mgAPI.genBulletinJson(
          seed,
          last_bulletin.sequence + 1,
          last_bulletin.hash,
          tag,
          quote,
          file,
          content,
          timestamp
        )
      )) as BulletinItem
    }
    const bulletin_json_hash = QuarterSHA512Message(bulletin_json)
    const result = yield call(() =>
      dbAPI.addBulletin(
        bulletin_json_hash,
        address,
        bulletin_json.Sequence,
        bulletin_json.PreHash,
        bulletin_json.Content,
        bulletin_json,
        bulletin_json.Timestamp
      )
    )
    if (result) {
      if (bulletin_json.Tag) {
        const tags = bulletin_json.Tag
        yield call(() => dbAPI.addTagsToBulletin(bulletin_json_hash, bulletin_json.Timestamp, tags))
      }
      if (bulletin_json.Quote) {
        const quotes = bulletin_json.Quote
        yield call(() => dbAPI.addReplyToBulletins(quotes, bulletin_json_hash, bulletin_json.Timestamp))
      }
      if (bulletin_json.File) {
        const files = bulletin_json.File
        yield call(() => dbAPI.addFilesToBulletin(bulletin_json_hash, files))
      }
    }
    yield put(setCurrentBulletinSequence(bulletin_json.Sequence))
    yield put(setPublishTagList([]))
    yield put(setPublishQuoteList([]))
    yield put(setPublishFileList([]))
    yield fork(RefreshPortalBulletin)
    const bulletin_address = yield select((state: import('../rootState').RootState) => state.Messenger.BulletinAddress)
    if (bulletin_address === address) {
      yield fork(LoadAddressBulletin, { payload: { address: address, page: 1 } })
    }
    yield call(SendMessage, { msg: JSON.stringify(bulletin_json) })
  } catch (e) {
    Logger.error('[PublishBulletin] failed:', getErrorMessage(e))
    yield put(setFlashNoticeMessage({ message: i18n.t('bulletin.publish_failed'), duration: FLASH_DURATION_MS }))
  }
}

export function* BulletinTagAdd({ payload }: { payload: PayloadOf<typeof BulletinTagAddAction> }): Generator<any, any, any> {
  try {
    const old_list = yield select((state: import('../rootState').RootState) => state.Messenger.PublishTagList)
    const tag_list = payload.tag_list
    if (!tag_list || tag_list.length === 0) {
      return
    }
    let new_list = [...old_list, ...tag_list]
    new_list = [...new Set(new_list)]
    if (new_list.length > ListItemMax) {
      new_list.shift()
    }
    yield put(setPublishTagList(new_list))
  } catch (e) {
    Logger.error('[BulletinTagAdd] failed:', getErrorMessage(e))
    yield put(setFlashNoticeMessage({ message: i18n.t('bulletin.add_tag_failed'), duration: 3000 }))
  }
}

export function* BulletinTagDel({ payload }: { payload: PayloadOf<typeof BulletinTagDelAction> }): Generator<any, any, any> {
  try {
    const old_list = yield select((state: import('../rootState').RootState) => state.Messenger.PublishTagList)
    let new_list = [...old_list]
    new_list = new_list.filter((t: string) => t !== payload.Tag)
    yield put(setPublishTagList(new_list))
  } catch (e) {
    Logger.error('[BulletinTagDel] failed:', getErrorMessage(e))
    yield put(setFlashNoticeMessage({ message: i18n.t('bulletin.remove_tag_failed'), duration: 3000 }))
  }
}

export function* BulletinQuoteAdd({ payload }: { payload: PayloadOf<typeof BulletinQuoteAddAction> }): Generator<any, any, any> {
  try {
    const old_list = yield select((state: import('../rootState').RootState) => state.Messenger.PublishQuoteList)
    for (let i = 0; i < old_list.length; i++) {
      const quote = old_list[i]
      if (quote.Hash === payload.Hash) {
        return
      }
    }
    const new_list = [...old_list, payload]
    if (new_list.length > ListItemMax) {
      new_list.shift()
    }
    yield put(setPublishQuoteList(new_list))
  } catch (e) {
    Logger.error('[BulletinQuoteAdd] failed:', getErrorMessage(e))
    yield put(setFlashNoticeMessage({ message: i18n.t('bulletin.add_quote_failed'), duration: 3000 }))
  }
}

export function* BulletinQuoteDel({ payload }: { payload: PayloadOf<typeof BulletinQuoteDelAction> }): Generator<any, any, any> {
  try {
    const old_list = yield select((state: import('../rootState').RootState) => state.Messenger.PublishQuoteList)
    let new_list = [...old_list]
    new_list = new_list.filter((q: { Hash: string }) => q.Hash !== payload.Hash)
    yield put(setPublishQuoteList(new_list))
  } catch (e) {
    Logger.error('[BulletinQuoteDel] failed:', getErrorMessage(e))
    yield put(setFlashNoticeMessage({ message: i18n.t('bulletin.remove_quote_failed'), duration: 3000 }))
  }
}

export function* BulletinReply({ payload }: { payload: PayloadOf<typeof BulletinReplyAction> }): Generator<any, any, any> {
  yield call(BulletinQuoteAdd, { payload: payload })
  yield put(setPublishFlag(true))
}

export function* BulletinQuote({ payload }: { payload: PayloadOf<typeof BulletinQuoteAction> }): Generator<any, any, any> {
  yield call(BulletinQuoteAdd, { payload: payload })
  yield put(setFlashNoticeMessage({ message: i18n.t('bulletin.quote_success'), duration: FLASH_DURATION_MS }))
}

export function* saveLocalFile(hash: string, content: Uint8Array): Generator<any, any, any> {
  try {
    const base_dir = yield select((state: import('../rootState').RootState) => state.Common.AppBaseDir)
    const hash_subpath = buildFileSubPath(hash)
    const file_dir = yield call(() => path.join(base_dir, FileDir, ...hash_subpath))
    yield call(() => mkdir(file_dir, { recursive: true }))
    const save_file_path = yield call(() => path.join(file_dir, hash))
    yield call(() => writeFile(save_file_path, content))
  } catch (e) {
    Logger.error('[saveLocalFile] failed for', hash, getErrorMessage(e))
  }
}

export function* BulletinFileAdd({ payload }: { payload: PayloadOf<typeof BulletinFileAddAction> }): Generator<any, any, any> {
  try {
    const file_path = payload.file_path
    if (!file_path) {
      Logger.error('[BulletinFileAdd] missing file_path')
      return
    }
    const fileNameWithExt = yield call(() => path.basename(file_path))
    const ext = yield call(() => path.extname(fileNameWithExt))
    const name = yield call(() => path.basename(fileNameWithExt, ext))
    const file_info = yield call(() => stat(file_path))
    if (file_info.size > FileMaxSize) {
      yield put(
        setFlashNoticeMessage({
          message: i18n.t('file.size_too_large', { maxSize: filesize_format(FileMaxSize) }),
          duration: FLASH_DURATION_MS
        })
      )
    } else {
      const content = yield call(() => readFile(file_path))
      const hash = yield call(FileHashAsync, content)

      const chunk_length = Math.ceil(file_info.size / FileChunkSize)
      const file = yield call(() => dbAPI.getFileByHash(hash))
      if (file === null) {
        yield call(() => saveLocalFile(hash, content))
        yield call(() => dbAPI.addFile(hash, file_info.size, Date.now(), chunk_length, chunk_length, true))
      } else {
        yield call(() => saveLocalFile(hash, content))
        yield call(() => dbAPI.localFileSaved(hash, chunk_length, Date.now()))
      }

      // Paste-staging cleanup: staging files are only safe to delete once the
      // attachment is hashed and persisted. User-selected originals are untouched.
      if (payload.paste_staging) {
        try {
          yield call(() => remove(file_path))
        } catch (e) {
          Logger.error('[BulletinFileAdd] failed to remove staging file', file_path, getErrorMessage(e))
        }
      }

      const new_file = {
        Name: name,
        Ext: ext,
        Size: file_info.size,
        Hash: hash
      }
      const old_list = yield select((state: import('../rootState').RootState) => state.Messenger.PublishFileList)
      for (let i = 0; i < old_list.length; i++) {
        const file = old_list[i]
        if (file.hash === new_file.Hash) {
          return
        }
      }
      const new_list = [...old_list, new_file]
      if (new_list.length > ListItemMax) {
        new_list.shift()
      }
      yield put(setPublishFileList(new_list))
    }
  } catch (e) {
    Logger.error('[BulletinFileAdd] failed:', getErrorMessage(e))
  }
}

export function* BulletinFileDel({ payload }: { payload: PayloadOf<typeof BulletinFileDelAction> }): Generator<any, any, any> {
  try {
    const old_list = yield select((state: import('../rootState').RootState) => state.Messenger.PublishFileList)
    let new_list = [...old_list]
    new_list = new_list.filter((f: { Hash: string }) => f.Hash !== payload.Hash)
    yield put(setPublishFileList(new_list))
  } catch (e) {
    Logger.error('[BulletinFileDel] failed:', getErrorMessage(e))
    yield put(setFlashNoticeMessage({ message: i18n.t('bulletin.delete_failed'), duration: 3000 }))
  }
}

export function* BulletinMarkToggle({ payload }: { payload: PayloadOf<typeof BulletinMarkToggleAction> }): Generator<any, any, any> {
  try {
    if (!payload.hash) {
      return
    }
    const bulletin_db = yield call(() => dbAPI.getBulletinByHash(payload.hash as string))
    if (bulletin_db !== null) {
      yield call(() => dbAPI.toggleBulletinMark(payload.hash as string, !bulletin_db.is_marked))
      yield put(
        setFlashNoticeMessage({
          message: i18n.t(bulletin_db.is_marked ? 'bulletin.unmarked' : 'bulletin.marked'),
          duration: FLASH_DURATION_MS
        })
      )
    }
  } catch (e) {
    Logger.error('[BulletinMarkToggle] failed for', payload.hash, getErrorMessage(e))
  }
}

export function* SubscribeFollow(): Generator<any, any, any> {
  try {
    const seed = yield select((state: import('../rootState').RootState) => state.User.Seed)
    if (!seed) {
      return
    }
    const follow_list = yield select((state: import('../rootState').RootState) => state.User.FollowList)
    const subscribe_request = yield call(() => mgAPI.genBulletinSubscribe(seed, follow_list))
    yield call(SendMessage, { msg: JSON.stringify(subscribe_request) })
  } catch (e) {
    Logger.error('[SubscribeFollow] failed:', getErrorMessage(e))
  }
}

// ==================== Bulletin Management ====================

/**
 * Load bulletin management list with filter support.
 * filter: 'all' | 'mine' | 'bookmarked' | 'followed'
 */
export function* LoadBulletinManagement({ payload = {} }: { payload?: PayloadOf<typeof LoadBulletinManagementAction> }): Generator<any, any, any> {
  const { filter, page } = payload
  try {
    const address = yield select((state: import('../rootState').RootState) => state.User.Address)
    const p = page || 1

    let bulletins, total

    switch (filter) {
      case 'mine':
        bulletins = yield call(() => dbAPI.getBulletinsForManagement({ filter: 'mine', address, page: p }))
        total = yield call(() => dbAPI.getBulletinCountForManagement({ filter: 'mine', address }))
        break
      case 'followed':
        bulletins = yield call(() => dbAPI.getBulletinsForManagement({ filter: 'followed', address, page: p }))
        total = yield call(() => dbAPI.getBulletinCountForManagement({ filter: 'followed', address }))
        break
      case 'bookmarked':
        bulletins = yield call(() => dbAPI.getBulletinsForManagement({ filter: 'bookmarked', address, page: p }))
        total = yield call(() => dbAPI.getBulletinCountForManagement({ filter: 'bookmarked', address }))
        break
      default:
        bulletins = yield call(() => dbAPI.getBulletinsForManagement({ filter: 'all', page: p }))
        total = yield call(() => dbAPI.getBulletinCountForManagement({ filter: 'all' }))
        break
    }

    const total_page = calcTotalPage(total, BulletinPageSize)

    yield put(setPortalBulletinList({ List: bulletins, Page: p, TotalPage: total_page }))
    yield put(
      setFlashNoticeMessage({
        message: i18n.t('bulletin.loaded_bulletins', { count: bulletins.length, total }),
        duration: FLASH_DURATION_MS
      })
    )
  } catch (e) {
    Logger.error('[LoadBulletinManagement] failed:', getErrorMessage(e))
    yield put(setFlashNoticeMessage({ message: i18n.t('bulletin.load_list_failed'), duration: FLASH_DURATION_MS }))
  }
}

/**
 * Delete a single bulletin by hash.
 */
export function* DeleteBulletin({ payload = {} }: { payload?: PayloadOf<typeof DeleteBulletinAction> }): Generator<any, any, any> {
  const { hash, filter, page } = payload
  if (!hash) {
    Logger.error('[DeleteBulletin] missing hash')
    return
  }
  try {
    yield call(() => dbAPI.deleteBulletin(hash))
    yield put(
      setFlashNoticeMessage({
        message: i18n.t('bulletin.deleted', { hash: hash.substring(0, 12) }),
        duration: FLASH_DURATION_MS
      })
    )
    yield call(LoadBulletinManagement, { payload: { filter, page } })
  } catch (e) {
    Logger.error('[DeleteBulletin] failed for', hash, getErrorMessage(e))
    yield put(setFlashNoticeMessage({ message: i18n.t('bulletin.delete_failed'), duration: FLASH_DURATION_MS }))
  }
}

/**
 * Clear all cached bulletins from the local database.
 */
export function* ClearAllBulletins(): Generator<any, any, any> {
  try {
    const count = yield call(() => dbAPI.clearAllBulletins())
    yield put(setPortalBulletinList({ List: [], Page: 1, TotalPage: 0 }))
    yield put(setFollowBulletinList({ List: [], Page: 1, TotalPage: 0 }))
    yield put(setBookmarkBulletinList({ List: [], Page: 1, TotalPage: 0 }))
    yield put(setAddressBulletinList({ List: [], Page: 1, TotalPage: 0 }))
    yield put(setRandomBulletinList([]))
    yield put(setDisplayBulletin(null))
    // Clear the tag/address selectors — no bulletins left
    yield put(setAllTagsList([]))
    yield put(setAllBulletinAddressesList([]))
    yield put(setFlashNoticeMessage({ message: i18n.t('bulletin.cleared', { count }), duration: FLASH_DURATION_MS }))
  } catch (e) {
    Logger.error('[ClearAllBulletins] failed:', getErrorMessage(e))
    yield put(setFlashNoticeMessage({ message: i18n.t('bulletin.clear_failed'), duration: FLASH_DURATION_MS }))
  }
}

// ==================== File Management ====================

/**
 * Load cached files list with on-disk verification.
 * Batches file stat checks in groups of 50 for performance.
 * Both payload fields have fallbacks in the body (page || 1, category || 'all'),
 * so the caller in ClearOrphanedFiles legitimately passes only { page }.
 * Called both as a takeEvery worker (full Action) and directly via call
 * (bare payload object), so `type` is optional.
 */
export function* LoadCachedFiles({ payload = {} }: { payload?: PayloadOf<typeof LoadCachedFilesAction> }): Generator<any, any, any> {
  const page = payload.page
  const category = payload.category
  try {
    const base_dir = yield select((state: import('../rootState').RootState) => state.Common.AppBaseDir)
    if (!base_dir) {
      yield put(setFlashNoticeMessage({ message: i18n.t('file.app_dir_not_available'), duration: FLASH_DURATION_MS }))
      return
    }

    const p = page || 1
    const cat = category || 'all'
    const pageSize = BulletinPageSize

    let files

    files = yield call(() => dbAPI.getFilesForManagement({ category: cat, page: p, pageSize }))

    const total = yield call(() => dbAPI.getFileCountForManagement({ category: cat }))
    const total_page = calcTotalPage(total, BulletinPageSize)

    // Batch on-disk verification in groups of 50
    const BATCH_SIZE = 50
    let verifiedFiles: Array<FileManagementRow & { on_disk: boolean; disk_size: number | null }> = []
    for (let start = 0; start < files.length; start += BATCH_SIZE) {
      const batch = files.slice(start, start + BATCH_SIZE)
      const results = yield all(
        batch.map((file: { hash: string }) =>
          call(async () => {
            const filePath = await getFileFullPath(base_dir, file.hash)
            return statFile(filePath)
          })
        )
      )
      for (let i = 0; i < batch.length; i++) {
        verifiedFiles.push({
          ...batch[i],
          on_disk: results[i]?.exists || false,
          disk_size: results[i]?.size ?? null
        })
      }
    }

    const fileTotalSize = yield call(() => dbAPI.getFileSizeSum())

    yield put(
      setFlashNoticeMessage({
        message: i18n.t('file.loaded_files', {
          count: verifiedFiles.length,
          totalSize: filesize_format(fileTotalSize)
        }),
        duration: FLASH_DURATION_MS
      })
    )

    // Return via the file-management list for reuse of existing UI infrastructure
    yield put(setFileManagementList({ List: verifiedFiles, Page: p, TotalPage: total_page }))
  } catch (e) {
    Logger.error('[LoadCachedFiles] failed:', getErrorMessage(e))
    yield put(setFlashNoticeMessage({ message: i18n.t('file.failed_to_load_list'), duration: FLASH_DURATION_MS }))
  }
}

/**
 * Delete a cached file from both filesystem and database.
 */
export function* DeleteCachedFile({ payload = {} }: { payload?: PayloadOf<typeof DeleteCachedFileAction> }): Generator<any, any, any> {
  const { hash, category, page } = payload
  if (!hash) {
    Logger.error('[DeleteCachedFile] missing hash')
    return
  }
  try {
    const base_dir = yield select((state: import('../rootState').RootState) => state.Common.AppBaseDir)
    if (!base_dir) {
      yield put(setFlashNoticeMessage({ message: i18n.t('file.app_dir_not_available'), duration: FLASH_DURATION_MS }))
      return
    }

    // Remove from filesystem
    const filePath = yield call(() => getFileFullPath(base_dir, hash))
    yield call(deleteFile, filePath)

    // Remove DB references then the file record itself
    yield call(() => dbAPI.removeFileReferences(hash))
    yield call(() => dbAPI.deleteFileRecord(hash))

    yield put(
      setFlashNoticeMessage({
        message: i18n.t('file.deleted', { hash: hash.substring(0, 12) }),
        duration: FLASH_DURATION_MS
      })
    )

    // Reload the file list
    yield call(LoadCachedFiles, { payload: { category, page } })
  } catch (e) {
    Logger.error('[DeleteCachedFile] failed for', hash, getErrorMessage(e))
    yield put(setFlashNoticeMessage({ message: i18n.t('file.failed_to_delete'), duration: FLASH_DURATION_MS }))
  }
}

/**
 * Clear orphaned files — those with no references in bulletin_files, private_chat_files, or group_chat_files.
 */
export function* ClearOrphanedFiles(): Generator<any, any, any> {
  try {
    const base_dir = yield select((state: import('../rootState').RootState) => state.Common.AppBaseDir)
    if (!base_dir) {
      yield put(setFlashNoticeMessage({ message: i18n.t('file.app_dir_not_available'), duration: FLASH_DURATION_MS }))
      return
    }

    // Get orphaned file hashes
    const orphanHashes = yield call(() => dbAPI.getOrphanedFileHashes())
    let deletedCount = 0

    for (const hash of orphanHashes) {
      // Remove from filesystem
      const filePath = yield call(() => getFileFullPath(base_dir, hash))
      const removed = yield call(deleteFile, filePath)
      if (removed) {
        deletedCount++
      }

      // Remove DB references and file record
      yield call(() => dbAPI.removeFileReferences(hash))
      yield call(() => dbAPI.deleteFileRecord(hash))
    }

    yield put(
      setFlashNoticeMessage({
        message: i18n.t('file.orphaned_cleared', { count: deletedCount }),
        duration: FLASH_DURATION_MS
      })
    )

    // Reload the file list
    yield call(LoadCachedFiles, { payload: { page: 1 } })
  } catch (e) {
    Logger.error('[ClearOrphanedFiles] failed:', getErrorMessage(e))
    yield put(setFlashNoticeMessage({ message: i18n.t('file.failed_to_clear_orphaned'), duration: FLASH_DURATION_MS }))
  }
}
