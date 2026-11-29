import { Buffer } from 'buffer'
import Elliptic from 'elliptic'
import * as rippleKeyPairs from 'ripple-keypairs'

// Module-level EC curve singleton — avoids re-initializing on every ECDH handshake.
const ec = new Elliptic.ec('secp256k1')
import { invoke } from '@tauri-apps/api/core'
import * as path from '@tauri-apps/api/path'
import { open, readFile, writeFile, remove, mkdir, SeekMode } from '@tauri-apps/plugin-fs'
import { cancelled, call, fork, put, select, take } from 'redux-saga/effects'

import { dbAPI } from '../../db'
import {
  AvatarDir,
  FileChunkSize,
  FileDir,
  FILE_REQUEST_TTL_MS,
  SessionType,
  DefaultPartition,
  FLASH_DURATION_MS
} from '../../lib/AppConst'
import {
  AesDecrypt,
  AesDecryptBuffer,
  AesEncrypt,
  AesEncryptBuffer,
  FileHashAsync,
  genAESKey,
  HalfSHA512,
  QuarterSHA512Message,
  getErrorMessage,
  getErrorStack
} from '../../lib/AppUtil'
import { getAvatarIconBytes } from '../../lib/TrayFlashUtil'
import Logger from '../../lib/Logger'
import { playNotificationSound } from '../../lib/SoundUtil'
import { mgAPI } from '../../lib/MessageGenerator'
import {
  ActionCode,
  FileRequestType,
  GenesisHash,
  ObjectType,
  Epoch,
  MessageObjectType,
  MessageCode,
  ControlActionCode,
  ErrorMessageMap
} from '../../lib/MessengerConst'
import {
  DHSequence,
  FileHash,
  Uint32ToBuffer,
  VerifyJsonSignature,
  getMemberIndex,
  getMemberByIndex,
  ArrayBufferToUint32,
  buildFileSubPath,
  buildFileFullPath
} from '../../lib/MessengerUtil'
import { globalWsChannel } from '../../lib/WebsocketUtil'
import {
  setServerAddressList,
  setDisplayBulletin,
  setDisplayBulletinReplyList,
  setTagBulletinList,
  appendRandomBulletins,
  setRandomBulletinLoading,
  markFileSaved,
  setFileStatus,
  appendCurrentSessionMessage,
  setSiteURL
} from '../slices/MessengerSlice'
import { setFlashNoticeMessage } from '../slices/CommonSlice'

// Schema validators used by WS handlers
import {
  checkAvatarRequestSchema,
  checkBulletinRequestSchema,
  checkBulletinSchema,
  checkECDHHandshakeSchema,
  checkFileRequestSchema,
  checkGroupListSchema,
  checkGroupMessageListSchema,
  checkGroupMessageSyncSchema,
  checkGroupSyncSchema,
  checkMessageObjectSchema,
  checkPrivateMessageSchema,
  checkPrivateMessageSyncSchema,
  deriveJson,
  checkReplyBulletinListSchema,
  checkTagBulletinListSchema,
  checkAvatarListSchema,
  checkRandomBulletinListSchema,
  checkServerAddressListSchema,
  checkDeclareSchema
} from '../../lib/MessageSchemaVerifier'

// Core messaging
import type { Action } from 'redux'
import type {
  AvatarListMessage,
  AvatarObject,
  AvatarRequestMessage,
  BulletinItem,
  BulletinRequestMessage,
  ECDHHandshakeMessage,
  FileRequestMessage,
  GroupListMessage,
  GroupMessageListMessage,
  GroupMessageSyncMessage,
  GroupSyncMessage,
  PrivateMessage,
  PrivateMessageSyncMessage,
  RandomBulletinListMessage,
  ReplyBulletinListMessage,
  ServerAddressListMessage,
  ServerNotifyMessage,
  TagBulletinListMessage
} from '@ripplemessenger/protocol'
import type { BulletinRow } from '../rootState'
import { SendMessage, getFileRequestList, setFileRequestList, safeFork, type FileRequestItem } from './messenger.core'

// Bulletin & avatar
import {
  CacheBulletin,
  RequestNextBulletin,
  LoadAddressBulletin,
  AvatarRequest,
  RequestAvatarFile,
  SubscribeFollow,
  FetchFollowBulletin
} from './messenger.bulletin'

// File transfer
import { FetchBulletinFile, FetchPrivateChatFile, FetchGroupChatFile } from './messenger.file'

// Storage management (to refresh UI after file download completes)
import { LoadFileManagementList as LoadFileManagementListAction, GenerateVideoCover } from './messenger.actions'

// Private chat
import { AutoSyncPrivateMessages, SyncPrivateMessage, InitHandshake } from './messenger.private'

// Group chat
import { GroupSync } from './messenger.group'

// Session management
import { LoadSessionList, BumpSession } from './messenger.session'

// Server management & group list (stays in MessengerSaga.js)
import { UpdateConnStatus, LoadGroupList, LoadGroupRequestList } from './MessengerSaga'
import { getSettingBool, getSettingString } from '../../lib/SettingsUtil'

/**
 * Message event routed to listeners from the global WS channel (see lib/WebsocketUtil).
 */
type WsMessageAction = {
  type: string
  key?: string
  data?: any
  isBinary?: boolean
  status?: number | string
}

/**
 * Opts for the shared file-chunk receiver.
 */
interface ReceiveFileChunkOpts {
  /**
 * Absolute path for the file being received.
 */
  filePath: string
  /**
 * Content bytes (already decrypted if needed).
 */
  content: Uint8Array
  /**
 * The matching FileRequest entry (Nonce, Hash, ChunkCursor).
 */
  request: FileRequestItem
  /**
 * DB file record — dbAPI.getFileByHash returns any (untyped DB layer).
 */
  file: any
  /**
 * Saga to call when more chunks are needed.
 */
  fetchNext: (...args: any[]) => Generator<any, any, any>
  /**
 * Payload to pass to fetchNext.
 */
  fetchNextPayload: Record<string, any>
}

// ---------- Binary message handlers (file chunk reception) ----------

function* handleBinaryAvatar(request: FileRequestItem, content: Uint8Array): Generator<any, any, any> {
  try {
    const content_hash = FileHash(content)
    if (request.Hash === content_hash) {
      const address = request.Address
      if (!address) {
        Logger.error('[handleBinaryAvatar] missing Address for', request.Hash)
        return
      }
      const base_dir = yield call(() => path.resourceDir())
      const avatar_dir = yield call(() => path.join(base_dir, AvatarDir))
      yield call(() => mkdir(avatar_dir, { recursive: true }))
      const avatar_path = `${avatar_dir}/${address}.png`
      yield call(() => writeFile(avatar_path, content))
      yield call(() => dbAPI.updateAvatarIsSaved(address, true, Date.now()))
    }
  } catch (e) {
    Logger.error('[handleBinaryAvatar] failed for', request.Hash, getErrorMessage(e))
  }
}

/**
 * Shared helper: write a file chunk to disk, update tracking state, and either
 * fetch the next chunk or verify the completed file.
 */
