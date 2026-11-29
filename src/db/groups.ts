import { Bool2Int, Int2Bool } from '../lib/AppUtil'
import { MessagePageSize } from '../lib/AppConst'
import { Epoch, MessageObjectType } from '../lib/MessengerConst'
import { groupMessage2Display, type RawMessageRow } from '../lib/MessengerUtil'
import type { GroupRow } from '../store/rootState'
import { getDB } from './core'

/**
 * Raw group row as returned by SQLite. Embedded payloads are stored as JSON
 * strings; they are parsed in place by `parseGroupRow` before the row is
 * returned to callers.
 */
interface RawGroupRow {
  hash: string
  name: string
  created_by: string
  member: string
  created_at: number
  create_json: string
  deleted_at?: number | null
  delete_json?: string | null
  is_accepted: number
}

/**
 * Parse a raw groups row into the display-ready shape (member array, parsed
 * create_json/delete_json, boolean is_accepted).
 */
function parseGroupRow(group: RawGroupRow): GroupRow {
  let member: string[] = []
  try {
    member = JSON.parse(group.member)
  } catch {
    member = []
  }
  let create_json: unknown
  try {
    create_json = JSON.parse(group.create_json)
  } catch {
    create_json = {}
  }
  let delete_json: unknown = null
  if (group.delete_json) {
    try {
      delete_json = JSON.parse(group.delete_json)
    } catch {
      delete_json = null
    }
  }
  return {
    hash: group.hash,
    name: group.name,
    created_by: group.created_by,
    member,
    create_json,
    delete_json,
    created_at: group.created_at,
    is_accepted: Int2Bool(group.is_accepted)
  }
}

