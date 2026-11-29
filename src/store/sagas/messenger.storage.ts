import * as path from '@tauri-apps/api/path'
import { remove, stat } from '@tauri-apps/plugin-fs'
import { all, call, put, select } from 'redux-saga/effects'

import i18n from '../../i18n'

import { dbAPI } from '../../db'
import { FileDir, FLASH_DURATION_MS } from '../../lib/AppConst'
import Logger from '../../lib/Logger'
import { buildFileFullPath, calcTotalPage } from '../../lib/MessengerUtil'
import {
  PayloadOf,
  LoadBulletinManagementList as LoadBulletinManagementListAction,
  DeleteBulletinItem as DeleteBulletinItemAction,
  BulkDeleteBulletins as BulkDeleteBulletinsAction,
  LoadFileManagementList as LoadFileManagementListAction,
  LoadBulletinFileList as LoadBulletinFileListAction,
  DeleteFileItem as DeleteFileItemAction,
  SearchBulletinManagementList as SearchBulletinManagementListAction,
  SearchMessages as SearchMessagesAction,
  LoadBulletinManagementByTag as LoadBulletinManagementByTagAction,
  FetchCooccurringTags as FetchCooccurringTagsAction,
  BulkDeleteFiles as BulkDeleteFilesAction,
  DeleteOthersFileReferences as DeleteOthersFileReferencesAction,
  BulkDeleteOthersFileReferences as BulkDeleteOthersFileReferencesAction
} from './messenger.actions'
import { setFlashNoticeMessage } from '../slices/CommonSlice'
import {
  setStorageSummary,
  setBulletinManagementList,
  setFileManagementList,
  setAllTagsList,
  setCooccurringTagsList,
  setAllBulletinAddressesList,
  setMessageSearchList
} from '../slices/MessengerSlice'
import { getErrorMessage } from '../../lib/AppUtil'

const StorageManagementPageSize = 20

// ==================== Storage Summary ====================

export function* LoadStorageSummary(): Generator<any, any, any> {
  try {
    const [bulletinCount, fileCount, privateMsgCount, groupMsgCount, avatarCount] = yield all([
      call(() => dbAPI.getBulletinCount()),
      call(() => dbAPI.getFileCount()),
      call(() => dbAPI.getPrivateMessageCount()),
      call(() => dbAPI.getGroupMessageCount()),
      call(() => dbAPI.getAvatarCount())
    ])

    const [fileSizeSum, avatarSizeSum] = yield all([
      call(() => dbAPI.getFileSizeSum()),
      call(() => dbAPI.getAvatarSizeSum())
    ])

    // Get DB file size on disk
    let dbFileSize = 0
    try {
      const exeDir = yield call(() => path.resourceDir())
      const dbPath = yield call(() => path.join(exeDir, 'app.db'))
      const dbStat = yield call(() => stat(dbPath))
      dbFileSize = dbStat.size || 0
    } catch (dbErr) {
      Logger.warn('[LoadStorageSummary] could not read DB file size:', getErrorMessage(dbErr))
    }

    yield put(
      setStorageSummary({
        bulletinCount,
        fileCount,
        privateMsgCount,
        groupMsgCount,
        avatarCount,
        fileSizeSum,
        avatarSizeSum,
        dbFileSize,
        totalDbRecords: bulletinCount + privateMsgCount + groupMsgCount + fileCount + avatarCount
      })
    )
  } catch (e) {
    Logger.error('[LoadStorageSummary] failed:', getErrorMessage(e))
  }
}

// ==================== Bulletin Management ====================

