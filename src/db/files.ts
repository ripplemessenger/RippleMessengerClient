import { Bool2Int, Int2Bool } from '../lib/AppUtil'
import { getDB, chunkByVars, pageOffset } from './core'

/** Raw row as stored in the files table (is_saved is 0/1). */
interface RawFileRow {
  hash: string
  size: number
  updated_at: number
  chunk_length: number
  chunk_cursor: number
  is_saved: number
  category?: string
  file_name?: string | null
  file_ext?: string | null
  total_refs?: number
  ownership?: string
}

/** Display-ready file record (is_saved coerced to boolean). */
export interface FileRecord {
  hash: string
  size: number
  is_saved: boolean
  chunk_cursor: number
  chunk_length: number
}

/** Raw row in private_chat_files. */
interface PrivateChatFileRow {
  ehash: string
  address1: string
  address2: string
  hash: string
  size: number
}

/** Raw row in group_chat_files. */
interface GroupChatFileRow {
  ehash: string
  group_hash: string
  hash: string
  size: number
}

function toFileRecord(row: RawFileRow): FileRecord {
  return {
    hash: row.hash,
    size: row.size,
    is_saved: Int2Bool(row.is_saved),
    chunk_cursor: row.chunk_cursor,
    chunk_length: row.chunk_length
  }
}

