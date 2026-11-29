import { Bool2Int, Int2Bool } from '../lib/AppUtil'
import { getDB } from './core'

/** Raw row as stored in avatar_files (json is TEXT, is_saved is 0/1). */
interface RawAvatarRow {
  address: string
  hash: string
  size: number
  signed_at: number
  updated_at: number
  json: string | null
  is_saved: number
}

/** Display-ready avatar record (json parsed, is_saved a boolean). */
export interface AvatarRecord {
  address: string
  hash: string
  size: number
  signed_at: number
  updated_at: number
  json: Record<string, unknown> | null
  is_saved: boolean
}

function toAvatarRecord(row: RawAvatarRow): AvatarRecord {
  return {
    ...row,
    json: row.json !== null ? JSON.parse(row.json) : null,
    is_saved: Int2Bool(row.is_saved)
  }
}

export const api = {
  async getAvatarByAddress(address: string): Promise<AvatarRecord | null> {
    const dbInstance = await getDB()
    const avatars = await dbInstance.select<RawAvatarRow[]>(
      'SELECT * FROM avatar_files WHERE address = $1 LIMIT 1',
      [address]
    )
    if (avatars.length > 0) {
      return toAvatarRecord(avatars[0])
    }
    return null
  },

  async getAvatarByHash(hash: string): Promise<AvatarRecord | null> {
    const dbInstance = await getDB()
    const avatars = await dbInstance.select<RawAvatarRow[]>(
      'SELECT * FROM avatar_files WHERE hash = $1 LIMIT 1',
      [hash]
    )
    if (avatars.length > 0) {
      return toAvatarRecord(avatars[0])
    }
    return null
  },

  async getAvatarOldList(): Promise<AvatarRecord[]> {
    const dbInstance = await getDB()
    const avatars = await dbInstance.select<RawAvatarRow[]>(
      'SELECT * FROM avatar_files ORDER BY updated_at DESC LIMIT 64'
    )
    return avatars.map(toAvatarRecord)
  },

  async addAvatar(
    address: string,
    hash: string,
    size: number,
    signed_at: number,
    updated_at: number,
    json: object | null,
    is_saved: boolean
  ) {
    const db = await getDB()
    if (json !== null) {
      await db.execute(
        'INSERT INTO avatar_files (address, hash, size, signed_at, updated_at, is_saved, json) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [address, hash, size, signed_at, updated_at, Bool2Int(is_saved), JSON.stringify(json)]
      )
    } else {
      await db.execute(
        'INSERT INTO avatar_files (address, hash, size, signed_at, updated_at, is_saved, json) VALUES ($1, $2, $3, $4, $5, $6, NULL)',
        [address, hash, size, signed_at, updated_at, Bool2Int(is_saved)]
      )
    }
  },

  async updateAvatar(
    address: string,
    hash: string,
    size: number,
    signed_at: number,
    updated_at: number,
    json: object | null,
    is_saved: boolean
  ) {
    const db = await getDB()
    await db.execute(
      'UPDATE avatar_files SET hash = $1, size = $2, signed_at = $3, updated_at = $4, json = $5, is_saved = $6 WHERE address = $7',
      [hash, size, signed_at, updated_at, json !== null ? JSON.stringify(json) : null, Bool2Int(is_saved), address]
    )
  },

  async updateAvatarUpdatedAt(address: string, updated_at: number) {
    const db = await getDB()
    await db.execute(
      'UPDATE avatar_files SET updated_at = $1 WHERE address = $2',
      [updated_at, address]
    )
  },

  async updateAvatarIsSaved(address: string, is_saved: boolean, updated_at: number) {
    const db = await getDB()
    await db.execute(
      'UPDATE avatar_files SET is_saved = $1, updated_at = $2 WHERE address = $3',
      [Bool2Int(is_saved), updated_at, address]
    )
  },

  // Management: get total avatar storage size
  async getAvatarStorageSize(): Promise<{ count: number; totalSize: number }> {
    const dbInstance = await getDB()
    const [result] = await dbInstance.select<Array<{ count: number; totalSize: number }>>(
      'SELECT COUNT(address) AS count, COALESCE(SUM(size), 0) AS totalSize FROM avatar_files'
    )
    return result ? { count: result.count, totalSize: result.totalSize } : { count: 0, totalSize: 0 }
  },

  // Management: delete avatar record from DB (NOT disk file)
  async deleteAvatarRecord(address: string) {
    const db = await getDB()
    await db.execute('DELETE FROM avatar_files WHERE address = $1', [address])
  },

  // Management: clear all avatar records from DB
  async clearAllAvatarRecords(): Promise<number> {
    const db = await getDB()
    const [result] = await db.select<Array<{ count: number }>>('SELECT COUNT(address) AS count FROM avatar_files')
    const count = result ? result.count : 0
    await db.execute('DELETE FROM avatar_files')
    return count
  },
}