export function* LoadBulletinManagementList({ payload }: { payload: PayloadOf<typeof LoadBulletinManagementListAction> }): Generator<any, any, any> {
  try {
    const address = yield select((state: import('../rootState').RootState) => state.User.Address)
    const filter = payload.filter || 'all'
    const page = payload.page ?? 1
    const addressFilter = payload.addressFilter

    const bulletins = yield call(() =>
      dbAPI.getBulletinsForManagement({ filter, address, page, pageSize: StorageManagementPageSize, addressFilter })
    )
    const total = yield call(() => dbAPI.getBulletinCountForManagement({ filter, address, addressFilter }))
    const totalPage = calcTotalPage(total, StorageManagementPageSize)

    yield put(setBulletinManagementList({ List: bulletins, Page: page, TotalPage: totalPage }))
  } catch (e) {
    Logger.error('[LoadBulletinManagementList] failed:', getErrorMessage(e))
  }
}

export function* DeleteBulletinItem({ payload }: { payload: PayloadOf<typeof DeleteBulletinItemAction> }): Generator<any, any, any> {
  try {
    const hash = payload.hash
    if (!hash) return
    yield call(() => dbAPI.deleteBulletin(hash))

    // Refresh the current list page
    const currentPage = yield select((state: import('../rootState').RootState) => state.Messenger.BulletinManagementPage)
    const address = yield select((state: import('../rootState').RootState) => state.User.Address)
    const filter = payload.filter || 'all'
    const addressFilter = payload.addressFilter
    const totalAfter = yield call(() => dbAPI.getBulletinCountForManagement({ filter, address, addressFilter }))
    const totalPages = calcTotalPage(totalAfter, StorageManagementPageSize)

    // If current page exceeds total pages after deletion, go to last available page
    const refreshPage = currentPage > totalPages ? Math.max(1, totalPages) : currentPage
    yield call(LoadBulletinManagementList, { payload: { filter, page: refreshPage, addressFilter } })
    // Refresh the tag/address selectors — deleted bulletins may remove tags or whole addresses
    yield put(setAllTagsList(yield call(() => dbAPI.getAllTags())))
    yield put(setAllBulletinAddressesList(yield call(() => dbAPI.getAllBulletinAddresses())))
    yield put(setFlashNoticeMessage({ message: i18n.t('bulletin.deleted_single'), duration: FLASH_DURATION_MS }))
  } catch (e) {
    Logger.error('[DeleteBulletinItem] failed:', getErrorMessage(e))
    yield put(setFlashNoticeMessage({ message: i18n.t('bulletin.delete_failed'), duration: FLASH_DURATION_MS }))
  }
}

export function* BulkDeleteBulletins({ payload }: { payload: PayloadOf<typeof BulkDeleteBulletinsAction> }): Generator<any, any, any> {
  try {
    const { hashes, filter, addressFilter } = payload
    if (!Array.isArray(hashes) || hashes.length === 0) return

    yield call(() => dbAPI.deleteBulletinsByHashes(hashes))

    // Refresh the list from page 1
    const address = yield select((state: import('../rootState').RootState) => state.User.Address)
    const totalAfter = yield call(() =>
      dbAPI.getBulletinCountForManagement({ filter: filter || 'all', address, addressFilter })
    )
    const totalPages = calcTotalPage(totalAfter, StorageManagementPageSize)

    yield call(LoadBulletinManagementList, {
      payload: { filter: filter || 'all', page: Math.max(1, totalPages < 1 ? 1 : totalPages), addressFilter }
    })
    // Refresh the tag/address selectors — deleted bulletins may remove tags or whole addresses
    yield put(setAllTagsList(yield call(() => dbAPI.getAllTags())))
    yield put(setAllBulletinAddressesList(yield call(() => dbAPI.getAllBulletinAddresses())))
    yield put(
      setFlashNoticeMessage({
        message: i18n.t('bulletin.bulk_deleted', { count: hashes.length }),
        duration: FLASH_DURATION_MS
      })
    )
  } catch (e) {
    Logger.error('[BulkDeleteBulletins] failed:', getErrorMessage(e))
    yield put(setFlashNoticeMessage({ message: i18n.t('bulletin.delete_failed'), duration: FLASH_DURATION_MS }))
  }
}

