/**
 * LAN Sync Import Verification bridge (Client side).
 * The Rust HTTP server (sync_server.rs) receives pushed messages (private/group)
 * and emits a `sync-verify-request` event. This module listens for that event,
 * runs schema + signature verification on each message (same code paths as
 * normal message handling), and answers via the `sync_verify_response` Tauri
 * command with the list of message hashes that passed.
 * Design: article-22-app-backup.md step 6 —
 * "messages: VerifyJsonSignature(json) + schema check"
 */

import { listen } from '@tauri-apps/api/event'
import type { UnlistenFn } from '@tauri-apps/api/event'
import { invoke } from '@tauri-apps/api/core'

import { checkPrivateMessageSchema, checkGroupMessageSchema } from './MessageSchemaVerifier'
import { VerifyJsonSignature } from './MessengerUtil'
import Logger from './Logger'
import { getErrorMessage } from './AppUtil'

let unlistenFn: UnlistenFn | null = null

/**
 * Verify one message JSON string.
 */
function verifyOne(jsonStr: string, kind: string) {
  let parsed: unknown
  try {
    parsed = JSON.parse(jsonStr)
    // Handle double-serialized JSON (string containing a JSON object)
    if (typeof parsed === 'string') {
      parsed = JSON.parse(parsed)
    }
  } catch (e) {
    return false
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return false
  }
  const obj = parsed as Record<string, unknown>

  try {
    const schemaOk = kind === 'group' ? checkGroupMessageSchema(obj) : checkPrivateMessageSchema(obj)
    if (!schemaOk) {
      Logger.warn(
        `[SyncVerify] ${kind} schema FAIL, keys=${Object.keys(obj).join(',')}, json=${jsonStr.substring(0, 200)}`
      )
      return false
    }
    const sigOk = VerifyJsonSignature(obj)
    if (!sigOk) {
      Logger.warn(`[SyncVerify] ${kind} signature FAIL`)
    }
    return sigOk
  } catch (e) {
    Logger.warn(`[SyncVerify] ${kind} verify error:`, getErrorMessage(e))
    return false
  }
}

/**
 * Register the sync-verify listener (idempotent).
 */
export async function setupSyncVerifyListener() {
  if (unlistenFn) {
    return unlistenFn
  }

  unlistenFn = await listen<{ id: string; kind: string; items: { json: string; hash: string }[] }>(
    'sync-verify-request',
    async (event) => {
      const { id, kind, items } = event.payload || {}
      const valid: string[] = []
      try {
        for (const item of items || []) {
          if (verifyOne(item.json || '', kind)) {
            valid.push(item.hash)
          }
        }
        await invoke('sync_verify_response', { id, ok: true, valid })
      } catch (e) {
        Logger.error('[SyncVerify] error:', getErrorMessage(e))
        try {
          await invoke('sync_verify_response', { id, ok: false, valid: [] })
        } catch (_) {
          /* ignore */
        }
      }
    }
  )

  return unlistenFn
}