export const api = {
  async getFileByHash(hash: string): Promise<FileRecord | null> {
    const dbInstance = await getDB()
    const files = await dbInstance.select<RawFileRow[]>('SELECT * FROM files WHERE hash = $1 LIMIT 1', [hash])
    if (files.length > 0) {
      return toFileRecord(files[0])
    }
    return null
  },

  /**
   * Look up the file extension for a given hash from the bulletin_files table.
   * Returns the lowercase ext string, or null if the hash is not a bulletin file.
   * @param {string} hash - File hash
   * @returns {Promise<string|null>}
   */
  async getFileExtByHash(hash: string): Promise<string | null> {
    const dbInstance = await getDB()
    const rows = await dbInstance.select<{ ext: string }[]>(
      'SELECT LOWER(file_ext) AS ext FROM bulletin_files WHERE file_hash = $1 LIMIT 1',
      [hash]
    )
    return rows.length > 0 ? rows[0].ext : null
  },

  async addFile(hash: string,  size: number,  updated_at: number,  chunk_length: number,  chunk_cursor: number,  is_saved: boolean) {
    const db = await getDB()
    await db.execute(
      'INSERT INTO files (hash, size, updated_at, chunk_length, chunk_cursor, is_saved) VALUES ($1, $2, $3, $4, $5, $6)',
      [hash, size, updated_at, chunk_length, chunk_cursor, Bool2Int(is_saved)]
    )
  },

  async updateFileChunkCursor(hash: string,  chunk_cursor: number,  updated_at: number) {
    const db = await getDB()
    await db.execute('UPDATE files SET chunk_cursor = $1, updated_at = $2 WHERE hash = $3', [
      chunk_cursor,
      updated_at,
      hash
    ])
  },

  async localFileSaved(hash: string,  chunk_cursor: number,  updated_at: number) {
    const db = await getDB()
    await db.execute('UPDATE files SET chunk_cursor = $1, updated_at = $2, is_saved = $3 WHERE hash = $4', [
      chunk_cursor,
      updated_at,
      1,
      hash
    ])
  },

  async remoteFileSaved(hash: string,  updated_at: number) {
    const db = await getDB()
    await db.execute('UPDATE files SET updated_at = $1, is_saved = $2 WHERE hash = $3', [updated_at, 1, hash])
  },

  // private_chat_file
  async addPrivateFile(ehash: string,  tmp1: string,  tmp2: string,  hash: string,  size: number) {
    const address1 = tmp1 > tmp2 ? tmp1 : tmp2
    const address2 = tmp1 > tmp2 ? tmp2 : tmp1
    const db = await getDB()
    await db.execute(
      'INSERT INTO private_chat_files (ehash, address1, address2, hash, size) VALUES ($1, $2, $3, $4, $5)',
      [ehash, address1, address2, hash, size]
    )
  },

  async getPrivateFileByEHash(ehash: string): Promise<PrivateChatFileRow | null> {
    const dbInstance = await getDB()
    const private_chat_files = await dbInstance.select<PrivateChatFileRow[]>(
      'SELECT * FROM private_chat_files WHERE ehash = $1 LIMIT 1',
      [ehash]
    )
    return private_chat_files.length > 0 ? private_chat_files[0] : null
  },

  // group_chat_file
  async addGroupFile(ehash: string,  group_hash: string,  hash: string,  size: number) {
    const db = await getDB()
    await db.execute('INSERT INTO group_chat_files (ehash, group_hash, hash, size) VALUES ($1, $2, $3, $4)', [
      ehash,
      group_hash,
      hash,
      size
    ])
  },

  async getGroupFileByEHash(ehash: string): Promise<GroupChatFileRow | null> {
    const dbInstance = await getDB()
    const group_chat_files = await dbInstance.select<GroupChatFileRow[]>(
      'SELECT * FROM group_chat_files WHERE ehash = $1 LIMIT 1',
      [ehash]
    )
    return group_chat_files.length > 0 ? group_chat_files[0] : null
  },

  // NOTE: getAllFilesWithUsage() and getFileCountByCategory() were removed here.
  // Both were unreachable (no callers anywhere in src/), and getAllFilesWithUsage
  // contained invalid SQL: its ref_count expression was written as
  //   (SELECT COUNT(*) … + SELECT COUNT(*) … + SELECT COUNT(*) …)
  // which SQLite parses as `f.hash + SELECT …` and rejects with a syntax error.
  // Re-adding a "files with usage" view should use getFilesForManagement() /
  // getFileCountForManagement() below, which are correct and paginated.

  // Delete a bulletin file: if the file is also referenced by private/group chat, only remove the bulletin reference (don't delete the file itself). If not referenced elsewhere, delete everything.
  async deleteBulletinFileSafe(hash: string) {
    const db = await getDB()
    const chatRefs = await db.select<Record<string, unknown>[]>(
      `SELECT COUNT(*) AS c FROM (SELECT hash FROM private_chat_files WHERE hash = $1 UNION SELECT hash FROM group_chat_files WHERE hash = $1)`,
      [hash]
    )
    const hasChatRef = Number(chatRefs[0]?.c || 0) > 0

    await db.execute('DELETE FROM bulletin_files WHERE file_hash = $1', [hash])

    if (!hasChatRef) {
      await db.execute('DELETE FROM files WHERE hash = $1', [hash])
    }

    return { hasChatRef }
  },

  // Bulk version of deleteBulletinFileSafe
  //
  // Batched: the per-hash version issues 1 SELECT + up to 2 DELETEs each (so
  // ~3N round-trips) and resolves a sibling through `this`, which breaks if the
  // function is ever destructured off dbAPI. Here the chat-reference check, the
  // bulletin-reference cleanup and the file-record cleanup are each a single
  // statement over the whole batch, and the result is mapped back per hash.
  async deleteBulletinFilesSafe(hashes: string[]) {
    if (!Array.isArray(hashes) || hashes.length === 0) return []
    const db = await getDB()

    const uniq = [...new Set(hashes)]
    const hasChatRefSet = new Set<string>()

    // Same order as deleteBulletinFileSafe: references first, file record last,
    // so the FK from bulletin_files never blocks the delete.
    for (const part of chunkByVars(uniq, 2)) {
      // Two independent IN lists, so each occurrence gets its own placeholder
      // index ($1..$n for the first, $n+1..$2n for the second) and exactly
      // 2n values are bound.
      const first = part.map((_, i) => `$${i + 1}`).join(', ')
      const second = part.map((_, i) => `$${part.length + i + 1}`).join(', ')
      const rows = await db.select<{ hash: string }[]>(
        `SELECT DISTINCT hash FROM (
           SELECT hash FROM private_chat_files WHERE hash IN (${first})
           UNION
           SELECT hash FROM group_chat_files WHERE hash IN (${second})
         )`,
        [...part, ...part]
      )
      for (const row of rows) hasChatRefSet.add(row.hash as string)
    }

    for (const part of chunkByVars(uniq, 1)) {
      const placeholder = part.map((_, i) => `$${i + 1}`).join(', ')
      await db.execute(`DELETE FROM bulletin_files WHERE file_hash IN (${placeholder})`, part)
    }

    const orphaned = uniq.filter((h) => !hasChatRefSet.has(h))
    for (const part of chunkByVars(orphaned, 1)) {
      const placeholder = part.map((_, i) => `$${i + 1}`).join(', ')
      await db.execute(`DELETE FROM files WHERE hash IN (${placeholder})`, part)
    }

    // Preserve the per-hash result shape the caller relies on.
    return hashes.map((hash) => ({ hasChatRef: hasChatRefSet.has(hash) }))
  },

  // Management: delete a file record from DB (NOT disk file)
  async deleteFileRecord(hash: string) {
    const db = await getDB()
    await db.execute('DELETE FROM files WHERE hash = $1', [hash])
  },

  // Management: clear all orphaned file records (not referenced by any linking table)
  async clearOrphanedFileRecords() {
    const db = await getDB()
    await db.execute(`
      DELETE FROM files
      WHERE hash NOT IN (SELECT file_hash FROM bulletin_files)
      AND hash NOT IN (SELECT hash FROM private_chat_files)
      AND hash NOT IN (SELECT hash FROM group_chat_files)
    `)
  },

  // Management: sum of all file sizes in the files table
  async getFileSizeSum() {
    const dbInstance = await getDB()
    const [result] = await dbInstance.select<{ total: number }[]>('SELECT SUM(size) AS total FROM files')
    return result ? result.total || 0 : 0
  },

  // Management: count private messages
  async getPrivateMessageCount() {
    const dbInstance = await getDB()
    const [result] = await dbInstance.select<{ count: number }[]>('SELECT COUNT(hash) AS count FROM private_messages')
    return result ? result.count : 0
  },

  // Management: count group messages
  async getGroupMessageCount() {
    const dbInstance = await getDB()
    const [result] = await dbInstance.select<{ count: number }[]>('SELECT COUNT(hash) AS count FROM group_messages')
    return result ? result.count : 0
  },

  // Management: count avatars
  async getAvatarCount() {
    const dbInstance = await getDB()
    const [result] = await dbInstance.select<{ count: number }[]>('SELECT COUNT(address) AS count FROM avatar_files')
    return result ? result.count : 0
  },

  // Management: sum of all avatar sizes
  async getAvatarSizeSum() {
    const dbInstance = await getDB()
    const [result] = await dbInstance.select<{ total: number }[]>('SELECT SUM(size) AS total FROM avatar_files')
    return result ? result.total || 0 : 0
  },

  // Management: count all bulletin records
  async getBulletinCount() {
    const dbInstance = await getDB()
    const [result] = await dbInstance.select<{ count: number }[]>('SELECT COUNT(hash) AS count FROM bulletins')
    return result ? result.count : 0
  },

  // Management: count all file records
  async getFileCount() {
    const dbInstance = await getDB()
    const [result] = await dbInstance.select<{ count: number }[]>('SELECT COUNT(hash) AS count FROM files')
    return result ? result.count : 0
  },

  /**
   * Management: get paginated file records with category info.
   * category: 'all' | 'bulletin' | 'private' | 'group' | 'orphan';
   * fileExt: optional filter by file extension (e.g. 'pdf', 'jpg')
   */
  async getFilesForManagement({
    category,
    fileExt,
    page = 1,
    pageSize = 20
  }: {
    category: string
    fileExt?: string
    page?: number
    pageSize?: number
  }): Promise<import('../store/rootState').FileManagementRow[]> {
    const db = await getDB()
    const offset = pageOffset(page, pageSize)
    const extFilter = fileExt ? ' AND LOWER(bf.file_ext) = $3' : ''
    const extParam = fileExt ? [fileExt] : []

    switch (category) {
      case 'bulletin': {
        // GROUP BY f.hash because a file may be attached to multiple bulletins (duplicate rows via INNER JOIN)
        const selectCols = `SELECT f.hash, f.size, f.updated_at, f.chunk_length, f.chunk_cursor, f.is_saved, 'bulletin' AS category, MAX(bf.file_name) AS file_name, MAX(bf.file_ext) AS file_ext`
        const fromClause = `FROM files f INNER JOIN bulletin_files bf ON f.hash = bf.file_hash`
        const groupBy = ` GROUP BY f.hash`
        const orderBy = ` ORDER BY MAX(f.updated_at) DESC`
        if (fileExt) {
          const rows = await db.select<RawFileRow[]>(
            `${selectCols} ${fromClause} WHERE LOWER(bf.file_ext) = $1${groupBy}${orderBy} LIMIT $2 OFFSET $3`,
            [fileExt, pageSize, offset]
          )
          return rows.map((r) => ({ ...r, is_saved: Int2Bool(r.is_saved) }))
        }
        const rows = await db.select<RawFileRow[]>(
          `${selectCols} ${fromClause}${groupBy}${orderBy} LIMIT $1 OFFSET $2`,
          [pageSize, offset]
        )
        return rows.map((r) => ({ ...r, is_saved: Int2Bool(r.is_saved) }))
      }
      case 'private': {
        const rows = await db.select<RawFileRow[]>(
          `SELECT f.hash, f.size, f.updated_at, f.chunk_length, f.chunk_cursor, f.is_saved, 'private_chat' AS category FROM files f INNER JOIN private_chat_files pcf ON f.hash = pcf.hash ORDER BY f.updated_at DESC LIMIT $1 OFFSET $2`,
          [pageSize, offset]
        )
        return rows.map((r) => ({ ...r, is_saved: Int2Bool(r.is_saved) }))
      }
      case 'group': {
        const rows = await db.select<RawFileRow[]>(
          `SELECT f.hash, f.size, f.updated_at, f.chunk_length, f.chunk_cursor, f.is_saved, 'group_chat' AS category FROM files f INNER JOIN group_chat_files gcf ON f.hash = gcf.hash ORDER BY f.updated_at DESC LIMIT $1 OFFSET $2`,
          [pageSize, offset]
        )
        return rows.map((r) => ({ ...r, is_saved: Int2Bool(r.is_saved) }))
      }
      case 'orphan': {
        const rows = await db.select<RawFileRow[]>(
          `SELECT f.hash, f.size, f.updated_at, f.chunk_length, f.chunk_cursor, f.is_saved, 'orphan' AS category FROM files f WHERE f.hash NOT IN (SELECT file_hash FROM bulletin_files) AND hash NOT IN (SELECT hash FROM private_chat_files) AND hash NOT IN (SELECT hash FROM group_chat_files) ORDER BY f.updated_at DESC LIMIT $1 OFFSET $2`,
          [pageSize, offset]
        )
        return rows.map((r) => ({ ...r, is_saved: Int2Bool(r.is_saved) }))
      }
      default: {
        const rows = await db.select<RawFileRow[]>(
          `SELECT f.hash, f.size, f.updated_at, f.chunk_length, f.chunk_cursor, f.is_saved, CASE WHEN bf.file_hash IS NOT NULL THEN 'bulletin' WHEN pcf.hash IS NOT NULL THEN 'private_chat' WHEN gcf.hash IS NOT NULL THEN 'group_chat' ELSE 'orphan' END AS category, COALESCE(bf.file_name, f.hash) AS file_name, bf.file_ext AS file_ext FROM files f LEFT JOIN bulletin_files bf ON f.hash = bf.file_hash LEFT JOIN private_chat_files pcf ON f.hash = pcf.hash LEFT JOIN group_chat_files gcf ON f.hash = gcf.hash WHERE 1=1${extFilter} ORDER BY f.updated_at DESC LIMIT $1 OFFSET $2`,
          [pageSize, offset, ...extParam]
        )
        return rows.map((r) => ({ ...r, is_saved: Int2Bool(r.is_saved) }))
      }
    }
  },

  // Management: get all unique file extensions from bulletin_files
  async getAllFileExtensions() {
    const db = await getDB()
    const rows = await db.select<{ file_ext: string }[]>(
      `SELECT DISTINCT LOWER(bf.file_ext) AS file_ext FROM bulletin_files bf WHERE bf.file_ext IS NOT NULL AND bf.file_ext != '' ORDER BY file_ext`
    )
    return rows.map((r) => r.file_ext.toLowerCase())
  },

  // Management: remove all DB references to a file (bulletin_files, private_chat_files, group_chat_files)
  async removeFileReferences(hash: string) {
    const db = await getDB()
    await db.execute('DELETE FROM bulletin_files WHERE file_hash = $1', [hash])
    await db.execute('DELETE FROM private_chat_files WHERE hash = $1', [hash])
    await db.execute('DELETE FROM group_chat_files WHERE hash = $1', [hash])
  },

  // Management: get orphaned file hashes (not referenced by any linking table)
  async getOrphanedFileHashes() {
    const dbInstance = await getDB()
    const rows = await dbInstance.select<{ hash: string }[]>(
      `SELECT hash FROM files WHERE hash NOT IN (SELECT file_hash FROM bulletin_files) AND hash NOT IN (SELECT hash FROM private_chat_files) AND hash NOT IN (SELECT hash FROM group_chat_files)`
    )
    return rows.map((r) => r.hash)
  },

  /**
   * Management: count files matching category (for pagination).
   */
  async getFileCountForManagement({ category, fileExt }: { category: string; fileExt?: string }) {
    const db = await getDB()
    const extFilter = fileExt ? ' AND LOWER(bf.file_ext) = $1' : ''
    const extParam = fileExt ? [fileExt] : []

    switch (category) {
      case 'bulletin': {
        const params = [...extParam]
        const [result] = await db.select<{ count: number }[]>(
          `SELECT COUNT(DISTINCT f.hash) AS count FROM files f INNER JOIN bulletin_files bf ON f.hash = bf.file_hash WHERE 1=1${extFilter}`,
          params
        )
        return result ? result.count : 0
      }
      case 'private': {
        const [result] = await db.select<{ count: number }[]>(
          'SELECT COUNT(DISTINCT f.hash) AS count FROM files f INNER JOIN private_chat_files pcf ON f.hash = pcf.hash'
        )
        return result ? result.count : 0
      }
      case 'group': {
        const [result] = await db.select<{ count: number }[]>(
          'SELECT COUNT(DISTINCT f.hash) AS count FROM files f INNER JOIN group_chat_files gcf ON f.hash = gcf.hash'
        )
        return result ? result.count : 0
      }
      case 'orphan': {
        const [result] = await db.select<{ count: number }[]>(
          `SELECT COUNT(hash) AS count FROM files WHERE hash NOT IN (SELECT file_hash FROM bulletin_files) AND hash NOT IN (SELECT hash FROM private_chat_files) AND hash NOT IN (SELECT hash FROM group_chat_files)`
        )
        return result ? result.count : 0
      }
      default: {
        const params = [...extParam]
        const [result] = await db.select<{ count: number }[]>(
          `SELECT COUNT(DISTINCT f.hash) AS count FROM files f LEFT JOIN bulletin_files bf ON f.hash = bf.file_hash WHERE 1=1${extFilter}`,
          params
        )
        return result ? result.count : 0
      }
    }
  },

  // NOTE: deleteFilesByHashes() was removed here — it had no callers anywhere in
  // src/. It also used `this.removeFileReferences`, which only resolves when the
  // method is invoked as dbAPI.deleteFilesByHashes(...); destructuring it would
  // throw. Bulk deletion goes through deleteBulletinFilesSafe (used by
  // BulkDeleteFiles in messenger.storage.js) or the single-file paths.

  // Management: get files older than a given number of days, paginated
  async getFilesOlderThan({ daysAgo, page = 1, pageSize = 20 }: { daysAgo: number; page?: number; pageSize?: number }) {
    const db = await getDB()
    const offset = pageOffset(page, pageSize)
    const cutoffTimestamp = Math.floor((Date.now() - daysAgo * 86400000) / 1000)

    const rows = await db.select<RawFileRow[]>(
      `SELECT f.hash, f.size, f.updated_at, f.chunk_length, f.chunk_cursor, f.is_saved, CASE WHEN bf.file_hash IS NOT NULL THEN 'bulletin' WHEN pcf.hash IS NOT NULL THEN 'private_chat' WHEN gcf.hash IS NOT NULL THEN 'group_chat' ELSE 'orphan' END AS category, COALESCE(bf.file_name, f.hash) AS file_name, bf.file_ext AS file_ext FROM files f LEFT JOIN bulletin_files bf ON f.hash = bf.file_hash LEFT JOIN private_chat_files pcf ON f.hash = pcf.hash LEFT JOIN group_chat_files gcf ON f.hash = gcf.hash WHERE f.updated_at <= $1 ORDER BY f.updated_at DESC LIMIT $2 OFFSET $3`,
      [cutoffTimestamp, pageSize, offset]
    )
    return rows.map((r) => ({ ...r, is_saved: Int2Bool(r.is_saved) }))
  },

  // Management: avatar storage stats (count + total size from avatar_files)
  async getAvatarStorageStats() {
    const dbInstance = await getDB()
    const [result] = await dbInstance.select<{ count: number; total_size: number }[]>(
      'SELECT COUNT(address) AS count, SUM(size) AS total_size FROM avatar_files'
    )
    return result ? { count: result.count, totalSize: result.total_size || 0 } : { count: 0, totalSize: 0 }
  },

  // Management: get bulletin files with ownership classification
  // ownership: 'owned' = at least one referencing bulletin belongs to an address in accounts table
  //            'others' = all referencing bulletins belong to addresses NOT in accounts table
  async getBulletinFilesWithOwnership({ ownership, fileExt, page = 1, pageSize = 20 }: { ownership?: string; fileExt?: string; page?: number; pageSize?: number }) {
    const db = await getDB()
    const offset = pageOffset(page, pageSize)

    // Determine ownership filter via HAVING clause
    let havingClause = ''
    if (ownership === 'owned') {
      havingClause = `
        HAVING SUM(CASE WHEN b.address IN (SELECT address FROM accounts) THEN 1 ELSE 0 END) > 0`
    } else if (ownership === 'others') {
      havingClause = `
        HAVING SUM(CASE WHEN b.address IN (SELECT address FROM accounts) THEN 1 ELSE 0 END) = 0`
    }

    // Build ext filter + params
    let whereExt = ''
    let params: (string | number)[] = []
    if (fileExt) {
      whereExt = ' AND LOWER(bf.file_ext) = $1'
      params = [fileExt.toLowerCase()]
    }

    const query = `
      SELECT
        f.hash,
        f.size,
        f.updated_at,
        f.chunk_length,
        f.chunk_cursor,
        f.is_saved,
        MAX(bf.file_name) AS file_name,
        MAX(bf.file_ext) AS file_ext,
        COUNT(DISTINCT bf.bulletin_hash) AS total_refs
      FROM files f
      INNER JOIN bulletin_files bf ON f.hash = bf.file_hash
      INNER JOIN bulletins b ON bf.bulletin_hash = b.hash
      WHERE 1=1${whereExt}
      GROUP BY f.hash
      ${havingClause}
      ORDER BY f.updated_at DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `
    params.push(pageSize, offset)

    const rows = await db.select<RawFileRow[]>(query, params)
    return rows.map((r) => ({
      ...r,
      is_saved: Int2Bool(r.is_saved),
      ownership
    }))
  },

  // Management: count bulletin files matching ownership filter (for pagination)
  async getBulletinFileCountWithOwnership({ ownership, fileExt }: { ownership?: string; fileExt?: string }) {
    const db = await getDB()

    let havingClause = ''
    if (ownership === 'owned') {
      havingClause = `
        HAVING SUM(CASE WHEN b.address IN (SELECT address FROM accounts) THEN 1 ELSE 0 END) > 0`
    } else if (ownership === 'others') {
      havingClause = `
        HAVING SUM(CASE WHEN b.address IN (SELECT address FROM accounts) THEN 1 ELSE 0 END) = 0`
    }

    let whereExt = ''
    let params: (string | number)[] = []
    if (fileExt) {
      whereExt = ' AND LOWER(bf.file_ext) = $1'
      params = [fileExt.toLowerCase()]
    }

    const query = `
      SELECT f.hash
      FROM files f
      INNER JOIN bulletin_files bf ON f.hash = bf.file_hash
      INNER JOIN bulletins b ON bf.bulletin_hash = b.hash
      WHERE 1=1${whereExt}
      GROUP BY f.hash
      ${havingClause}
    `

    // Wrap to count the number of distinct file hashes passing the HAVING filter
    const wrappedQuery = `SELECT COUNT(*) AS count FROM (${query})`
    const [result] = await db.select<{ count: number }[]>(wrappedQuery, params)
    return result ? result.count : 0
  },

  // Delete only the "others" bulletin_files references for a given file_hash.
  // Returns { deletedRefs, remainingRefs } — if remainingRefs is 0, caller may clean files + disk.
  async deleteOthersReferences(fileHash: string): Promise<{ deletedRefs: number; remainingRefs: number }> {
    const db = await getDB()
    // Delete bulletin_files rows where the bulletin's address is NOT in accounts
    const delResult = await db.execute(
      `DELETE FROM bulletin_files WHERE file_hash = $1 AND bulletin_hash IN (
        SELECT hash FROM bulletins b WHERE NOT EXISTS (SELECT 1 FROM accounts a WHERE a.address = b.address)
      )`,
      [fileHash]
    )
    // Count remaining references
    const remaining = await db.select<{ c: number }[]>(
      'SELECT COUNT(*) AS c FROM bulletin_files WHERE file_hash = $1',
      [fileHash]
    )
    return {
      deletedRefs: delResult.rowsAffected || 0,
      remainingRefs: remaining[0]?.c || 0
    }
  }
}