// ==================== File Management ====================

export function* LoadFileManagementList({ payload }: { payload: PayloadOf<typeof LoadFileManagementListAction> }): Generator<any, any, any> {
  try {
    const { category, fileExt, page = 1 } = payload

    const files = yield call(() =>
      dbAPI.getFilesForManagement({ category, fileExt, page, pageSize: StorageManagementPageSize })
    )
    const total = yield call(() => dbAPI.getFileCountForManagement({ category, fileExt }))
    const totalPage = calcTotalPage(total, StorageManagementPageSize)

    yield put(setFileManagementList({ List: files, Page: page, TotalPage: totalPage, fileExt }))
  } catch (e) {
    Logger.error('[LoadFileManagementList] failed:', getErrorMessage(e))
  }
}

export function* LoadBulletinFileList({ payload }: { payload: PayloadOf<typeof LoadBulletinFileListAction> }): Generator<any, any, any> {
  try {
    const { ownership, fileExt, page = 1 } = payload

    const files = yield call(() =>
      dbAPI.getBulletinFilesWithOwnership({ ownership, fileExt, page, pageSize: StorageManagementPageSize })
    )
    const total = yield call(() => dbAPI.getBulletinFileCountWithOwnership({ ownership, fileExt }))
    const totalPage = calcTotalPage(total, StorageManagementPageSize)

    yield put(setFileManagementList({ List: files, Page: page, TotalPage: totalPage, fileExt, ownership }))
  } catch (e) {
    Logger.error('[LoadBulletinFileList] failed:', getErrorMessage(e))
  }
}

export function* DeleteFileItem({ payload }: { payload: PayloadOf<typeof DeleteFileItemAction> }): Generator<any, any, any> {
  try {
    const { hash } = payload

    const { hasChatRef } = yield call(() => dbAPI.deleteBulletinFileSafe(hash))

    if (!hasChatRef) {
      try {
        const base_dir = yield select((state: import('../rootState').RootState) => state.Common.AppBaseDir)
        const filePath = yield call(() => path.join(...buildFileFullPath(base_dir, FileDir, hash)))
        yield call(() => remove(filePath))
      } catch (diskErr) {
        Logger.warn('[DeleteFileItem] disk removal skipped for', hash, getErrorMessage(diskErr))
      }
    } else {
      Logger.warn('[DeleteFileItem] file still referenced by chat, skipping disk/files deletion for', hash)
    }

    const currentPage = yield select((state: import('../rootState').RootState) => state.Messenger.FileManagementPage)
    const currentFileExt = yield select((state: import('../rootState').RootState) => state.Messenger.FileManagementFileExt)
    const totalAfter = yield call(() =>
      dbAPI.getFileCountForManagement({ category: 'bulletin', fileExt: currentFileExt })
    )
    const totalPages = calcTotalPage(totalAfter, StorageManagementPageSize)
    const refreshPage = currentPage > totalPages ? Math.max(1, totalPages) : currentPage

    yield call(LoadFileManagementList, {
      payload: { category: 'bulletin', fileExt: currentFileExt, page: refreshPage }
    })
    yield put(setFlashNoticeMessage({ message: i18n.t('file.deleted_single'), duration: FLASH_DURATION_MS }))
  } catch (e) {
    Logger.error('[DeleteFileItem] failed:', getErrorMessage(e))
    yield put(setFlashNoticeMessage({ message: i18n.t('file.failed_to_delete'), duration: FLASH_DURATION_MS }))
  }
}