function* receiveFileChunk({ filePath, content, request, file, fetchNext, fetchNextPayload }: ReceiveFileChunkOpts): Generator<any, any, any> {
  if (file.chunk_cursor < file.chunk_length && file.chunk_cursor + 1 === request.ChunkCursor) {
    yield call(() => writeFile(filePath, content, { append: true }))
    setFileRequestList(getFileRequestList().filter((r) => r.Nonce !== request.Nonce))
    const current_chunk_cursor = file.chunk_cursor + 1
    yield call(() => dbAPI.updateFileChunkCursor(request.Hash, current_chunk_cursor, Date.now()))
    // Live progress for chat UI markers (N/M)
    yield put(
      setFileStatus({ hash: request.Hash, is_saved: false, cursor: current_chunk_cursor, length: file.chunk_length })
    )
    if (current_chunk_cursor < file.chunk_length) {
      yield call(fetchNext, { payload: fetchNextPayload })
    } else {
      // Use the async native (Web Crypto) digest here: the sync CryptoJS path
      // runs on the JS main thread at ~10 MB/s, i.e. ~6 s of frozen UI for a
      // 64 MB attachment. crypto.subtle.digest is native and off-thread (~650 MB/s).
      const hash = yield call(FileHashAsync, yield call(() => readFile(filePath)))
      if (hash === request.Hash) {
        Logger.info('[📥 receiveFileChunk] ✅ Hash verified, marking file as saved')
        yield call(() => dbAPI.remoteFileSaved(request.Hash, Date.now()))
        // Notify chat/bulletin image components so they re-try loading the file
        yield put(markFileSaved({ hash: request.Hash }))
        // Generate video cover if this is a video file (idempotent, fails soft)
        yield put(GenerateVideoCover({ hash: request.Hash }))
        // Mark as saved in the status map for chat UI markers
        yield put(
          setFileStatus({ hash: request.Hash, is_saved: true, cursor: file.chunk_length, length: file.chunk_length })
        )
        // Refresh the file management UI so Pending → Saved updates immediately
        yield put(LoadFileManagementListAction({ category: 'bulletin', page: 1 }))
      } else {
        Logger.error(
          '[📥 receiveFileChunk] ❌ Hash mismatch for ' + request.Hash + ': expected=' + request.Hash + ' got=' + hash
        )
        yield call(() => remove(filePath))
        yield call(() => dbAPI.updateFileChunkCursor(request.Hash, 0, Date.now()))
        // Mark as failed so the chat UI shows a retry marker instead of a stuck progress
        yield put(
          setFileStatus({ hash: request.Hash, is_saved: false, cursor: 0, length: file.chunk_length, failed: true })
        )
        yield put(setFlashNoticeMessage({ message: '文件校验失败，正在重试...', duration: 3000 }))
        Logger.info('[📥 receiveFileChunk] Reset cursor to 0, re-requesting...')
        yield call(fetchNext, { payload: fetchNextPayload })
      }
    }
  } else if (file.chunk_cursor + 1 !== request.ChunkCursor) {
    // Out-of-order chunk — re-request the expected cursor instead of silently dropping
    Logger.warn(
      `[📥 receiveFileChunk] Unexpected chunk order for ${request.Hash}: db_cursor=${file.chunk_cursor}, received_chunk=${request.ChunkCursor}`
    )
    setFileRequestList(getFileRequestList().filter((r) => r.Nonce !== request.Nonce))
    yield call(fetchNext, { payload: fetchNextPayload }) // Re-request expected chunk
  } else {
    // File already fully fetched — no-op (silent success)
    setFileRequestList(getFileRequestList().filter((r) => r.Nonce !== request.Nonce))
  }
}

function* handleBinaryBulletinFile(request: FileRequestItem, content: Uint8Array): Generator<any, any, any> {
  try {
    const base_dir = yield call(() => path.resourceDir())
    const hash_subpath = buildFileSubPath(request.Hash)
    const file_dir = yield call(() => path.join(base_dir, FileDir, ...hash_subpath))
    yield call(() => mkdir(file_dir, { recursive: true }))
    const file_path = yield call(() => path.join(file_dir, request.Hash))
    const file = yield call(() => dbAPI.getFileByHash(request.Hash))
    if (file === null) {
      Logger.warn('[📥 handleBinaryBulletinFile] File record not found in DB for hash=' + request.Hash)
      return
    }
    yield call(receiveFileChunk, {
      filePath: file_path,
      content,
      request,
      file,
      fetchNext: FetchBulletinFile,
      fetchNextPayload: { hash: request.Hash }
    })
  } catch (e) {
    Logger.error('[handleBinaryBulletinFile] failed for', request.Hash, getErrorMessage(e), getErrorStack(e))
  }
}

function* handleBinaryPrivateFile(request: FileRequestItem, content: Buffer): Generator<any, any, any> {
  try {
    const base_dir = yield call(() => path.resourceDir())
    const hash_subpath = buildFileSubPath(request.Hash)
    const file_dir = yield call(() => path.join(base_dir, FileDir, ...hash_subpath))
    yield call(() => mkdir(file_dir, { recursive: true }))
    const file_path = yield call(() => path.join(file_dir, request.Hash))
    const file = yield call(() => dbAPI.getFileByHash(request.Hash))
    if (!request.aes_key) {
      Logger.error('[handleBinaryPrivateFile] missing aes_key for', request.Hash)
      return
    }
    const decrypted_content = AesDecryptBuffer(content, request.aes_key)
    yield call(receiveFileChunk, {
      filePath: file_path,
      content: decrypted_content,
      request,
      file,
      fetchNext: FetchPrivateChatFile,
      fetchNextPayload: { hash: request.Hash, size: request.Size, remote: request.Address }
    })
  } catch (e) {
    Logger.error('[handleBinaryPrivateFile] failed for', request.Hash, getErrorMessage(e))
  }
}

function* handleBinaryGroupFile(request: FileRequestItem, content: Buffer, action: WsMessageAction): Generator<any, any, any> {
  try {
    const file = yield call(() => dbAPI.getFileByHash(request.Hash))
    if (file.chunk_cursor < file.chunk_length && file.chunk_cursor + 1 === request.ChunkCursor) {
      const index = yield call(() => ArrayBufferToUint32(action.data.slice(4, 8)))
      const selfAddress = request.SelfAddress
      const groupMembers = request.GroupMember
      if (!selfAddress || !groupMembers) {
        Logger.error('[handleBinaryGroupFile] missing SelfAddress or GroupMember for', request.Hash)
        return
      }
      const from = getMemberByIndex(groupMembers, index)
      if (!from) {
        Logger.error('[handleBinaryGroupFile] member index out of range for group', request.Hash)
        return
      }
      // Use the FileRequest's own timestamp, not "now". Every other DHSequence
      // call site in this file uses the message Timestamp, and the sender keys
      // off the same value; mixing in Date.now() would compute a different
      // 90-day partition sequence around a boundary and silently fail to find
      // the handshake (file never completes, no error shown).
      const ecdh_sequence = DHSequence(DefaultPartition, request.Timestamp, selfAddress, from)
      const ecdh = yield call(() => dbAPI.getHandshake(selfAddress, from, DefaultPartition, ecdh_sequence))
      if (ecdh?.aes_key) {
        const base_dir = yield call(() => path.resourceDir())
        const hash_subpath = buildFileSubPath(request.Hash)
        const file_dir = yield call(() => path.join(base_dir, FileDir, ...hash_subpath))
        yield call(() => mkdir(file_dir, { recursive: true }))
        const file_path = yield call(() => path.join(file_dir, request.Hash))
        const decrypted_content = AesDecryptBuffer(content, ecdh.aes_key)
        yield call(receiveFileChunk, {
          filePath: file_path,
          content: decrypted_content,
          request,
          file,
          fetchNext: FetchGroupChatFile,
          fetchNextPayload: { hash: request.Hash, size: request.Size, group_hash: request.GroupHash }
        })
      }
    }
  } catch (e) {
    Logger.error('[handleBinaryGroupFile] failed for', request.Hash, getErrorMessage(e))
  }
}

function* handleBinaryMessage(action: WsMessageAction): Generator<any, any, any> {
  try {
    const nonce = yield call(() => ArrayBufferToUint32(action.data.slice(0, 4)))
    setFileRequestList(getFileRequestList().filter((r) => r.Timestamp + FILE_REQUEST_TTL_MS > Date.now()))
    const fileRequests = getFileRequestList()
    let matched = false
    for (let i = 0; i < fileRequests.length; i++) {
      const request = fileRequests[i]
      if (request.Nonce === nonce) {
        matched = true
        switch (request.Type) {
          case FileRequestType.Avatar:
            yield call(handleBinaryAvatar, request, new Uint8Array(action.data.slice(4)))
            break
          case FileRequestType.File:
            yield call(handleBinaryBulletinFile, request, new Uint8Array(action.data.slice(4)))
            break
          case FileRequestType.PrivateChatFile:
            yield call(handleBinaryPrivateFile, request, Buffer.from(action.data.slice(4)))
            break
          case FileRequestType.GroupChatFile:
            yield call(handleBinaryGroupFile, request, Buffer.from(action.data.slice(8)), action)
            break
        }
      }
    }
    if (!matched) {
      Logger.warn('[📥 handleBinaryMessage] ❌ Nonce ' + nonce + ' NOT matched in FileRequestList!')
    }
  } catch (e) {
    Logger.error('[handleBinaryMessage] failed:', getErrorMessage(e), getErrorStack(e))
  }
}

