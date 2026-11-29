import { getDB } from './core'

/** A friendship row as stored in the friends table. */
export interface FriendRecord {
  local: string
  remote: string
  updated_at: number
  is_deleted: number
}

export const api = {
  async getMyFriends(address: string): Promise<FriendRecord[]> {
    const dbInstance = await getDB()
    return await dbInstance.select<FriendRecord[]>(
      'SELECT * FROM friends WHERE local = $1 AND is_deleted = 0 ORDER BY updated_at DESC',
      [address]
    )
  },

  async getFriend(local: string, remote: string): Promise<FriendRecord | null> {
    const dbInstance = await getDB()
    const friends = await dbInstance.select<FriendRecord[]>('SELECT * FROM friends WHERE local = $1 AND remote = $2 LIMIT 1', [
      local,
      remote
    ])
    return friends.length > 0 ? friends[0] : null
  },

  async addFriend(local: string, remote: string, timestamp: number) {
    const db = await getDB()
    await db.execute(
      'INSERT INTO friends (local, remote, updated_at, is_deleted) VALUES ($1, $2, $3, 0) ON CONFLICT(local, remote) DO UPDATE SET is_deleted = 0, updated_at = $3',
      [local, remote, timestamp]
    )
  },

  async deleteFriend(local: string, remote: string) {
    const db = await getDB()
    await db.execute('UPDATE friends SET is_deleted = 1, updated_at = $3 WHERE local = $1 AND remote = $2', [
      local,
      remote,
      Date.now()
    ])
  }
}