export function* ClearOrphanedFiles(): Generator<any, any, any> {
  try {
    // First, get all orphaned file hashes so we can also clean disk
    const orphanedFiles = yield call(() =>
      dbAPI.getFilesForManagement({ category: 'orphan', page: 1, pageSize: 10000 })
    )

    // Remove each orphan from disk
    const base_dir = yield select((state: import('../rootState').RootState) => state.Common.AppBaseDir)
    for (const file of orphanedFiles) {
      try {
        const filePath = yield call(() => path.join(...buildFileFullPath(base_dir, FileDir, file.hash)))
        yield call(() => remove(filePath))
      } catch (diskErr) {
        Logger.warn('[ClearOrphanedFiles] disk removal skipped for', file.hash, getErrorMessage(diskErr))
      }
    }

    // Clear orphaned records from DB
    yield call(() => dbAPI.clearOrphanedFileRecords())

    // Refresh the file list
    yield call(LoadFileManagementList, { payload: { category: 'all', page: 1 } })

    // Also refresh storage summary
    yield call(LoadStorageSummary)

    yield put(
      setFlashNoticeMessage({
        message: i18n.t('file.orphaned_cleared', { count: orphanedFiles.length }),
        duration: FLASH_DURATION_MS
      })
    )
  } catch (e) {
    Logger.error('[ClearOrphanedFiles] failed:', getErrorMessage(e))
    yield put(setFlashNoticeMessage({ message: i18n.t('file.failed_to_clear_orphaned'), duration: FLASH_DURATION_MS }))
  }
}

// ==================== Bulletin Search & Tag ====================

export function* SearchBulletinManagementList({ payload }: { payload: PayloadOf<typeof SearchBulletinManagementListAction> }): Generator<any, any, any> {
  try {
    const address = yield select((state: import('../rootState').RootState) => state.User.Address)
    const { query, addressFilter, tags, hasAttachment } = payload
    const filter = payload.filter || 'all'
    const page = payload.page ?? 1

    const searchParams = {
      query: query || '',
      filter,
      address,
      addressFilter,
      tags: Array.isArray(tags) ? tags : [],
      hasAttachment: hasAttachment || 'any'
    }

    const bulletins = yield call(() =>
      dbAPI.searchBulletinsForManagement({ ...searchParams, page, pageSize: StorageManagementPageSize })
    )
    const total = yield call(() => dbAPI.getBulletinSearchCountForManagement(searchParams))
    const totalPage = calcTotalPage(total, StorageManagementPageSize)

    yield put(setBulletinManagementList({ List: bulletins, Page: page, TotalPage: totalPage }))
  } catch (e) {
    Logger.error('[SearchBulletinManagementList] failed:', getErrorMessage(e))
  }
}

export function* SearchMessagesHandler({ payload }: { payload: PayloadOf<typeof SearchMessagesAction> }): Generator<any, any, any> {
  try {
    const address = yield select((state: import('../rootState').RootState) => state.User.Address)
    const { query, page = 1 } = payload

    const messages = yield call(() =>
      dbAPI.searchMessages({ query: query || '', address, page, pageSize: StorageManagementPageSize })
    )
    const total = yield call(() => dbAPI.getMessageSearchCount({ query: query || '', address }))
    const totalPage = calcTotalPage(total, StorageManagementPageSize)

    yield put(setMessageSearchList({ List: messages, Page: page, TotalPage: totalPage }))
  } catch (e) {
    Logger.error('[SearchMessages] failed:', getErrorMessage(e))
  }
}

export function* LoadBulletinManagementByTag({ payload }: { payload: PayloadOf<typeof LoadBulletinManagementByTagAction> }): Generator<any, any, any> {
  try {
    const tagName = payload.tagName
    const page = payload.page ?? 1
    if (!tagName) return

    const bulletins = yield call(() => dbAPI.getBulletinsByTag({ tagName, page, pageSize: StorageManagementPageSize }))
    const total = bulletins.length // DB API doesn't have a count-by-tag yet; use fetched count for single-page load
    const totalPage = calcTotalPage(total, StorageManagementPageSize)

    yield put(setBulletinManagementList({ List: bulletins, Page: page, TotalPage: Math.max(1, totalPage) }))
  } catch (e) {
    Logger.error('[LoadBulletinManagementByTag] failed:', getErrorMessage(e))
  }
}