// ---------- Action message handlers ----------

function* handleAvatarRequestAction(json: AvatarRequestMessage, action: WsMessageAction): Generator<any, any, any> {
  try {
    if (checkAvatarRequestSchema(json) && VerifyJsonSignature(json)) {
      let new_list: AvatarObject[] = []
      for (let i = 0; i < json.List.length; i++) {
        const avatar = json.List[i]
        const db_avatar = yield call(() => dbAPI.getAvatarByAddress(avatar.Address))
        if (db_avatar !== null && db_avatar.signed_at > avatar.SignedAt) {
          new_list.push(db_avatar.json)
        }
      }
      if (new_list.length > 0) {
        let avatar_response = { ObjectType: ObjectType.AvatarList, List: new_list }
        yield call(SendMessage, { key: action.key, msg: JSON.stringify(avatar_response) })
      }
    }
  } catch (e) {
    Logger.error('[handleAvatarRequestAction] failed:', getErrorMessage(e))
  }
}

function* handleBulletinRequestAction(json: BulletinRequestMessage, action: WsMessageAction, address: string, seed: string): Generator<any, any, any> {
  try {
    const schemaOk = checkBulletinRequestSchema(json)
    if (!schemaOk) {
      Logger.warn('[handleBulletinRequestAction] Schema validation FAILED, dropping message')
      return
    }
    const sigOk = VerifyJsonSignature(json)
    if (!sigOk) {
      Logger.warn('[handleBulletinRequestAction] Signature verification FAILED, dropping message')
      return
    }
    let bulletin = null
    if (json.Hash) {
      const target_hash = json.Hash
      bulletin = yield call(() => dbAPI.getBulletinByHash(target_hash))
    } else if (json.Address !== undefined && json.Sequence !== undefined) {
      const target_address = json.Address
      const target_seq = json.Sequence
      bulletin = yield call(() => dbAPI.getBulletinBySequence(target_address, target_seq))
    } else {
      // Schema guarantees exactly one of Hash, or Address+Sequence — anything else is malformed.
      Logger.warn('[handleBulletinRequestAction] incomplete request: missing Hash/Address/Sequence')
      return
    }
    if (bulletin !== null) {
      yield call(SendMessage, { key: action.key, msg: JSON.stringify(bulletin.json) })
    } else if (json.Address === address && json.Sequence !== undefined) {
      const target_address = json.Address
      const target_seq = json.Sequence
      const last_bulletin = yield call(() => dbAPI.getLastBulletin(target_address))
      if (last_bulletin === null) {
        if (target_seq > 1) {
          const msg = yield call(() => mgAPI.genBulletinRequest(seed, address, 1, address))
          yield call(SendMessage, { key: action.key, msg: msg })
        }
      } else if (last_bulletin.sequence + 1 < target_seq) {
        yield call(RequestNextBulletin, { key: action.key, payload: { address: address } })
      }
    }
  } catch (e) {
    Logger.error('[handleBulletinRequestAction] failed:', getErrorMessage(e), getErrorStack(e))
  }
}

function* handleFileRequestAction(json: FileRequestMessage, action: WsMessageAction, address: string, ob_address: string): Generator<any, any, any> {
  try {
    const schemaOk = checkFileRequestSchema(json)
    const sigOk = VerifyJsonSignature(json)
    if (schemaOk && sigOk) {
      if (json.FileType === FileRequestType.Avatar) {
        const avatar = yield call(() => dbAPI.getAvatarByHash(json.Hash))
        if (avatar !== null) {
          const base_dir = yield select(
            (state: import('../rootState').RootState) => state.Common.AppBaseDir
          )
          const avatar_path = yield call(() => path.join(base_dir, `/${AvatarDir}/${avatar.address}.png`))
          const content = yield call(() => readFile(avatar_path))
          const nonce = Uint32ToBuffer(json.Nonce)
          if (nonce === false) return
          yield call(SendMessage, { key: action.key, msg: Buffer.concat([nonce, content]) })
        }
      } else if (json.FileType === FileRequestType.File) {
        const file = yield call(() => dbAPI.getFileByHash(json.Hash))
        if (file !== null && file.is_saved) {
          const base_dir = yield select(
            (state: import('../rootState').RootState) => state.Common.AppBaseDir
          )
          const file_path = yield call(() => path.join(...buildFileFullPath(base_dir, FileDir, json.Hash)))
          const nonce = Uint32ToBuffer(json.Nonce)
          if (nonce === false) return
          if (file.size <= FileChunkSize) {
            const content = yield call(() => readFile(file_path))
            yield call(SendMessage, { key: action.key, msg: Buffer.concat([nonce, content]) })
          } else {
            const fileHandle = yield call(() => open(file_path, { read: true }))
            try {
              const start = (json.ChunkCursor - 1) * FileChunkSize
              fileHandle.seek(start, SeekMode.Start)
              const length = Math.min(FileChunkSize, file.size - start)
              const buffer = new Uint8Array(length)
              const bytesRead = yield call(() => fileHandle.read(buffer))
              if (bytesRead > 0) {
                const chunk = buffer.slice(0, bytesRead)
                yield call(SendMessage, { key: action.key, msg: Buffer.concat([nonce, chunk]) })
              }
            } finally {
              yield call(() => fileHandle.close())
            }
          }
        }
      } else if (json.FileType === FileRequestType.PrivateChatFile) {
        const private_chat_file = yield call(() => dbAPI.getPrivateFileByEHash(json.Hash))
        if (private_chat_file !== null) {
          const file = yield call(() => dbAPI.getFileByHash(private_chat_file.hash))
          if (file !== undefined && file.is_saved) {
            const base_dir = yield select(
              (state: import('../rootState').RootState) => state.Common.AppBaseDir
            )
            const file_path = yield call(() => path.join(...buildFileFullPath(base_dir, FileDir, file.hash)))
            const nonce = Uint32ToBuffer(json.Nonce)
            if (nonce === false) return
            if (file.size <= FileChunkSize) {
              const content = yield call(() => readFile(file_path))
              const ecdh_sequence = DHSequence(DefaultPartition, json.Timestamp, address, ob_address)
              const ecdh = yield call(() => dbAPI.getHandshake(address, ob_address, DefaultPartition, ecdh_sequence))
              if (ecdh?.aes_key) {
                const encrypted_content = AesEncryptBuffer(content, ecdh.aes_key)
                yield call(SendMessage, { key: action.key, msg: Buffer.concat([nonce, encrypted_content]) })
              }
            } else {
              const fileHandle = yield call(() => open(file_path, { read: true }))
              try {
                const start = (json.ChunkCursor - 1) * FileChunkSize
                fileHandle.seek(start, SeekMode.Start)
                const length = Math.min(FileChunkSize, file.size - start)
                const buffer = new Uint8Array(length)
                const bytesRead = yield call(() => fileHandle.read(buffer))
                if (bytesRead > 0) {
                  const chunk = buffer.slice(0, bytesRead)
                  const ecdh_sequence = DHSequence(DefaultPartition, json.Timestamp, address, ob_address)
                  const ecdh = yield call(() =>
                    dbAPI.getHandshake(address, ob_address, DefaultPartition, ecdh_sequence)
                  )
                  if (ecdh?.aes_key) {
                    const encrypted_chunk = AesEncryptBuffer(chunk, ecdh.aes_key)
                    yield call(SendMessage, { key: action.key, msg: Buffer.concat([nonce, encrypted_chunk]) })
                  }
                }
              } finally {
                yield call(() => fileHandle.close())
              }
            }
          }
        }
      } else if (json.FileType === FileRequestType.GroupChatFile) {
        const group_member_map = yield select(
          (state: import('../rootState').RootState) => state.Messenger.GroupMemberMap
        )
        const group_hash = json.GroupHash
        const group_members = group_hash ? group_member_map[group_hash] : undefined
        if (group_hash && group_members && group_members.includes(ob_address)) {
          let index = getMemberIndex(group_members, address)
          const index_u32 = Uint32ToBuffer(index)
          if (index_u32 === false) return
          const group_chat_file = yield call(() => dbAPI.getGroupFileByEHash(json.Hash))
          if (group_chat_file !== null) {
            const file = yield call(() => dbAPI.getFileByHash(group_chat_file.hash))
            if (file !== undefined && file.is_saved) {
              const base_dir = yield select(
                (state: import('../rootState').RootState) => state.Common.AppBaseDir
              )
              const file_path = yield call(() => path.join(...buildFileFullPath(base_dir, FileDir, file.hash)))
              const nonce = Uint32ToBuffer(json.Nonce)
              if (nonce === false) return
              const ecdh_sequence = DHSequence(DefaultPartition, json.Timestamp, address, ob_address)
              const ecdh = yield call(() => dbAPI.getHandshake(address, ob_address, DefaultPartition, ecdh_sequence))
              if (file.size <= FileChunkSize) {
                const content = yield call(() => readFile(file_path))
                if (ecdh?.aes_key) {
                  const encrypted_content = AesEncryptBuffer(content, ecdh.aes_key)
                  yield call(SendMessage, {
                    key: action.key,
                    msg: Buffer.concat([nonce, index_u32, encrypted_content])
                  })
                }
              } else {
                const fileHandle = yield call(() => open(file_path, { read: true }))
                try {
                  const start = (json.ChunkCursor - 1) * FileChunkSize
                  fileHandle.seek(start, SeekMode.Start)
                  const length = Math.min(FileChunkSize, file.size - start)
                  const buffer = new Uint8Array(length)
                  const bytesRead = yield call(() => fileHandle.read(buffer))
                  if (bytesRead > 0) {
                    const chunk = buffer.slice(0, bytesRead)
                    if (ecdh?.aes_key) {
                      const encrypted_chunk = AesEncryptBuffer(chunk, ecdh.aes_key)
                      yield call(SendMessage, {
                        key: action.key,
                        msg: Buffer.concat([nonce, index_u32, encrypted_chunk])
                      })
                    }
                  }
                } finally {
                  yield call(() => fileHandle.close())
                }
              }
            }
          }
        }
      }
    }
  } catch (e) {
    Logger.error('[handleFileRequestAction] failed:', getErrorMessage(e))
  }
}

