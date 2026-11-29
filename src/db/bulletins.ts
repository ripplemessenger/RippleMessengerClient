import { Bool2Int, Int2Bool } from '../lib/AppUtil'
import { BulletinPageSize } from '../lib/AppConst'
import type { BulletinRow, BulletinManagementRow, FileRefRow, BulletinVideoRow } from '../store/rootState'
import { bulletin2Display, type BulletinRawRow } from '../lib/MessengerUtil'
import type { BulletinFileRef, BulletinQuote } from '@ripplemessenger/protocol'

interface ManagementQueryOpts {
  filter: string
  address?: string
  page?: number
  pageSize?: number
  sortOrder?: string
  addressFilter?: string
}

interface SearchQueryOpts extends ManagementQueryOpts {
  query?: string
  tags?: string[]
  hasAttachment?: string
}

interface TagQueryOpts {
  tagName: string
  page?: number
  pageSize?: number
}

interface BulletinManagementRawRow extends BulletinRawRow {
  estimated_size?: number
  nickname?: string | null
  content_preview?: string
  is_followed?: number | boolean
}
import { getDB, chunkByVars, valueGroups, pageOffset } from './core'

export const api = {
  async getPortalBulletins(page: number) {
    const dbInstance = await getDB()
    let bulletins = await dbInstance.select<BulletinRawRow[]>(
      `SELECT * FROM bulletins ORDER BY signed_at DESC LIMIT ${BulletinPageSize} OFFSET ${pageOffset(page, BulletinPageSize)}`
    )
    for (let i = 0; i < bulletins.length; i++) {
      bulletins[i] = bulletin2Display(bulletins[i])
    }
    return bulletins
  },

  async getPortalBulletinCount() {
    const dbInstance = await getDB()
    const [result] = await dbInstance.select<{ count: number }[]>(`SELECT COUNT(hash) as count FROM bulletins`)
    return result ? result.count : 0
  },

  async getAddressBulletins(address: string,  page: number) {
    const dbInstance = await getDB()
    let bulletins = await dbInstance.select<BulletinRawRow[]>(
      `SELECT * FROM bulletins WHERE address = $1 ORDER BY sequence DESC LIMIT ${BulletinPageSize} OFFSET ${pageOffset(page, BulletinPageSize)}`,
      [address]
    )
    for (let i = 0; i < bulletins.length; i++) {
      bulletins[i] = bulletin2Display(bulletins[i])
    }
    return bulletins
  },

  async getAddressBulletinCount(address: string) {
    const dbInstance = await getDB()
    const [result] = await dbInstance.select<{ count: number }[]>(`SELECT COUNT(hash) as count FROM bulletins WHERE address = $1`, [address])
    return result ? result.count : 0
  },

  async getBulletinListByAddresses(addresses: string[],  page: number,  order: string) {
    if (!Array.isArray(addresses) || addresses.length === 0) return []
    const sortDirection = order && order.toUpperCase() === 'ASC' ? 'ASC' : 'DESC'
    const dbInstance = await getDB()
    const placeholders = addresses.map((_, i) => `$${i + 1}`).join(', ')
    const query = `SELECT * FROM bulletins WHERE address IN (${placeholders}) ORDER BY signed_at ${sortDirection} LIMIT ${BulletinPageSize} OFFSET ${pageOffset(page, BulletinPageSize)}`
    let bulletins = await dbInstance.select<BulletinRawRow[]>(query, addresses)
    for (let i = 0; i < bulletins.length; i++) {
      bulletins[i] = bulletin2Display(bulletins[i])
    }
    return bulletins
  },

  async getBulletinCountByAddresses(addresses: string[]) {
    if (!Array.isArray(addresses) || addresses.length === 0) return 0
    const dbInstance = await getDB()
    const placeholders = addresses.map((_, i) => `$${i + 1}`).join(', ')
    const query = `SELECT COUNT(hash) as count FROM bulletins WHERE address IN (${placeholders})`
    let [result] = await dbInstance.select<{ count: number }[]>(query, addresses)
    return result ? result.count : 0
  },

  /**
 * Per-address bulletin counts in a single query.
 * Replaces the previous "one COUNT query per followed address" loop.
 */
  async getBulletinCountsByAddresses(addresses: string[]) {
    if (!Array.isArray(addresses) || addresses.length === 0) return {}
    const dbInstance = await getDB()
    const placeholders = addresses.map((_, i) => `$${i + 1}`).join(', ')
    const query = `SELECT address, COUNT(hash) AS count FROM bulletins WHERE address IN (${placeholders}) GROUP BY address`
    const rows = await dbInstance.select<{ address: string; count: number }[]>(query, addresses)
    const counts: Record<string, number> = {}
    for (const row of rows) {
      counts[row.address] = row.count
    }
    return counts
  },

  async getBulletinListByIsmark(page: number) {
    const dbInstance = await getDB()
    let bulletins = await dbInstance.select<BulletinRawRow[]>(
      `SELECT * FROM bulletins WHERE is_marked = $1 ORDER BY signed_at DESC LIMIT ${BulletinPageSize} OFFSET ${pageOffset(page, BulletinPageSize)}`,
      [Bool2Int(true)]
    )
    for (let i = 0; i < bulletins.length; i++) {
      bulletins[i] = bulletin2Display(bulletins[i])
    }
    return bulletins
  },

  async getBulletinCountByIsmark() {
    const dbInstance = await getDB()
    const [result] = await dbInstance.select<{ count: number }[]>(`SELECT COUNT(hash) as count FROM bulletins WHERE is_marked = $1`, [
      Bool2Int(true)
    ])
    return result ? result.count : 0
  },

  async getBulletinListByHash(hashes: string[]) {
    if (!Array.isArray(hashes) || hashes.length === 0) return []
    const dbInstance = await getDB()
    const placeholders = hashes.map((_, i) => `$${i + 1}`).join(', ')
    const query = `SELECT * FROM bulletins WHERE hash IN (${placeholders}) ORDER BY signed_at`
    let bulletins = await dbInstance.select<BulletinRawRow[]>(query, hashes)
    for (let i = 0; i < bulletins.length; i++) {
      bulletins[i] = bulletin2Display(bulletins[i])
    }
    return bulletins
  },

  async getBulletinByHash(hash: string) {
    const dbInstance = await getDB()
    const bulletins = await dbInstance.select<BulletinRawRow[]>('SELECT * FROM bulletins WHERE hash = $1 LIMIT 1', [hash])
    return bulletins.length > 0 ? bulletin2Display(bulletins[0]) : null
  },

  async getBulletinBySequence(address: string,  sequence: number) {
    const dbInstance = await getDB()
    const bulletins = await dbInstance.select<BulletinRawRow[]>('SELECT * FROM bulletins WHERE address = $1 AND sequence = $2 LIMIT 1', [
      address,
      sequence
    ])
    return bulletins.length > 0 ? bulletin2Display(bulletins[0]) : null
  },

  async getLastBulletin(address: string) {
    const dbInstance = await getDB()
    const bulletins = await dbInstance.select<BulletinRawRow[]>(
      'SELECT * FROM bulletins WHERE address = $1 ORDER BY sequence DESC LIMIT 1',
      [address]
    )
    return bulletins.length > 0 ? bulletin2Display(bulletins[0]) : null
  },

  async getLastBulletinByAddresses(addresses: string[]) {
    if (!Array.isArray(addresses) || addresses.length === 0) return {}
    const dbInstance = await getDB()
    const placeholders = addresses.map((_, i) => `$${i + 1}`).join(', ')
    const query = `
      SELECT b.*
      FROM bulletins b
      INNER JOIN (
        SELECT address, MAX(sequence) AS max_seq
        FROM bulletins
        WHERE address IN (${placeholders})
        GROUP BY address
      ) mx ON b.address = mx.address AND b.sequence = mx.max_seq
    `
    const rows = await dbInstance.select<BulletinRawRow[]>(query, addresses)
    const result: Record<string, BulletinRow> = {}
    for (const row of rows) {
      result[row.address] = bulletin2Display(row)
    }
    return result
  },

  async getBulletinSequencesBatch(pairs: { address: string; sequence: number }[]) {
    if (!Array.isArray(pairs) || pairs.length === 0) return []
    const dbInstance = await getDB()
    const tupleStrs = pairs.map((_, i) => `($${i * 2 + 1}, $${i * 2 + 2})`)
    const values: (string | number)[] = []
    for (const p of pairs) {
      values.push(p.address, p.sequence)
    }
    const query = `
      SELECT address, sequence
      FROM bulletins
      WHERE (address, sequence) IN (${tupleStrs})
    `
    const rows = await dbInstance.select<{ address: string; sequence: number }[]>(query, values)
    return new Set(rows.map((r) => `${r.address}:${r.sequence}`))
  },

  async addBulletin(hash: string,  address: string,  sequence: number,  pre_hash: string,  content: string,  json: any,  signed_at: number) {
    const db = await getDB()
    await db.execute(
      'INSERT INTO bulletins (hash, address, sequence, pre_hash, content, json, signed_at, is_marked) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
      [hash, address, sequence, pre_hash, content, JSON.stringify(json), signed_at, Bool2Int(false)]
    )
    return true
  },

  async toggleBulletinMark(hash: string,  is_marked: boolean) {
    const db = await getDB()
    await db.execute('UPDATE bulletins SET is_marked = $1, marked_at = $2 WHERE hash = $3', [
      Bool2Int(is_marked),
      Date.now(),
      hash
    ])
  },

  // ── LAN sync: marked state ──
  async getMarkedBulletins() {
    const db = await getDB()
    const rows = await db.select<{ hash: string; is_marked: number; marked_at: number }[]>('SELECT hash, is_marked, marked_at FROM bulletins WHERE marked_at > 0')
    return rows.map((r) => ({ hash: r.hash, is_marked: r.is_marked, marked_at: r.marked_at }))
  },

  async applyMarkedBulletins(markedList: { hash: string; is_marked: boolean; marked_at: number }[]) {
    const db = await getDB()
    let applied = 0
    for (const m of markedList) {
      const result = await db.execute(
        'UPDATE bulletins SET is_marked = $1, marked_at = $2 WHERE hash = $3 AND (marked_at IS NULL OR marked_at < $4)',
        [Bool2Int(m.is_marked), m.marked_at, m.hash, m.marked_at]
      )
      // QueryResult exposes rowsAffected (there is no `changes` field).
      if (result && result.rowsAffected > 0) applied++
    }
    return applied
  },

  // bulletin reply
  async getReplyHashListByBulletinHash(hash: string,  page: number) {
    const dbInstance = await getDB()
    const bulletins = await dbInstance.select<{ reply_hash: string }[]>(
      `SELECT reply_hash FROM bulletin_replys WHERE bulletin_hash = $1 ORDER BY reply_signed_at DESC LIMIT ${BulletinPageSize} OFFSET ${pageOffset(page, BulletinPageSize)}`,
      [hash]
    )
    return bulletins.map((b) => b.reply_hash)
  },

  async getReplyCount(hash: string) {
    const dbInstance = await getDB()
    const [result] = await dbInstance.select<{ count: number }[]>(
      `SELECT COUNT(reply_hash) as count FROM bulletin_replys WHERE bulletin_hash = $1`,
      [hash]
    )
    return result ? result.count : 0
  },

  /**
 * Link quoted (parent) bulletins to the new reply.
 * The old loop swallowed the FK error per row, so a parent that was not cached
 * locally was skipped while the others linked. A single atomic INSERT would
 * abort everything instead, so the missing parents are filtered out first —
 * keeping the "link what we can" behaviour with one round-trip.
 */
  async addReplyToBulletins(bulletins: BulletinQuote[],  reply_hash: string,  reply_signed_at: number) {
    if (!Array.isArray(bulletins) || bulletins.length === 0) return true
    const db = await getDB()

    // A self-quote would violate the table's `bulletin_hash != reply_hash` CHECK.
    const hashes = [...new Set(bulletins.map((b) => b && b.Hash).filter((h): h is string => !!h && h !== reply_hash))]
    if (hashes.length === 0) return true

    const existing = new Set<string>()
    for (const part of chunkByVars(hashes, 1)) {
      const rows = await db.select<{ hash: string }[]>(
        `SELECT hash FROM bulletins WHERE hash IN (${part.map((_, i) => `$${i + 1}`).join(', ')})`,
        part
      )
      for (const row of rows) existing.add(row.hash)
    }

    const kept = hashes.filter((h) => existing.has(h))
    if (kept.length === 0) return true

    for (const part of chunkByVars(kept, 3)) {
      const params: unknown[] = []
      for (const hash of part) params.push(hash, reply_hash, reply_signed_at)
      await db.execute(
        `INSERT OR IGNORE INTO bulletin_replys (bulletin_hash, reply_hash, reply_signed_at) VALUES ${valueGroups(part.length, 3)}`,
        params
      )
    }
    return true
  },

  // bulletin tag
  async getBulletinHashListByTagId(ids: number[],  page: number) {
    if (!Array.isArray(ids) || ids.length === 0) return []
    const dbInstance = await getDB()
    const placeholders = ids.map((_, i) => `$${i + 1}`).join(', ')
    const query = `SELECT DISTINCT bulletin_hash FROM bulletin_tags WHERE tag_id IN(${placeholders}) ORDER BY bulletin_signed_at DESC LIMIT ${BulletinPageSize} OFFSET ${pageOffset(page, BulletinPageSize)}`
    const bulletins = await dbInstance.select<{ bulletin_hash: string }[]>(query, ids)
    return bulletins.map((b) => b.bulletin_hash)
  },

  async getBulletinHashCountByTagId(ids: number[]) {
    if (!Array.isArray(ids) || ids.length === 0) return 0
    const dbInstance = await getDB()
    const placeholders = ids.map((_, i) => `$${i + 1}`).join(', ')
    const query = `SELECT COUNT(DISTINCT bulletin_hash) as count FROM bulletin_tags WHERE tag_id IN(${placeholders})`
    const [result] = await dbInstance.select<{ count: number }[]>(query, ids)
    return result ? result.count : 0
  },

  /**
 * Link a bulletin to its tags.
 * Was 3 statements per tag (insert tag → look up id → insert link) with no
 * transaction, so a failure part-way left the bulletin with only some of its
 * tags — invisible in the UI except that the post stops showing up under the
 * missing tags' filters. The plugin exposes no transaction API (and its
 * connection pool makes cross-call BEGIN/COMMIT unsafe), so this uses one
 * multi-row statement per phase instead: SQLite executes each statement
 * atomically, so a phase either fully applies or not at all.
 */
  async addTagsToBulletin(bulletin_hash: string,  bulletin_signed_at: number,  tagNames: string[]) {
    if (!Array.isArray(tagNames) || tagNames.length === 0) return true
    const db = await getDB()

    const names = [...new Set(tagNames.map((n) => (typeof n === 'string' ? n.trim() : '')).filter(Boolean))]
    if (names.length === 0) return true

    // Phase 1: ensure every tag exists — one statement per chunk, not one per tag.
    for (const part of chunkByVars(names, 1)) {
      await db.execute(`INSERT OR IGNORE INTO tags (name) VALUES ${valueGroups(part.length, 1)}`, part)
    }

    // Phase 2: resolve ids in one query per chunk.
    const idByName = new Map<string, number>()
    for (const part of chunkByVars(names, 1)) {
      const rows = await db.select<{ id: number; name: string }[]>(
        `SELECT id, name FROM tags WHERE name IN (${part.map((_, i) => `$${i + 1}`).join(', ')})`,
        part
      )
      for (const row of rows) idByName.set(row.name, row.id)
    }
    if (idByName.size === 0) return true

    // Phase 3: link them — one statement per chunk.
    const linked = names.filter((n) => idByName.has(n))
    for (const part of chunkByVars(linked, 3)) {
      const params: unknown[] = []
      for (const name of part) params.push(bulletin_hash, bulletin_signed_at, idByName.get(name))
      await db.execute(
        `INSERT OR IGNORE INTO bulletin_tags (bulletin_hash, bulletin_signed_at, tag_id) VALUES ${valueGroups(part.length, 3)}`,
        params
      )
    }
    return true
  },

  /**
 * Link a bulletin to its attachments.
 * Only files that exist locally are linked: the FK on `file_hash` would abort
 * the whole (now atomic) statement, whereas the old per-row loop simply let
 * the ones that resolved succeed.
 */
  async addFilesToBulletin(bulletin_hash: string,  files: BulletinFileRef[]) {
    if (!Array.isArray(files) || files.length === 0) return true
    const db = await getDB()

    const hashes = [...new Set(files.map((f) => f && f.Hash).filter(Boolean))]
    if (hashes.length === 0) return true

    const existing = new Set<string>()
    for (const part of chunkByVars(hashes, 1)) {
      const rows = await db.select<{ hash: string }[]>(
        `SELECT hash FROM files WHERE hash IN (${part.map((_, i) => `$${i + 1}`).join(', ')})`,
        part
      )
      for (const row of rows) existing.add(row.hash)
    }

    const kept = files.filter((f) => existing.has(f.Hash))
    for (const part of chunkByVars(kept, 5)) {
      const params: unknown[] = []
      for (const f of part) params.push(bulletin_hash, f.Hash, f.Size, f.Name, f.Ext)
      await db.execute(
        `INSERT OR IGNORE INTO bulletin_files (bulletin_hash, file_hash, file_size, file_name, file_ext) VALUES ${valueGroups(part.length, 5)}`,
        params
      )
    }
    return true
  },

  // tag
  async getTagIdListByName(names: string[]) {
    if (!Array.isArray(names) || names.length === 0) return []
    const dbInstance = await getDB()
    const placeholders = names.map((_, i) => `$${i + 1}`).join(', ')
    const query = `SELECT id FROM tags WHERE name IN(${placeholders})`
    const tags = await dbInstance.select<{ id: number }[]>(query, names)
    return tags.map((tag) => tag.id)
  },

  async addTag(name: string) {
    const db = await getDB()
    await db.execute('INSERT OR IGNORE INTO tags (name) VALUES ($1)', [name])
  },

  // Management: delete a single bulletin by hash (CASCADE handles replies/tags/files)
  async deleteBulletin(hash: string) {
    const db = await getDB()
    await db.execute('DELETE FROM bulletins WHERE hash = $1', [hash])
  },

  // Management: bulk delete bulletins by hash array
  async deleteBulletinsByHashes(hashes: string[]) {
    if (!Array.isArray(hashes) || hashes.length === 0) return 0
    const db = await getDB()
    let deleted = 0
    // One statement per chunk instead of one round-trip per hash. The old code
    // also returned a loop counter, so the reported count was whatever the input
    // length was, regardless of what actually matched.
    for (const part of chunkByVars(hashes, 1)) {
      const placeholder = part.map((_, i) => `$${i + 1}`).join(', ')
      const res = await db.execute(`DELETE FROM bulletins WHERE hash IN (${placeholder})`, part)
      deleted += (res && res.rowsAffected) || 0
    }
    return deleted
  },

  /**
 * Management: get all bulletins for management view with filter.
 * filter: 'all' | 'mine' | 'followed' | 'bookmarked'; sortOrder: 'desc' | 'asc'
 */
  async getBulletinsForManagement({
    filter,
    address,
    page= 1,
    pageSize = BulletinPageSize,
    sortOrder = 'desc',
    addressFilter
  }: ManagementQueryOpts) {
    const db = await getDB()
    const offset = pageOffset(page, pageSize)
    const sortDir = sortOrder && sortOrder.toUpperCase() === 'ASC' ? 'ASC' : 'DESC'
    let query: string
    let params: unknown[] = []

    switch (filter) {
      case 'mine':
        if (addressFilter) {
          query = `SELECT b.*, c.nickname, SUBSTR(b.content, 1, 100) AS content_preview FROM bulletins b LEFT JOIN contacts c ON b.address = c.address WHERE b.address = $1 AND b.address = $2 ORDER BY b.signed_at ${sortDir} LIMIT $3 OFFSET $4`
          params = [address, addressFilter, pageSize, offset]
        } else {
          query = `SELECT b.*, c.nickname, SUBSTR(b.content, 1, 100) AS content_preview FROM bulletins b LEFT JOIN contacts c ON b.address = c.address WHERE b.address = $1 ORDER BY b.signed_at ${sortDir} LIMIT $2 OFFSET $3`
          params = [address, pageSize, offset]
        }
        break
      case 'followed':
        if (addressFilter) {
          query = `SELECT b.*, c.nickname, SUBSTR(b.content, 1, 100) AS content_preview FROM bulletins b INNER JOIN follows f ON b.address = f.remote AND f.is_deleted = 0 LEFT JOIN contacts c ON b.address = c.address WHERE f.local = $1 AND b.address = $2 ORDER BY b.signed_at ${sortDir} LIMIT $3 OFFSET $4`
          params = [address, addressFilter, pageSize, offset]
        } else {
          query = `SELECT b.*, c.nickname, SUBSTR(b.content, 1, 100) AS content_preview FROM bulletins b INNER JOIN follows f ON b.address = f.remote AND f.is_deleted = 0 LEFT JOIN contacts c ON b.address = c.address WHERE f.local = $1 ORDER BY b.signed_at ${sortDir} LIMIT $2 OFFSET $3`
          params = [address, pageSize, offset]
        }
        break
      case 'bookmarked':
        if (addressFilter) {
          query = `SELECT b.*, c.nickname, SUBSTR(b.content, 1, 100) AS content_preview FROM bulletins b LEFT JOIN contacts c ON b.address = c.address WHERE b.is_marked = $1 AND b.address = $2 ORDER BY b.signed_at ${sortDir} LIMIT $3 OFFSET $4`
          params = [Bool2Int(true), addressFilter, pageSize, offset]
        } else {
          query = `SELECT b.*, c.nickname, SUBSTR(b.content, 1, 100) AS content_preview FROM bulletins b LEFT JOIN contacts c ON b.address = c.address WHERE b.is_marked = $1 ORDER BY b.signed_at ${sortDir} LIMIT $2 OFFSET $3`
          params = [Bool2Int(true), pageSize, offset]
        }
        break
      default:
        if (addressFilter) {
          query = `SELECT b.*, c.nickname, SUBSTR(b.content, 1, 100) AS content_preview, (SELECT COUNT(f.remote) > 0 FROM follows f WHERE f.remote = b.address AND f.local = $1 AND f.is_deleted = 0) AS is_followed FROM bulletins b LEFT JOIN contacts c ON b.address = c.address WHERE b.address = $2 ORDER BY b.signed_at ${sortDir} LIMIT $3 OFFSET $4`
          params = [address, addressFilter, pageSize, offset]
        } else {
          query = `SELECT b.*, c.nickname, SUBSTR(b.content, 1, 100) AS content_preview, (SELECT COUNT(f.remote) > 0 FROM follows f WHERE f.remote = b.address AND f.local = $1 AND f.is_deleted = 0) AS is_followed FROM bulletins b LEFT JOIN contacts c ON b.address = c.address ORDER BY b.signed_at ${sortDir} LIMIT $2 OFFSET $3`
          params = [address, pageSize, offset]
        }
        break
    }

    const rows = await db.select<BulletinManagementRawRow[]>(query, params)
    return rows.map((r) => {
      const b = bulletin2Display(r)
      b.is_followed = r.is_followed !== undefined ? Int2Bool(r.is_followed) : false
      return b
    })
  },

  /**
 * Management: get count of bulletins matching filter.
 */
  async getBulletinCountForManagement({ filter, address, addressFilter }: ManagementQueryOpts) {
    const db = await getDB()
    let query: string
    let params: unknown[]

    switch (filter) {
      case 'mine':
        if (addressFilter) {
          query = `SELECT COUNT(hash) AS count FROM bulletins WHERE address = $1 AND address = $2`
          params = [address, addressFilter]
        } else {
          query = `SELECT COUNT(hash) AS count FROM bulletins WHERE address = $1`
          params = [address]
        }
        break
      case 'followed':
        if (addressFilter) {
          query = `SELECT COUNT(b.hash) AS count FROM bulletins b INNER JOIN follows f ON b.address = f.remote AND f.is_deleted = 0 WHERE f.local = $1 AND b.address = $2`
          params = [address, addressFilter]
        } else {
          query = `SELECT COUNT(b.hash) AS count FROM bulletins b INNER JOIN follows f ON b.address = f.remote AND f.is_deleted = 0 WHERE f.local = $1`
          params = [address]
        }
        break
      case 'bookmarked':
        if (addressFilter) {
          query = `SELECT COUNT(hash) AS count FROM bulletins WHERE is_marked = $1 AND address = $2`
          params = [Bool2Int(true), addressFilter]
        } else {
          query = `SELECT COUNT(hash) AS count FROM bulletins WHERE is_marked = $1`
          params = [Bool2Int(true)]
        }
        break
      default:
        if (addressFilter) {
          query = `SELECT COUNT(hash) AS count FROM bulletins WHERE address = $1`
          params = [addressFilter]
        } else {
          query = `SELECT COUNT(hash) AS count FROM bulletins`
          params = []
        }
        break
    }

    const [result] = await db.select<{ count: number }[]>(query, params)
    return result ? result.count : 0
  },

  // Management: search bulletins with LIKE query and filter
  // Composite local bulletin search.
  // Supported dimensions (all optional, combined with AND):
  //   filter        - scope: 'all' | 'mine' | 'bookmarked' | 'followed'
  //   addressFilter - publisher address (exact match)
  //   query         - content substring (LIKE)
  //   tags          - array of tag names; bulletin must have ALL of them
  //   hasAttachment - 'any' | 'with' | 'without'
  /**
 * Composite search for the storage/bulletin management view.
 * pageSize?: number, addressFilter?: string, tags?: string[], hasAttachment?: string }} opts
 */
  async searchBulletinsForManagement({
    query,
    filter,
    address,
    page= 1,
    pageSize = BulletinPageSize,
    addressFilter,
    tags = [],
    hasAttachment = 'any'
  }: SearchQueryOpts) {
    const db = await getDB()
    const offset = pageOffset(page, pageSize)

    let paramIndex = 0
    const params: unknown[] = []
    const where: string[] = []
    const addParam = (value: unknown) => {
      paramIndex++
      params.push(value)
      return `$${paramIndex}`
    }

    // is_followed subquery param lives in the SELECT clause, so it must be $1
    const isFollowedParam = addParam(address)

    // Scope filter
    if (filter === 'mine') {
      where.push(`b.address = ${addParam(address)}`)
    } else if (filter === 'followed') {
      where.push(
        `EXISTS (SELECT 1 FROM follows f WHERE f.remote = b.address AND f.local = ${addParam(address)} AND f.is_deleted = 0)`
      )
    } else if (filter === 'bookmarked') {
      where.push(`b.is_marked = ${addParam(Bool2Int(true))}`)
    }

    // Publisher address filter
    if (addressFilter && addressFilter.trim()) {
      where.push(`b.address = ${addParam(addressFilter.trim())}`)
    }

    // Content search
    if (query && query.trim()) {
      where.push(`b.content LIKE ${addParam(`%${query.trim()}%`)}`)
    }

    // Multi-tag filter (AND semantics: bulletin must carry every selected tag)
    if (tags && tags.length > 0) {
      const tagPlaceholders = tags.map((tag) => addParam(tag)).join(', ')
      where.push(
        `b.hash IN (SELECT bt.bulletin_hash FROM bulletin_tags bt JOIN tags t ON bt.tag_id = t.id WHERE t.name IN (${tagPlaceholders}) GROUP BY bt.bulletin_hash HAVING COUNT(DISTINCT t.name) = ${addParam(tags.length)})`
      )
    }

    // Attachment filter
    if (hasAttachment === 'with') {
      where.push('EXISTS (SELECT 1 FROM bulletin_files bf WHERE bf.bulletin_hash = b.hash)')
    } else if (hasAttachment === 'without') {
      where.push('NOT EXISTS (SELECT 1 FROM bulletin_files bf WHERE bf.bulletin_hash = b.hash)')
    }

    const whereSql = where.length > 0 ? 'WHERE ' + where.join(' AND ') : ''
    const limitParam = addParam(pageSize)
    const offsetParam = addParam(offset)

    const querySql = `SELECT b.*, c.nickname, SUBSTR(b.content, 1, 100) AS content_preview, (SELECT COUNT(f.remote) > 0 FROM follows f WHERE f.remote = b.address AND f.local = ${isFollowedParam} AND f.is_deleted = 0) AS is_followed FROM bulletins b LEFT JOIN contacts c ON b.address = c.address ${whereSql} ORDER BY b.signed_at DESC LIMIT ${limitParam} OFFSET ${offsetParam}`

    const rows = await db.select<BulletinManagementRawRow[]>(querySql, params)
    return rows.map((r) => {
      const b = bulletin2Display(r)
      b.is_followed = r.is_followed !== undefined ? Int2Bool(r.is_followed) : false
      return b
    })
  },

  // Management: get bulletins associated with a specific tag
  async getBulletinsByTag({ tagName, page= 1, pageSize = BulletinPageSize }: TagQueryOpts): Promise<BulletinManagementRow[]> {
    const db = await getDB()
    const offset = pageOffset(page, pageSize)
    const querySql = `
      SELECT b.hash, b.address, b.sequence, b.content, b.json, b.signed_at, b.is_marked, SUBSTR(b.content, 1, 100) AS content_preview, LENGTH(b.json) AS estimated_size
      FROM bulletins b
      INNER JOIN bulletin_tags bt ON b.hash = bt.bulletin_hash
      INNER JOIN tags t ON bt.tag_id = t.id
      WHERE t.name = $1
      ORDER BY b.signed_at DESC
      LIMIT $2 OFFSET $3
    `
    const rows = await db.select<BulletinManagementRawRow[]>(querySql, [tagName, pageSize, offset])
    return rows.map((r) => {
      const b = bulletin2Display(r)
      const row: BulletinManagementRow = {
        ...b,
        is_followed: r.is_followed !== undefined ? Int2Bool(r.is_followed) : false
      }
      return row
    })
  },

  // Management: get all distinct tag names for dropdown selection
  async getAllTags() {
    const db = await getDB()
    const rows = await db.select<{ name: string }[]>(`SELECT DISTINCT name FROM tags ORDER BY name`)
    return rows.map((r) => r.name)
  },

  // Management: get tags that co-occur with the given selected tags
  // Returns all distinct tag names that appear on bulletins having ALL of the selected tags,
  // excluding the already-selected tags themselves.
  async getCooccurringTags(selectedTags: string[]) {
    if (!Array.isArray(selectedTags) || selectedTags.length === 0) {
      return []
    }
    const db = await getDB()

    let paramIndex = 0
    const params: unknown[] = []
    const addParam = (value: unknown) => {
      paramIndex++
      params.push(value)
      return `$${paramIndex}`
    }

    // IN clause for selected tags (bulletins must have ALL of them)
    const inPlaceholders = selectedTags.map((tag) => addParam(tag)).join(', ')
    const countParam = addParam(selectedTags.length)

    // NOT IN clause to exclude already-selected tags from the result
    const notInPlaceholders = selectedTags.map((tag) => addParam(tag)).join(', ')

    const query = `
      SELECT DISTINCT t.name
      FROM bulletin_tags bt
      JOIN tags t ON bt.tag_id = t.id
      WHERE bt.bulletin_hash IN (
        SELECT bt2.bulletin_hash
        FROM bulletin_tags bt2
        JOIN tags t2 ON bt2.tag_id = t2.id
        WHERE t2.name IN (${inPlaceholders})
        GROUP BY bt2.bulletin_hash
        HAVING COUNT(DISTINCT t2.name) = ${countParam}
      )
      AND t.name NOT IN (${notInPlaceholders})
      ORDER BY t.name
    `

    const rows = await db.select<{ name: string }[]>(query, params)
    return rows.map((r) => r.name)
  },

  // Management: get all distinct bulletin addresses with count for address filter dropdown
  async getAllBulletinAddresses() {
    const db = await getDB()
    const rows = await db.select<{ address: string; nickname: string | null; cnt: number }[]>(`
      SELECT b.address, c.nickname, COUNT(*) AS cnt
      FROM bulletins b
      LEFT JOIN contacts c ON b.address = c.address
      GROUP BY b.address
      ORDER BY cnt DESC
    `)
    return rows
  },

  // Management: count bulletins matching the composite search (for pagination)
  /**
 * Pagination count for the composite management search.
 * addressFilter?: string, tags?: string[], hasAttachment?: string }} opts
 */
  async getBulletinSearchCountForManagement({
    query,
    filter,
    address,
    addressFilter,
    tags= [],
    hasAttachment = 'any'
  }: SearchQueryOpts) {
    const db = await getDB()

    let paramIndex = 0
    const params: unknown[] = []
    const where: string[] = []
    const addParam = (value: unknown) => {
      paramIndex++
      params.push(value)
      return `$${paramIndex}`
    }

    if (filter === 'mine') {
      where.push(`b.address = ${addParam(address)}`)
    } else if (filter === 'followed') {
      where.push(
        `EXISTS (SELECT 1 FROM follows f WHERE f.remote = b.address AND f.local = ${addParam(address)} AND f.is_deleted = 0)`
      )
    } else if (filter === 'bookmarked') {
      where.push(`b.is_marked = ${addParam(Bool2Int(true))}`)
    }

    if (addressFilter && addressFilter.trim()) {
      where.push(`b.address = ${addParam(addressFilter.trim())}`)
    }

    if (query && query.trim()) {
      where.push(`b.content LIKE ${addParam(`%${query.trim()}%`)}`)
    }

    if (tags && tags.length > 0) {
      const tagPlaceholders = tags.map((tag) => addParam(tag)).join(', ')
      where.push(
        `b.hash IN (SELECT bt.bulletin_hash FROM bulletin_tags bt JOIN tags t ON bt.tag_id = t.id WHERE t.name IN (${tagPlaceholders}) GROUP BY bt.bulletin_hash HAVING COUNT(DISTINCT t.name) = ${addParam(tags.length)})`
      )
    }

    if (hasAttachment === 'with') {
      where.push('EXISTS (SELECT 1 FROM bulletin_files bf WHERE bf.bulletin_hash = b.hash)')
    } else if (hasAttachment === 'without') {
      where.push('NOT EXISTS (SELECT 1 FROM bulletin_files bf WHERE bf.bulletin_hash = b.hash)')
    }

    const whereSql = where.length > 0 ? 'WHERE ' + where.join(' AND ') : ''
    const querySql = `SELECT COUNT(b.hash) AS count FROM bulletins b ${whereSql}`
    const [result] = await db.select<{ count: number }[]>(querySql, params)
    return result ? result.count : 0
  },

  // Management: delete all bulletins (CASCADE handles replies/tags/linking tables)
  async clearAllBulletins() {
    const db = await getDB()
    const [result] = await db.select<{ count: number }[]>('SELECT COUNT(hash) AS count FROM bulletins')
    const count = result ? result.count : 0
    await db.execute('DELETE FROM bulletins')
    return count
  },

  // Management: find all bulletins that reference a given file hash
  async getBulletinsByFileHash(file_hash: string): Promise<FileRefRow[]> {
    const dbInstance = await getDB()
    const rows = await dbInstance.select<FileRefRow[]>(
      `SELECT b.hash, b.address, b.sequence, SUBSTR(b.content, 1, 80) AS content_preview, b.signed_at, bf.file_name, bf.file_ext FROM bulletins b INNER JOIN bulletin_files bf ON b.hash = bf.bulletin_hash WHERE bf.file_hash = $1 ORDER BY b.signed_at DESC`,
      [file_hash]
    )
    return rows
  },

  // Video feed: get local bulletins that have video attachments, newest first
  async getLocalVideoBulletins(limit= 20): Promise<BulletinVideoRow[]> {
    const dbInstance = await getDB()
    interface VideoRawRow extends BulletinRawRow { video_hash: string; file_name?: string; file_ext?: string }
    const rows = await dbInstance.select<VideoRawRow[]>(
      `SELECT DISTINCT b.hash, b.address, b.sequence, b.content, b.signed_at, b.is_marked, b.json,
              bf.file_hash AS video_hash, bf.file_name, bf.file_ext
       FROM bulletins b
       INNER JOIN bulletin_files bf ON b.hash = bf.bulletin_hash
       WHERE LOWER(bf.file_ext) IN ('mp4', 'webm', 'mov', 'm4v')
       ORDER BY b.signed_at DESC
       LIMIT $1`,
      [limit]
    )
    return rows.map((r) => ({
      ...bulletin2Display({
        hash: r.hash,
        address: r.address,
        sequence: r.sequence,
        content: r.content,
        signed_at: r.signed_at,
        is_marked: r.is_marked,
        json: r.json
      }),
      video_hash: r.video_hash,
      video_name: r.file_name,
      video_ext: r.file_ext
    }))
  }
}