export function* LoadAllTags(): Generator<any, any, any> {
  try {
    const tags = yield call(() => dbAPI.getAllTags())
    yield put(setAllTagsList(tags))
  } catch (e) {
    Logger.error('[LoadAllTags] failed:', getErrorMessage(e))
  }
}

export function* FetchCooccurringTagsHandler(action: { payload: PayloadOf<typeof FetchCooccurringTagsAction> }): Generator<any, any, any> {
  try {
    const selectedTags = action.payload.selectedTags ?? []
    const tags = yield call(() => dbAPI.getCooccurringTags(selectedTags))
    yield put(setCooccurringTagsList(tags))
  } catch (e) {
    Logger.error('[FetchCooccurringTags] failed:', getErrorMessage(e))
  }
}

export function* LoadAllBulletinAddresses(): Generator<any, any, any> {
  try {
    const addresses = yield call(() => dbAPI.getAllBulletinAddresses())
    yield put(setAllBulletinAddressesList(addresses))
  } catch (e) {
    Logger.error('[LoadAllBulletinAddresses] failed:', getErrorMessage(e))
  }
}

// ==================== File Bulk Delete & Avatar Clear ====================

export function* BulkDeleteFiles({ payload }: { payload: PayloadOf<typeof BulkDeleteFilesAction> }): Generator<any, any, any> {
  try {
    const { hashes } = payload
    if (!Array.isArray(hashes) || hashes.length === 0) return

    const results = yield call(() => dbAPI.deleteBulletinFilesSafe(hashes))
    const base_dir = yield select((state: import('../rootState').RootState) => state.Common.AppBaseDir)

    for (let i = 0; i < hashes.length; i++) {
      if (!results[i]?.hasChatRef) {
        try {
          const filePath = yield call(() => path.join(...buildFileFullPath(base_dir, FileDir, hashes[i])))
          yield call(() => remove(filePath))
        } catch (diskErr) {
          Logger.warn('[BulkDeleteFiles] disk removal skipped for', hashes[i], getErrorMessage(diskErr))
        }
      }
    }

    const currentFileExt = yield select((state: import('../rootState').RootState) => state.Messenger.FileManagementFileExt)
    yield call(LoadFileManagementList, { payload: { category: 'bulletin', fileExt: currentFileExt, page: 1 } })
    yield call(LoadStorageSummary)
    yield put(
      setFlashNoticeMessage({
        message: i18n.t('file.bulk_deleted', { count: hashes.length }),
        duration: FLASH_DURATION_MS
      })
    )
  } catch (e) {
    Logger.error('[BulkDeleteFiles] failed:', getErrorMessage(e))
    yield put(setFlashNoticeMessage({ message: i18n.t('file.failed_to_delete'), duration: FLASH_DURATION_MS }))
  }
}

// ==================== Bulletin File Ownership Delete ====================