function* handlePrivateMessageSyncAction(json: PrivateMessageSyncMessage, action: WsMessageAction, address: string, ob_address: string): Generator<any, any, any> {
  try {
    if (checkPrivateMessageSyncSchema(json) && VerifyJsonSignature(json)) {
      const friend = yield call(() => dbAPI.getFriend(address, ob_address))
      if (friend !== null) {
        const unsyncMessageList = yield call(() =>
          dbAPI.getUnsyncPrivateSession(address, ob_address, json.PairSequence, json.SelfSequence)
        )
        for (let i = 0; i < unsyncMessageList.length; i++) {
          const msg = unsyncMessageList[i]
          yield call(SendMessage, { key: action.key, msg: msg.json })
        }
      }
    }
  } catch (e) {
    Logger.error('[handlePrivateMessageSyncAction] failed:', getErrorMessage(e))
  }
}

function* handleGroupSyncAction(json: GroupSyncMessage, action: WsMessageAction): Generator<any, any, any> {
  try {
    if (checkGroupSyncSchema(json) && VerifyJsonSignature(json)) {
      const group_list = yield select(
        (state: import('../rootState').RootState) => state.Messenger.GroupList
      )
      let tmp_list: any[] = []
      for (let i = 0; i < group_list.length; i++) {
        const group = group_list[i]
        if (group.delete_json !== null) {
          tmp_list.push(group.delete_json)
        } else {
          tmp_list.push(group.create_json)
        }
      }
      if (tmp_list.length > 0) {
        let group_response = { ObjectType: ObjectType.GroupList, List: tmp_list }
        yield call(SendMessage, { key: action.key, msg: JSON.stringify(group_response) })
      }
    }
  } catch (e) {
    Logger.error('[handleGroupSyncAction] failed:', getErrorMessage(e))
  }
}

function* handleGroupMessageSyncAction(json: GroupMessageSyncMessage, action: WsMessageAction, address: string, ob_address: string, seed: string): Generator<any, any, any> {
  try {
    if (checkGroupMessageSyncSchema(json) && VerifyJsonSignature(json)) {
      let timestamp = Date.now()
      const group = yield call(() => dbAPI.getGroupByHash(json.Hash))
      if (group === null) {
        yield call(GroupSync, { key: action.key })
      } else if (group.is_accepted === true && (group.created_by === ob_address || group.member.includes(ob_address))) {
        const ecdh_sequence = DHSequence(DefaultPartition, timestamp, address, ob_address)
        let ecdh = yield call(() => dbAPI.getHandshake(address, ob_address, DefaultPartition, ecdh_sequence))
        if (ecdh === null && address !== ob_address) {
          yield call(InitHandshake, { ecdh_sequence: ecdh_sequence, pair_address: ob_address })
          ecdh = yield call(() => dbAPI.getHandshake(address, ob_address, DefaultPartition, ecdh_sequence))
        }
        if (ecdh === null || ecdh.aes_key === null) {
          if (ecdh) {
            yield fork(safeFork, SendMessage, { key: action.key, msg: JSON.stringify(ecdh.self_json) })
          }
        } else {
          let tmp_msg_list: any[] = []
          if (json.Sequence === 0) {
            tmp_msg_list = yield call(() => dbAPI.getUnsyncGroupSession(json.Hash, Epoch))
          } else {
            const current_msg = yield call(() =>
              dbAPI.getGroupMessageBySequence(json.Hash, json.Address, json.Sequence)
            )
            if (current_msg !== null) {
              tmp_msg_list = yield call(() => dbAPI.getUnsyncGroupSession(json.Hash, current_msg.signed_at))
            } else {
              const last_group_member_msg = yield call(() => dbAPI.getLastGroupMemberMessage(json.Hash, json.Address))
              let group_member_sequence = 0
              if (last_group_member_msg !== null) {
                group_member_sequence = last_group_member_msg.sequence
              }
              const group_msg_sync_request = yield call(() =>
                mgAPI.genGroupMessageSync(seed, json.Hash, json.Address, group_member_sequence, json.Address)
              )
              yield call(SendMessage, { key: action.key, msg: JSON.stringify(group_msg_sync_request) })
            }
          }
          if (tmp_msg_list.length > 0) {
            let list: any[] = []
            for (let i = 0; i < tmp_msg_list.length; i++) {
              const tmp_msg = tmp_msg_list[i]
              let tmp_msg_json = JSON.parse(tmp_msg.json)
              let encrypt_content = AesEncrypt(tmp_msg_json.Content, ecdh.aes_key)
              tmp_msg_json.Content = encrypt_content
              delete tmp_msg_json['ObjectType']
              delete tmp_msg_json['GroupHash']
              list.push(tmp_msg_json)
            }
            const group_msg_list_json = yield call(() =>
              mgAPI.genGroupMessageList(seed, json.Hash, ob_address, list, timestamp)
            )
            yield call(SendMessage, { key: action.key, msg: JSON.stringify(group_msg_list_json) })
          }
        }
      }
    }
  } catch (e) {
    Logger.error('[handleGroupMessageSyncAction] failed:', getErrorMessage(e))
  }
}