export const api = {
  async getGroups(): Promise<GroupRow[]> {
    const dbInstance = await getDB()
    const rows = await dbInstance.select<RawGroupRow[]>('SELECT * FROM groups ORDER BY created_at DESC')
    return rows.map(parseGroupRow)
  },

  async getGroupByHash(hash: string): Promise<GroupRow | null> {
    const dbInstance = await getDB()
    const groups = await dbInstance.select<RawGroupRow[]>('SELECT * FROM groups WHERE hash = $1 LIMIT 1', [hash])
    return groups.length > 0 ? parseGroupRow(groups[0]) : null
  },

  async createGroup(
    hash: string,
    name: string,
    created_by: string,
    member: string[],
    created_at: number,
    create_json: unknown,
    is_accepted: boolean
  ) {
    const db = await getDB()
    await db.execute(
      'INSERT INTO groups (hash, name, created_by, member, created_at, create_json, is_accepted) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [hash, name, created_by, JSON.stringify(member), created_at, JSON.stringify(create_json), Bool2Int(is_accepted)]
    )
    return true
  },

  async updateGroupDelete(hash: string,   delete_json: { Timestamp: number }) {
    const db = await getDB()
    const result = await db.execute('UPDATE groups SET delete_json = $1, deleted_at = $2 WHERE hash = $3', [
      JSON.stringify(delete_json),
      delete_json.Timestamp,
      hash
    ])
    return result ? result.rowsAffected : 1
  },

  async acceptGroupRequest(hash: string) {
    const db = await getDB()
    await db.execute('UPDATE groups SET is_accepted = $1 WHERE hash = $2', [1, hash])
  },

  // group message
  async getGroupSession(group_hash: string) {
    const dbInstance = await getDB()
    const msgs = await dbInstance.select<RawMessageRow[]>('SELECT * FROM group_messages WHERE group_hash = $1 ORDER BY signed_at ASC', [
      group_hash
    ])
    return msgs.map((m) => groupMessage2Display(m))
  },

  /**
 * Paged variant of getGroupSession: returns at most `limit` messages, the
 * NEWEST ones, re-sorted ascending for display. Page backwards by passing the
 * `signed_at` of the oldest message currently on screen as `beforeSignedAt`.
 */
  async getGroupSessionPage(
    group_hash: string,
    { limit = MessagePageSize, beforeSignedAt = null, beforeHash = null }: { limit?: number; beforeSignedAt?: number | null; beforeHash?: string | null } = {}
  ) {
    const dbInstance = await getDB()
    const params: (string | number)[] = [group_hash]
    let inner = 'SELECT * FROM group_messages WHERE group_hash = $1'
    if (beforeSignedAt !== null && beforeSignedAt !== undefined) {
      if (beforeHash) {
        // Compound cursor — see getPrivateSessionPage for why signed_at alone is unsafe.
        params.push(beforeSignedAt, beforeHash)
        const tsIdx = params.length - 1
        const hashIdx = params.length
        inner += ` AND (signed_at < $${tsIdx} OR (signed_at = $${tsIdx} AND hash < $${hashIdx}))`
      } else {
        params.push(beforeSignedAt)
        inner += ` AND signed_at < $${params.length}`
      }
    }
    params.push(limit)
    const sql = `SELECT * FROM (${inner} ORDER BY signed_at DESC, hash DESC LIMIT $${params.length}) ORDER BY signed_at ASC, hash ASC`
    const msgs = await dbInstance.select<RawMessageRow[]>(sql, params)
    return msgs.map((m) => groupMessage2Display(m))
  },

  /**
 * Per-group summaries in ONE query: unread count + last activity.
 * Replaces the previous 2×N per-group queries in LoadSessionList.
 */
  async getGroupSessionSummaries(groupHashes: string[]): Promise<Record<string, { unread: number; last_signed_at: number }>> {
    if (!Array.isArray(groupHashes) || groupHashes.length === 0) return {}
    const dbInstance = await getDB()
    const placeholders = groupHashes.map((_, i) => `$${i + 1}`).join(', ')
    const rows = await dbInstance.select<{ group_hash: string; unread: number; last_signed_at: number }[]>(
      `SELECT group_hash,
              SUM(CASE WHEN is_readed = 0 THEN 1 ELSE 0 END) AS unread,
              MAX(signed_at) AS last_signed_at
       FROM group_messages
       WHERE group_hash IN (${placeholders})
       GROUP BY group_hash`,
      groupHashes
    )
    const summaries: Record<string, { unread: number; last_signed_at: number }> = {}
    for (const row of rows) {
      summaries[row.group_hash] = { unread: row.unread, last_signed_at: row.last_signed_at }
    }
    return summaries
  },

  async getGroupNewMessageCount(group_hash: string): Promise<number> {
    const dbInstance = await getDB()
    const [result] = await dbInstance.select<{ count: number }[]>(
      'SELECT COUNT(DISTINCT hash) as count FROM group_messages WHERE group_hash = $1 AND is_readed = $2',
      [group_hash, Bool2Int(false)]
    )
    return result ? result.count : 0
  },

  async readGroupSession(group_hash: string) {
    const db = await getDB()
    await db.execute('UPDATE group_messages SET is_readed = $2 WHERE group_hash = $1', [group_hash, Bool2Int(true)])
  },

  async getUnsyncGroupSession(group_hash: string,   signed_at: number): Promise<{ json: string }[]> {
    const dbInstance = await getDB()
    return await dbInstance.select<{ json: string }[]>(
      'SELECT json FROM group_messages WHERE group_hash = $1 AND signed_at > $2 ORDER BY signed_at ASC LIMIT 64',
      [group_hash, signed_at]
    )
  },

  async getMemberLastGroupMessage(group_hash: string,   address: string) {
    const dbInstance = await getDB()
    const msgs = await dbInstance.select<RawMessageRow[]>(
      'SELECT * FROM group_messages WHERE group_hash = $1 AND address = $2 ORDER BY sequence DESC LIMIT 1',
      [group_hash, address]
    )
    return msgs.length > 0 ? groupMessage2Display(msgs[0]) : null
  },

  async getLastConfirmGroupMessage(group_hash: string,   address: string) {
    const dbInstance = await getDB()
    const msgs = await dbInstance.select<RawMessageRow[]>(
      'SELECT * FROM group_messages WHERE group_hash = $1 AND address != $2 AND is_confirmed = $3 ORDER BY signed_at DESC LIMIT 1',
      [group_hash, address, Bool2Int(true)]
    )
    return msgs.length > 0 ? groupMessage2Display(msgs[0]) : null
  },

  async getLastUnconfirmGroupMessage(group_hash: string,   address: string) {
    const dbInstance = await getDB()
    const msgs = await dbInstance.select<RawMessageRow[]>(
      'SELECT * FROM group_messages WHERE group_hash = $1 AND address != $2 AND is_confirmed = $3 ORDER BY signed_at DESC LIMIT 1',
      [group_hash, address, Bool2Int(false)]
    )
    return msgs.length > 0 ? groupMessage2Display(msgs[0]) : null
  },

  async getLastGroupMessage(group_hash: string) {
    const dbInstance = await getDB()
    const msgs = await dbInstance.select<RawMessageRow[]>(
      'SELECT * FROM group_messages WHERE group_hash = $1 ORDER BY signed_at DESC LIMIT 1',
      [group_hash]
    )
    return msgs.length > 0 ? groupMessage2Display(msgs[0]) : null
  },

  async getLastGroupMessageSignedAt(group_hash: string): Promise<number> {
    const dbInstance = await getDB()
    const msgs = await dbInstance.select<RawMessageRow[]>(
      'SELECT * FROM group_messages WHERE group_hash = $1 ORDER BY signed_at DESC LIMIT 1',
      [group_hash]
    )
    return msgs.length > 0 ? groupMessage2Display(msgs[0]).signed_at : Epoch
  },

  async getLastGroupMemberMessage(group_hash: string,   address: string) {
    const dbInstance = await getDB()
    const msgs = await dbInstance.select<RawMessageRow[]>(
      'SELECT * FROM group_messages WHERE group_hash = $1 AND address = $2 ORDER BY sequence DESC LIMIT 1',
      [group_hash, address]
    )
    return msgs.length > 0 ? groupMessage2Display(msgs[0]) : null
  },

  async addGroupMessage(
    hash: string,
    group_hash: string,
    address: string,
    sequence: number,
    pre_hash: string,
    content: any,
    json: object,
    signed_at: number,
    is_confirmed: boolean,
    is_marked: boolean,
    is_readed: boolean,
    is_object: boolean
  ) {
    const db = await getDB()
    await db.execute(
      'INSERT INTO group_messages (hash, group_hash, address, sequence, pre_hash, content, json, signed_at, is_confirmed, is_marked, is_readed, is_object, object_type) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)',
      [
        hash,
        group_hash,
        address,
        sequence,
        pre_hash,
        is_object ? JSON.stringify(content) : content,
        JSON.stringify(json),
        signed_at,
        Bool2Int(is_confirmed),
        Bool2Int(is_marked),
        Bool2Int(is_readed),
        Bool2Int(is_object),
        is_object ? content.ObjectType : MessageObjectType.NotObject
      ]
    )
    return true
  },

  async confirmGroupMessage(group_hash: string,   address: string,   sequence: number) {
    const db = await getDB()
    await db.execute('UPDATE group_messages SET is_confirmed = $1 WHERE group_hash = $2 AND address = $3 AND sequence <= $4', [Bool2Int(true), group_hash, address, sequence])
  },

  async getGroupMessageBySequence(group_hash: string,   address: string,   sequence: number) {
    const dbInstance = await getDB()
    const msgs = await dbInstance.select<RawMessageRow[]>(
      'SELECT * FROM group_messages WHERE group_hash = $1 AND address = $2 AND sequence = $3 LIMIT 1',
      [group_hash, address, sequence]
    )
    return msgs.length > 0 ? groupMessage2Display(msgs[0]) : null
  },

  async getGroupMessageByHash(group_hash: string,   hash: string) {
    const dbInstance = await getDB()
    const msgs = await dbInstance.select<RawMessageRow[]>('SELECT * FROM group_messages WHERE group_hash = $1 AND hash = $2 LIMIT 1', [
      group_hash,
      hash
    ])
    return msgs.length > 0 ? groupMessage2Display(msgs[0]) : null
  }
}