export function* DeleteOthersFileReferences({ payload }: { payload: PayloadOf<typeof DeleteOthersFileReferencesAction> }): Generator<any, any, any> {
  try {
    const { hash } = payload

    // Step 1: Delete only the "others" bulletin_files references
    const { deletedRefs: _deletedRefs, remainingRefs } = yield call(() => dbAPI.deleteOthersReferences(hash))

    if (remainingRefs === 0) {
      // No more references — clean up files record and disk file
      yield call(() => dbAPI.deleteFileRecord(hash))
      try {
        const base_dir = yield select((state: import('../rootState').RootState) => state.Common.AppBaseDir)
        const filePath = yield call(() => path.join(...buildFileFullPath(base_dir, FileDir, hash)))
        yield call(() => remove(filePath))
      } catch (diskErr) {
        Logger.warn('[DeleteOthersFileReferences] disk removal skipped for', hash, getErrorMessage(diskErr))
      }
    }

    // Refresh the current list
    const currentPage = yield select((state: import('../rootState').RootState) => state.Messenger.FileManagementPage)
    const currentFileExt = yield select((state: import('../rootState').RootState) => state.Messenger.FileManagementFileExt)
    const currentOwnership = yield select((state: import('../rootState').RootState) => state.Messenger.FileManagementOwnership)
    const totalAfter = yield call(() =>
      dbAPI.getBulletinFileCountWithOwnership({ ownership: currentOwnership, fileExt: currentFileExt })
    )
    const totalPages = calcTotalPage(totalAfter, StorageManagementPageSize)
    const refreshPage = currentPage > totalPages ? Math.max(1, totalPages) : currentPage

    yield call(LoadBulletinFileList, {
      payload: { ownership: currentOwnership, fileExt: currentFileExt, page: refreshPage }
    })
    yield put(setFlashNoticeMessage({ message: i18n.t('file.others_refs_deleted'), duration: FLASH_DURATION_MS }))
  } catch (e) {
    Logger.error('[DeleteOthersFileReferences] failed:', getErrorMessage(e))
    yield put(
      setFlashNoticeMessage({ message: i18n.t('file.failed_to_delete_others_refs'), duration: FLASH_DURATION_MS })
    )
  }
}

export function* BulkDeleteOthersFileReferences({ payload }: { payload: PayloadOf<typeof BulkDeleteOthersFileReferencesAction> }): Generator<any, any, any> {
  try {
    const { hashes } = payload
    if (!Array.isArray(hashes) || hashes.length === 0) return

    let cleanedCount = 0
    const base_dir = yield select((state: import('../rootState').RootState) => state.Common.AppBaseDir)

    for (const hash of hashes) {
      try {
        const { remainingRefs } = yield call(() => dbAPI.deleteOthersReferences(hash))
        if (remainingRefs === 0) {
          yield call(() => dbAPI.deleteFileRecord(hash))
          try {
            const filePath = yield call(() => path.join(...buildFileFullPath(base_dir, FileDir, hash)))
            yield call(() => remove(filePath))
          } catch (diskErr) {
            Logger.warn('[BulkDeleteOthersFileReferences] disk removal skipped for', hash, getErrorMessage(diskErr))
          }
          cleanedCount++
        }
      } catch (e) {
        Logger.error('[BulkDeleteOthersFileReferences] error for', hash, getErrorMessage(e))
      }
    }

    // Refresh the list from page 1
    const currentFileExt = yield select((state: import('../rootState').RootState) => state.Messenger.FileManagementFileExt)
    const currentOwnership = yield select((state: import('../rootState').RootState) => state.Messenger.FileManagementOwnership)
    yield call(LoadBulletinFileList, { payload: { ownership: currentOwnership, fileExt: currentFileExt, page: 1 } })
    yield call(LoadStorageSummary)
    yield put(
      setFlashNoticeMessage({
        message: `${hashes.length} others' references deleted, ${cleanedCount} files fully removed`,
        duration: FLASH_DURATION_MS
      })
    )
  } catch (e) {
    Logger.error('[BulkDeleteOthersFileReferences] failed:', getErrorMessage(e))
    yield put(
      setFlashNoticeMessage({ message: i18n.t('file.failed_to_delete_others_refs'), duration: FLASH_DURATION_MS })
    )
  }
}

export function* ClearAvatarCache(): Generator<any, any, any> {
  try {
    const count = yield call(() => dbAPI.clearAllAvatarRecords())

    // Refresh storage summary
    yield call(LoadStorageSummary)

    yield put(
      setFlashNoticeMessage({ message: i18n.t('file.avatars_cleared', { count }), duration: FLASH_DURATION_MS })
    )
  } catch (e) {
    Logger.error('[ClearAvatarCache] failed:', getErrorMessage(e))
    yield put(setFlashNoticeMessage({ message: i18n.t('file.failed_to_clear_avatars'), duration: FLASH_DURATION_MS }))
  }
}