// ---------- Action message dispatcher ----------
function* handleActionMessage(json: any, action: WsMessageAction, address: string, seed: string): Generator<any, any, any> {
  try {
    let ob_address = rippleKeyPairs.deriveAddress(json.PublicKey)
    switch (json.Action) {
      case ActionCode.AvatarRequest:
        yield call(handleAvatarRequestAction, json, action)
        break
      case ActionCode.BulletinRequest:
        yield call(handleBulletinRequestAction, json, action, address, seed)
        break
      case ActionCode.FileRequest:
        yield call(handleFileRequestAction, json, action, address, ob_address)
        break
      case ActionCode.PrivateMessageSync:
        yield call(handlePrivateMessageSyncAction, json, action, address, ob_address)
        break
      case ActionCode.GroupSync:
        yield call(handleGroupSyncAction, json, action)
        break
      case ActionCode.GroupMessageSync:
        yield call(handleGroupMessageSyncAction, json, action, address, ob_address, seed)
        break
      default:
        if (json.Action === ActionCode.Declare) {
          // Server sends its own Declare to identify itself; validate before trusting SiteURL
          if (!checkDeclareSchema(json) || !VerifyJsonSignature(json)) {
            Logger.warn('[handleActionMessage] Declare validation failed, ignoring SiteURL')
          } else {
            Logger.info('[handleActionMessage] Declare received, SiteURL=' + (json.SiteURL || 'none'))
            if (json.SiteURL) {
              yield put(setSiteURL(json.SiteURL))
            }
          }
        } else {
          Logger.warn('[handleActionMessage] unknown ActionCode', json.Action)
        }
    }
  } catch (e) {
    Logger.error('[handleActionMessage] failed for Action', json.Action, getErrorMessage(e))
  }
}

// ---------- Object message handlers ----------

function* handleBulletinObject(json: BulletinItem): Generator<any, any, any> {
  try {
    if (!checkBulletinSchema(json) || !VerifyJsonSignature(json)) return
    const ob_address = rippleKeyPairs.deriveAddress(json.PublicKey)
    const autoDownload = getSettingBool('autoDownloadFollowFiles', true)
    const bulletin = yield call(CacheBulletin, json, autoDownload)
    const address = yield select((state: import('../rootState').RootState) => state.User.Address)
    const follow_list = yield select((state: import('../rootState').RootState) => state.User.FollowList)
    const view_address = yield select(
      (state: import('../rootState').RootState) => state.Messenger.BulletinAddress
    )
    if (follow_list.includes(ob_address) || ob_address === address || ob_address === view_address) {
      yield fork(RequestNextBulletin, { key: null, payload: { address: ob_address } })
    }
    // Real-time refresh: if the user is viewing this address's bulletin list page, reload the current page
    if (view_address === ob_address) {
      const view_page = yield select(
        (state: import('../rootState').RootState) => state.Messenger.AddressBulletinPage
      ) || 1
      yield call(LoadAddressBulletin, { payload: { address: ob_address, page: view_page } })
    }
    // If user is waiting for a bulletin (DisplayBulletin is null), update it
    const current_display = yield select(
      (state: import('../rootState').RootState) => state.Messenger.DisplayBulletin
    )
    if (current_display === null && bulletin) {
      yield put(setDisplayBulletin(bulletin))
    }
    return bulletin
  } catch (e) {
    Logger.error('[handleBulletinObject] failed for sequence', json.Sequence, getErrorMessage(e))
  }
}

function* handleServerAddressListObject(json: ServerAddressListMessage): Generator<any, any, any> {
  if (checkServerAddressListSchema(json)) {
    yield put(setServerAddressList(json))
  }
}

/**
 * Shared helper: process a list of bulletins from a WebSocket message.
 * Validates schema, verifies signatures, caches each bulletin, and dispatches results.
 */
function* processBulletinList(
  json: ReplyBulletinListMessage | TagBulletinListMessage | RandomBulletinListMessage,
  schemaCheck: (json: unknown) => boolean,
  dispatchAction: (bulletins: BulletinRow[], j: any) => Action
): Generator<any, any, any> {
  if (!schemaCheck(json)) return
  const bulletins: BulletinRow[] = []
  for (let i = 0; i < json.List.length; i++) {
    const bulletin = json.List[i]
    if (VerifyJsonSignature(bulletin)) {
      const b = yield call(CacheBulletin, bulletin, false)
      if (b) {
        bulletins.push(b)
      }
    }
  }
  yield put(dispatchAction(bulletins, json))
}

function* handleReplyBulletinListObject(json: ReplyBulletinListMessage): Generator<any, any, any> {
  try {
    yield call(
      processBulletinList,
      json,
      checkReplyBulletinListSchema,
      (list: BulletinRow[], j: any) =>
        setDisplayBulletinReplyList({ List: list, Page: j.Page, TotalPage: j.TotalPage })
    )
  } catch (e) {
    Logger.error('[handleReplyBulletinListObject] failed:', getErrorMessage(e))
  }
}

function* handleTagBulletinListObject(json: TagBulletinListMessage): Generator<any, any, any> {
  try {
    yield call(processBulletinList, json, checkTagBulletinListSchema, (list: BulletinRow[], j: any) =>
      setTagBulletinList({ List: list, Page: j.Page, TotalPage: j.TotalPage })
    )
  } catch (e) {
    Logger.error('[handleTagBulletinListObject] failed:', getErrorMessage(e))
  }
}

function* handleRandomBulletinListObject(json: RandomBulletinListMessage): Generator<any, any, any> {
  try {
    yield call(processBulletinList, json, checkRandomBulletinListSchema, (list: BulletinRow[]) =>
      appendRandomBulletins(list)
    )
    yield put(setRandomBulletinLoading(false))
  } catch (e) {
    Logger.error('[handleRandomBulletinListObject] failed:', getErrorMessage(e))
    yield put(setRandomBulletinLoading(false))
  }
}

function* handleAvatarListObject(json: AvatarListMessage): Generator<any, any, any> {
  try {
    if (!checkAvatarListSchema(json)) return
    for (let i = 0; i < json.List.length; i++) {
      const avatar = json.List[i]
      if (VerifyJsonSignature(avatar)) {
        const avatar_address = rippleKeyPairs.deriveAddress(avatar.PublicKey)
        const db_avatar = yield call(() => dbAPI.getAvatarByAddress(avatar_address))
        if (db_avatar !== null) {
          if (db_avatar.signed_at < avatar.Timestamp) {
            if (db_avatar.hash === avatar.Hash) {
              yield call(() =>
                dbAPI.updateAvatar(avatar_address, avatar.Hash, avatar.Size, avatar.Timestamp, Date.now(), avatar, true)
              )
            } else {
              yield call(() =>
                dbAPI.updateAvatar(
                  avatar_address,
                  avatar.Hash,
                  avatar.Size,
                  avatar.Timestamp,
                  Date.now(),
                  avatar,
                  false
                )
              )
              yield call(RequestAvatarFile, { key: null, address: avatar_address, hash: avatar.Hash })
            }
          } else if (db_avatar.signed_at === avatar.Timestamp && db_avatar.is_saved === false) {
            yield call(RequestAvatarFile, { key: null, address: avatar_address, hash: avatar.Hash })
          }
        }
      }
    }
  } catch (e) {
    Logger.error('[handleAvatarListObject] failed:', getErrorMessage(e))
  }
}

