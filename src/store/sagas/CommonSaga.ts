import * as path from '@tauri-apps/api/path'
import { invoke } from '@tauri-apps/api/core'
import { call, fork, put } from 'redux-saga/effects'

import { getDB } from '../../db'
import Logger from '../../lib/Logger'
import { setupSyncAuthListener, setupSyncDeviceListener } from '../../lib/syncAuth'
import { setupSyncVerifyListener } from '../../lib/syncVerify'
import { setAppBaseDir } from '../slices/CommonSlice'
import { getErrorMessage } from '../../lib/AppUtil'

function* GetDB(): Generator<any, any, any> {
  try {
    yield call(LoadAppBaseDir)
    yield call(getDB)
  } catch (e) {
    Logger.error('[GetDB] failed:', getErrorMessage(e))
  }
}

function* LoadAppBaseDir(): Generator<any, any, any> {
  const app_base_path = yield call(() => path.resourceDir())
  yield put(setAppBaseDir(app_base_path))
}

function* StartSyncServer(): Generator<any, any, any> {
  // Set up auth listener (non-fatal if it fails)
  try {
    yield call(setupSyncAuthListener)
  } catch (e) {
    console.warn('[SyncServer] setupSyncAuthListener failed:', getErrorMessage(e))
  }

  // Set up device listener (non-fatal if it fails)
  try {
    yield call(setupSyncDeviceListener)
  } catch (e) {
    console.warn('[SyncServer] setupSyncDeviceListener failed:', getErrorMessage(e))
  }

  // Set up import-verification listener (non-fatal if it fails)
  try {
    yield call(setupSyncVerifyListener)
  } catch (e) {
    console.warn('[SyncServer] setupSyncVerifyListener failed:', getErrorMessage(e))
  }

  // Start the sync server
  try {
    const result = yield call(() => invoke('start_sync_server', { address: 'client' }))
    Logger.info('[SyncServer] started:', result)
  } catch (e) {
    Logger.warn('[SyncServer] failed to start (may already be running):', getErrorMessage(e))
  }
}

export function* watchCommon(): Generator<any, any, any> {
  console.log('[SyncServer] watchCommon ENTER')
  yield fork(GetDB)
  yield fork(StartSyncServer)
}