function* handleECDHHandshakeObject(json: ECDHHandshakeMessage, address: string, seed: string): Generator<any, any, any> {
  try {
    if (!checkECDHHandshakeSchema(json) || json.To !== address || !VerifyJsonSignature(json)) return
    const ob_address = rippleKeyPairs.deriveAddress(json.PublicKey)
    const friend = yield call(() => dbAPI.getFriend(address, ob_address))
    const total_member_list = yield select(
      (state: import('../rootState').RootState) => state.Messenger.TotalGroupMemberList
    )
    if (friend !== null || total_member_list.includes(ob_address)) {
      const ecdh = yield call(() => dbAPI.getHandshake(address, ob_address, DefaultPartition, json.Sequence))
      if (ecdh === null) {
        const ecdh_sk = HalfSHA512(GenesisHash + seed + address + json.Sequence)
        const self_key_pair = ec.keyFromPrivate(ecdh_sk, 'hex')
        const ecdh_pk = self_key_pair.getPublic('hex')
        const timestamp = Date.now()
        const self_json = yield call(() =>
          mgAPI.genECDHHandshake(seed, DefaultPartition, json.Sequence, ecdh_pk, json.Self, ob_address, timestamp)
        )
        const pair_key_pair = ec.keyFromPublic(json.Self, 'hex')
        if (!pair_key_pair.validate().result) {
          Logger.error('[handleECDHHandshakeObject] Remote ECDH public key not on secp256k1 curve')
          return
        }
        const shared_key = self_key_pair.derive(pair_key_pair.getPublic()).toString('hex')
        const aes_key = genAESKey(shared_key, address, ob_address, json.Sequence)
        yield call(() =>
          dbAPI.initHandshakeFromRemote(
            address,
            ob_address,
            DefaultPartition,
            json.Sequence,
            aes_key,
            ecdh_sk,
            ecdh_pk,
            self_json,
            json
          )
        )
        yield call(SendMessage, { msg: JSON.stringify(self_json) })
      } else {
        const self_key_pair = ec.keyFromPrivate(ecdh.private_key, 'hex')
        const timestamp = Date.now()
        const self_json = yield call(() =>
          mgAPI.genECDHHandshake(
            seed,
            DefaultPartition,
            json.Sequence,
            ecdh.public_key,
            json.Self,
            ob_address,
            timestamp
          )
        )
        const pair_key_pair = ec.keyFromPublic(json.Self, 'hex')
        if (!pair_key_pair.validate().result) {
          Logger.error('[handleECDHHandshakeObject] Remote ECDH public key not on secp256k1 curve (update)')
          return
        }
        const shared_key = self_key_pair.derive(pair_key_pair.getPublic()).toString('hex')
        const aes_key = genAESKey(shared_key, address, ob_address, json.Sequence)
        yield call(() =>
          dbAPI.updateHandshake(address, ob_address, DefaultPartition, json.Sequence, aes_key, self_json, json)
        )
        if (json.Pair === '') {
          yield call(SendMessage, { msg: JSON.stringify(self_json) })
        }
      }
    }
  } catch (e) {
    Logger.error('[handleECDHHandshakeObject] failed:', getErrorMessage(e))
  }
}

function* handlePrivateMessageObject(json: PrivateMessage, address: string): Generator<any, any, any> {
  try {
    if (!checkPrivateMessageSchema(json) || !VerifyJsonSignature(json)) return
    let ob_address = rippleKeyPairs.deriveAddress(json.PublicKey)
    if (json.To !== address && ob_address !== address) return

    yield call(processPrivateMessage, json, address, ob_address)
  } catch (e) {
    Logger.error('[handlePrivateMessageObject] failed:', getErrorMessage(e))
  }
}

function* processPrivateMessage(json: PrivateMessage, address: string, ob_address: string): Generator<any, any, any> {
  try {
    const is_self = ob_address === address
    const remote = is_self ? json.To : ob_address

    const friend = yield call(() => dbAPI.getFriend(address, remote))
    if (friend === null) return

    const ecdh_sequence = DHSequence(DefaultPartition, json.Timestamp, address, remote)
    const ecdh = yield call(() => dbAPI.getHandshake(address, remote, DefaultPartition, ecdh_sequence))
    if (ecdh === null || ecdh.aes_key === null) {
      yield call(InitHandshake, { ecdh_sequence: ecdh_sequence, pair_address: remote })
      return
    }

    const content = AesDecrypt(json.Content, ecdh.aes_key)
    if (content === null) {
      Logger.error('[PrivateMessage] Failed to decrypt message content')
      return
    }
    let finalContent: string | Record<string, unknown> = content
    const content_json = deriveJson(content)
    if (content_json && checkMessageObjectSchema(content_json)) {
      finalContent = content_json
    }

    // Parsed file payload, if the content decoded to one. Bound to a const so the
    // narrowing survives into the generator's callbacks below.
    const content_file =
      typeof finalContent === 'object'
        ? (finalContent as {ObjectType?: number, Hash?: string, Size?: number})
        : null

    if (content_file && content_file.ObjectType === MessageObjectType.PrivateChatFile) {
      const autoDownload = getSettingBool('autoDownloadPrivateFiles', true)
      if (autoDownload) {
        yield fork(safeFork, FetchPrivateChatFile, {
          payload: { remote: remote, hash: content_file.Hash, size: content_file.Size }
        })
      }
    }

    const CurrentSession = yield select(
      (state: import('../rootState').RootState) => state.Messenger.CurrentSession
    )
    const CurrentRoute = yield select(
      (state: import('../rootState').RootState) => state.Common.CurrentRoute
    )
    let is_read = false
    if (
      CurrentRoute === '/chat' &&
      CurrentSession &&
      CurrentSession.type === SessionType.Private &&
      CurrentSession.remote === remote
    ) {
      is_read = true
    }

    // Chain validation must compare against the LAST message in the SAME direction
    // as the incoming message (ob_address -> json.To). Private messages form TWO
    // independent hash-chains (A->B and B->A), each numbered from 1. Taking the max
    // sequence across BOTH directions (the old getPrivateSession + reduce) mixed the
    // two chains, so a message from one direction whose sequence exceeded the other
    // direction's max+1 was misread as a "gap" and re-triggered SyncPrivateMessage
    // in an infinite loop.
    let last_msg = yield call(() => dbAPI.getLastPrivateMessage(ob_address, json.To))
    let add_result = false
    if (last_msg === null || json.Sequence === 1) {
      if (json.Sequence === 1 && json.PreHash === GenesisHash) {
        add_result = yield call(() =>
          dbAPI.addPrivateMessage(
            QuarterSHA512Message(json),
            ob_address,
            json.To,
            json.Sequence,
            json.PreHash,
            finalContent,
            json,
            json.Timestamp,
            false,
            false,
            is_read,
            typeof finalContent === 'object'
          )
        )
      } else if (last_msg !== null) {
        yield call(SyncPrivateMessage, { payload: { key: null, local: address, remote: remote } })
      }
    } else {
      if (last_msg.sequence + 1 === json.Sequence && last_msg.hash === json.PreHash) {
        add_result = yield call(() =>
          dbAPI.addPrivateMessage(
            QuarterSHA512Message(json),
            ob_address,
            json.To,
            json.Sequence,
            json.PreHash,
            finalContent,
            json,
            json.Timestamp,
            false,
            false,
            is_read,
            typeof finalContent === 'object'
          )
        )
      } else if (last_msg.sequence + 1 < json.Sequence) {
        yield call(SyncPrivateMessage, { payload: { key: null, local: address, remote: remote } })
      }
    }

    if (add_result) {
      if (CurrentSession && CurrentSession.type === SessionType.Private && CurrentSession.remote === remote) {
        // Append just the message we stored instead of re-reading the whole
        // conversation (which made an open chat O(n) per incoming message).
        const inserted = yield call(() => dbAPI.getPrivateMessageByHash(QuarterSHA512Message(json)))
        if (inserted) {
          yield put(appendCurrentSessionMessage(inserted))
        }
      }
      yield call(BumpSession, {
        sessionType: SessionType.Private,
        key: remote,
        timestamp: json.Timestamp,
        unread: !is_read
      })
      // If the user is already viewing this chat, no attention-grab is needed.
      if (!is_read && getSettingBool('enableNotifications', true)) {
        const appBaseDir = yield select(
          (state: import('../rootState').RootState) => state.Common.AppBaseDir
        )
        const icon = yield call(() => getAvatarIconBytes(remote, appBaseDir))
        yield call(invoke, 'start_message_flash', {
          sender: remote,
          icon: icon ? Array.from(icon) : [],
          session_key: `private:${remote}`
        })
      }
      playNotificationSound(getSettingString('messageSound', 'none'))
    }
  } catch (e) {
    Logger.error('[processPrivateMessage] failed:', getErrorMessage(e))
  }
}

function* handleGroupListObject(json: GroupListMessage, address: string): Generator<any, any, any> {
  try {
    if (!checkGroupListSchema(json)) return
    for (let i = 0; i < json.List.length; i++) {
      const group_json = json.List[i]
      const db_g = yield call(() => dbAPI.getGroupByHash(group_json.Hash))
      if (group_json.ObjectType === ObjectType.GroupCreate && VerifyJsonSignature(group_json)) {
        if (db_g === null) {
          const created_by = rippleKeyPairs.deriveAddress(group_json.PublicKey)
          if (created_by === address) {
            yield call(() =>
              dbAPI.createGroup(
                group_json.Hash,
                group_json.Name,
                created_by,
                group_json.Member,
                group_json.Timestamp,
                group_json,
                true
              )
            )
            yield call(LoadSessionList)
            yield call(LoadGroupList)
          } else if (group_json.Member.includes(address)) {
            yield call(() =>
              dbAPI.createGroup(
                group_json.Hash,
                group_json.Name,
                created_by,
                group_json.Member,
                group_json.Timestamp,
                group_json,
                false
              )
            )
            yield call(LoadGroupRequestList)
          }
        }
      } else if (group_json.ObjectType === ObjectType.GroupDelete && VerifyJsonSignature(group_json)) {
        if (db_g !== null) {
          yield call(() => dbAPI.updateGroupDelete(group_json.Hash, group_json))
          yield call(LoadSessionList)
          yield call(LoadGroupList)
        }
      }
    }
  } catch (e) {
    Logger.error('[handleGroupListObject] failed:', getErrorMessage(e))
  }
}

function* handleGroupMessageListObject(json: GroupMessageListMessage, address: string, seed: string): Generator<any, any, any> {
  try {
    if (!checkGroupMessageListSchema(json)) return
    const ob_address = rippleKeyPairs.deriveAddress(json.PublicKey)
    const group = yield call(() => dbAPI.getGroupByHash(json.GroupHash))
    if (group === null) {
      yield call(GroupSync, { key: null })
      return
    }
    if (group.is_accepted !== true) return

    const ecdh_sequence = DHSequence(DefaultPartition, json.Timestamp, address, ob_address)
    let ecdh = yield call(() => dbAPI.getHandshake(address, ob_address, DefaultPartition, ecdh_sequence))
    if (ecdh === null) {
      yield call(InitHandshake, { ecdh_sequence: ecdh_sequence, pair_address: ob_address })
      ecdh = yield call(() => dbAPI.getHandshake(address, ob_address, DefaultPartition, ecdh_sequence))
      if (ecdh === null) return
    }
    if (ecdh.aes_key === null) {
      yield fork(safeFork, SendMessage, { msg: JSON.stringify(ecdh.self_json) })
      return
    }

    let unCachedMessageAddress: string[] = []
    for (let i = 0; i < json.List.length; i++) {
      const group_msg = json.List[i]
      const msg_address = rippleKeyPairs.deriveAddress(group_msg.PublicKey)
      const pre_message = yield call(() => dbAPI.getGroupMessageByHash(json.GroupHash, group_msg.PreHash))
      if (pre_message === null && !(group_msg.Sequence === 1 && group_msg.PreHash === GenesisHash)) {
        unCachedMessageAddress.push(msg_address)
        continue
      }

      const content = AesDecrypt(group_msg.Content, ecdh.aes_key)
      if (content === null) {
        Logger.error('[GroupMessage] Failed to decrypt message content')
        continue
      }
      let finalContent: string | Record<string, unknown> = content
      const content_json = deriveJson(content)
      if (content_json && checkMessageObjectSchema(content_json)) {
        finalContent = content_json
      }

      let verify_json = {
        ObjectType: ObjectType.GroupMessage,
        GroupHash: json.GroupHash,
        Sequence: group_msg.Sequence,
        PreHash: group_msg.PreHash,
        Confirm: group_msg.Confirm,
        Content: finalContent,
        Timestamp: group_msg.Timestamp,
        PublicKey: group_msg.PublicKey,
        Signature: group_msg.Signature
      }
      if (verify_json.Confirm === undefined) {
        delete verify_json['Confirm']
      }

      if (!VerifyJsonSignature(verify_json)) continue

      // Confirm 缺口检测：该消息见证发送方持有 Confirm.Address 的 seq N，
      // 若本地该成员的链比 N 短，说明我们缺消息 → 加入补拉名单
      if (verify_json.Confirm && verify_json.Confirm.Address !== address) {
        const confirm_addr = verify_json.Confirm.Address
        const last_local = yield call(() => dbAPI.getMemberLastGroupMessage(json.GroupHash, confirm_addr))
        if (last_local === null || last_local.sequence < verify_json.Confirm.Sequence) {
          unCachedMessageAddress.push(confirm_addr)
        }
      }

      const hash = QuarterSHA512Message(verify_json)
      const group_file =
        verify_json.Content !== null && typeof verify_json.Content === 'object'
          ? (verify_json.Content as {ObjectType?: number, Hash?: string, Size?: number})
          : null
      if (group_file && group_file.ObjectType === MessageObjectType.GroupChatFile) {
        const autoDownload = getSettingBool('autoDownloadGroupFiles', true)
        const file_hash = group_file.Hash
        const file_size = group_file.Size
        if (autoDownload && file_hash && file_size) {
          yield call(FetchGroupChatFile, {
            payload: {
              key: null,
              group_hash: json.GroupHash,
              hash: file_hash,
              size: file_size
            }
          })
        }
      }

      let is_read = false
      const CurrentSession = yield select(
        (state: import('../rootState').RootState) => state.Messenger.CurrentSession
      )
      const CurrentRoute = yield select(
        (state: import('../rootState').RootState) => state.Common.CurrentRoute
      )
      if (
        CurrentRoute === '/chat' &&
        CurrentSession &&
        CurrentSession.type === SessionType.Group &&
        CurrentSession.hash === json.GroupHash
      ) {
        is_read = true
      }

      const add_result = yield call(() =>
        dbAPI.addGroupMessage(
          hash,
          json.GroupHash,
          msg_address,
          verify_json.Sequence,
          verify_json.PreHash,
          verify_json.Content,
          verify_json,
          verify_json.Timestamp,
          false,
          false,
          is_read,
          typeof verify_json.Content === 'object'
        )
      )
      if (add_result) {
        if (CurrentSession && CurrentSession.type === SessionType.Group && CurrentSession.hash === json.GroupHash) {
          // Append just the message we stored instead of re-reading the whole
          // group history (which made an open chat O(n) per incoming message).
          const inserted = yield call(() => dbAPI.getGroupMessageByHash(json.GroupHash, hash))
          if (inserted) {
            yield put(appendCurrentSessionMessage(inserted))
          }
        }
        yield call(BumpSession, {
          sessionType: SessionType.Group,
          key: json.GroupHash,
          timestamp: verify_json.Timestamp,
          unread: !is_read
        })
        if (!is_read && getSettingBool('enableNotifications', true)) {
          const appBaseDir = yield select(
            (state: import('../rootState').RootState) => state.Common.AppBaseDir
          )
          const icon = yield call(() => getAvatarIconBytes(msg_address, appBaseDir))
          yield call(invoke, 'start_message_flash', {
            sender: msg_address,
            icon: icon ? Array.from(icon) : [],
            session_key: `group:${json.GroupHash}`
          })
        }
        playNotificationSound(getSettingString('messageSound', 'none'))
      }
    }

    unCachedMessageAddress = [...new Set(unCachedMessageAddress)]
    for (let i = 0; i < unCachedMessageAddress.length; i++) {
      const msg_address = unCachedMessageAddress[i]
      const last_msg = yield call(() => dbAPI.getMemberLastGroupMessage(json.GroupHash, msg_address))
      let sequence = 0
      if (last_msg !== null) {
        sequence = last_msg.sequence
      }
      const group_msg_sync_request = yield call(() =>
        mgAPI.genGroupMessageSync(seed, json.GroupHash, msg_address, sequence, ob_address)
      )
      yield call(SendMessage, { msg: JSON.stringify(group_msg_sync_request) })
    }
  } catch (e) {
    Logger.error('[handleGroupMessageListObject] failed for group', json.GroupHash, getErrorMessage(e))
  }
}

// ---------- Object message dispatcher ----------
function* handleObjectMessage(json: any, _action: WsMessageAction, address: string, seed: string): Generator<any, any, any> {
  try {
    if (json.ObjectType === ObjectType.Bulletin) {
      yield call(handleBulletinObject, json)
    } else if (json.ObjectType === ObjectType.ServerAddressList) {
      yield call(handleServerAddressListObject, json)
    } else if (json.ObjectType === ObjectType.ReplyBulletinList) {
      yield call(handleReplyBulletinListObject, json)
    } else if (json.ObjectType === ObjectType.TagBulletinList) {
      yield call(handleTagBulletinListObject, json)
    } else if (json.ObjectType === ObjectType.RandomBulletinList) {
      yield call(handleRandomBulletinListObject, json)
    } else if (json.ObjectType === ObjectType.AvatarList) {
      yield call(handleAvatarListObject, json)
    } else if (json.ObjectType === ObjectType.ECDH) {
      yield call(handleECDHHandshakeObject, json, address, seed)
    } else if (json.ObjectType === ObjectType.PrivateMessage) {
      yield call(handlePrivateMessageObject, json, address)
    } else if (json.ObjectType === ObjectType.GroupList) {
      yield call(handleGroupListObject, json, address)
    } else if (json.ObjectType === ObjectType.GroupMessageList) {
      yield call(handleGroupMessageListObject, json, address, seed)
    } else {
      Logger.warn('[handleObjectMessage] unknown ObjectType', json.ObjectType)
    }
  } catch (e) {
    Logger.error('[handleObjectMessage] failed for ObjectType', json.ObjectType, getErrorMessage(e))
  }
}

/**
 * Handle control-plane messages from server (ActionCode 800 ServerNotify).
 * Routes MessageCode 7xx to appropriate UI response:
 * - 701-704: Error → FlashNotice warning
 * - 710-712: Notification → FlashNotice info
 * - 720/721/723: Cache confirmation → silent (optional brief indicator)
 * - 730-732: File transfer progress → FlashNotice update
 */
function handleControlMessage(json: ServerNotifyMessage) {
  const msgCode = json.MessageCode
  const msgText = json.ErrorMessage || ErrorMessageMap[msgCode]

  // Error codes (701-704): Show FlashNotice warning
  if (msgCode >= 701 && msgCode <= 704) {
    Logger.warn(`[ServerNotify] Error ${msgCode}: ${msgText}`, json)
    return setFlashNoticeMessage({ message: msgText, duration: FLASH_DURATION_MS * 2 })
  }

  // Notification codes (710-712): Show FlashNotice info
  if (msgCode >= 710 && msgCode <= 712) {
    Logger.info(`[ServerNotify] Notification ${msgCode}: ${msgText}`, json)
    return setFlashNoticeMessage({ message: msgText, duration: FLASH_DURATION_MS })
  }

  // Not allowed (713): Show FlashNotice warning
  if (msgCode === MessageCode.NotAllowed) {
    Logger.warn(`[ServerNotify] Not allowed: ${msgText}`, json)
    return setFlashNoticeMessage({ message: msgText, duration: FLASH_DURATION_MS * 2 })
  }

  // Cache confirmation codes (720/721/723): Silent — server just confirming storage
  if (
    msgCode === MessageCode.BulletinCached ||
    msgCode === MessageCode.PrivateMsgCached ||
    msgCode === MessageCode.HandshakeCached
  ) {
    Logger.debug(`[ServerNotify] Cache confirmation ${msgCode}`)
    return null // No UI update needed
  }

  // File transfer progress codes (730-732)
  if (msgCode >= 730 && msgCode <= 732) {
    Logger.info(`[ServerNotify] File transfer ${msgCode}: ${json.Hash || 'unknown'}`, json)
    let progressText = ''
    if (msgCode === MessageCode.FileChunkReceived && json.ProgressInfo) {
      const { ReceivedBytes, TotalBytes } = json.ProgressInfo
      const pct = TotalBytes ? Math.round((ReceivedBytes / TotalBytes) * 100) : '?'
      progressText = `Upload chunk: ${pct}% (${ReceivedBytes}/${TotalBytes} bytes)`
    } else if (msgCode === MessageCode.FileTransferComplete) {
      progressText = 'File transfer complete'
    } else if (msgCode === MessageCode.FileTransferFailed) {
      progressText = 'File transfer failed'
    }
    if (progressText) {
      return setFlashNoticeMessage({ message: progressText, duration: FLASH_DURATION_MS })
    }
  }

  // Unknown MessageCode
  Logger.warn(`[ServerNotify] Unknown MessageCode: ${msgCode}`, json)
  return null
}

// ---------- WebSocket Listener ----------

export function* WebsocketListener(): Generator<any, any, any> {
  const channel = globalWsChannel
  let cachedSeed: string | null = null
  let cachedAddress: string | null = null

  try {
    while (true) {
      try {
        const action = yield take(channel)
        switch (action.type) {
          case 'status':
            Logger.info('!!!conn status change:', action)
            if (action.status === WebSocket.OPEN) {
              yield call(UpdateConnStatus, action)
              cachedSeed = yield select((state: import('../rootState').RootState) => state.User.Seed)
              cachedAddress = yield select(
                (state: import('../rootState').RootState) => state.User.Address
              )
              const seed = cachedSeed
              if (!seed) {
                continue
              }
              const msg = yield call(() => mgAPI.genDeclare(seed))
              yield call(SendMessage, { key: action.key, msg: msg })
              // Background-sync private messages with ALL friends after Declare
              yield fork(AutoSyncPrivateMessages)
              yield call(AvatarRequest, { payload: { flag: true } })
              yield call(SubscribeFollow)
              yield call(FetchFollowBulletin)
            } else if (action.status === WebSocket.CLOSED) {
              yield call(UpdateConnStatus, action)
              cachedSeed = null
              cachedAddress = null
            } else if (action.status === 'error') {
              yield call(UpdateConnStatus, action)
            } else if (action.status === 'retries_exhausted') {
              Logger.warn(`[WS] Retries exhausted for ${action.key}, cleared declared state`)
            }
            break
          case 'message':
            Logger.debug('!!!received message: ', action)
            const seed = cachedSeed
            const address = cachedAddress
            if (!seed || !address) {
              continue
            }
            if (action.isBinary) {
              yield call(handleBinaryMessage, action)
            } else {
              const json = action.data
              // Control-plane messages (ActionCode 8xx) — server notifications/errors
              if (
                json.ActionCode === ControlActionCode.ServerNotify ||
                json.ActionCode === ControlActionCode.ServerNotifyAckReq
              ) {
                const controlAction = handleControlMessage(json)
                if (controlAction) {
                  yield put(controlAction)
                }
                // If ServerNotifyAckReq, send ACK back
                if (json.ActionCode === ControlActionCode.ServerNotifyAckReq) {
                  yield call(SendMessage, {
                    key: action.key,
                    msg: JSON.stringify({ ActionCode: ControlActionCode.ClientAck, AckFor: json.MessageCode })
                  })
                }
              } else if (json.Action && (json.To === undefined || json.To === address)) {
                yield call(handleActionMessage, json, action, address, seed)
              } else if (json.ObjectType) {
                yield call(handleObjectMessage, json, action, address, seed)
              } else {
                Logger.warn(
                  '[WS] ❌ DROPPED text message — no Action/ObjectType/ActionCode',
                  typeof json,
                  'keys:',
                  Object.keys(json).slice(0, 8).join(','),
                  'Action:',
                  json.Action,
                  'To:',
                  json.To,
                  'cachedAddress:',
                  cachedAddress
                )
              }
            }
            break
        }
      } catch (e) {
        Logger.error('[WebsocketListener] unhandled error processing message:', getErrorMessage(e), getErrorStack(e))
      }
    }
  } finally {
    if (yield cancelled()) {
      Logger.info('[WebsocketListener] saga cancelled, terminating cleanly')
    }
  }
}
