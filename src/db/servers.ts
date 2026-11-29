import { Bool2Int, Int2Bool } from '../lib/AppUtil'
import { getDB } from './core'

/** Raw row of the `servers` table (SQLite INTEGER columns come back as numbers). */
interface RawServerRecord {
  url: string
  is_connect: number
  priority: number
  updated_at: number
}

/** A row of the `servers` table as returned to callers (is_connect is a bool). */
export interface ServerRecord {
  url: string
  is_connect: boolean
  priority: number
  updated_at: number
}

function convertRawServer(raw: RawServerRecord): ServerRecord {
  return {
    url: raw.url,
    is_connect: Int2Bool(raw.is_connect),
    priority: raw.priority,
    updated_at: raw.updated_at
  }
}

export const api = {
  async getAllServers(): Promise<ServerRecord[]> {
    const db = await getDB()
    const rows = await db.select<RawServerRecord[]>('SELECT * FROM servers ORDER BY priority DESC, updated_at DESC')
    return rows.map(convertRawServer)
  },

  async getServerByURL(url: string): Promise<ServerRecord | null> {
    const db = await getDB()
    const rows = await db.select<RawServerRecord[]>('SELECT * FROM servers WHERE url = $1 LIMIT 1', [url])
    return rows.length > 0 ? convertRawServer(rows[0]) : null
  },

  async getServerListByPriority(): Promise<ServerRecord[]> {
    const db = await getDB()
    const rows = await db.select<RawServerRecord[]>(
      'SELECT * FROM servers WHERE is_connect = $1 ORDER BY priority DESC',
      [Bool2Int(true)]
    )
    return rows.map(convertRawServer)
  },

  async addServer(url: string, updated_at: number): Promise<void> {
    const db = await getDB()
    await db.execute('INSERT INTO servers (url, updated_at, is_connect, priority) VALUES ($1, $2, $3, $4)', [
      url,
      updated_at,
      Bool2Int(false),
      64
    ])
  },

  async toggleServerConnect(url: string, is_connect: boolean, updated_at?: number): Promise<void> {
    const db = await getDB()
    await db.execute('UPDATE servers SET is_connect = $1, updated_at = $2 WHERE url = $3', [
      Bool2Int(is_connect),
      updated_at || Date.now(),
      url
    ])
  },

  async deleteServer(url: string): Promise<void> {
    const db = await getDB()
    await db.execute('DELETE FROM servers WHERE url = $1', [url])
  },

  async updateServerDefault(url: string): Promise<void> {
    const db = await getDB()
    await db.execute('UPDATE servers SET priority = $1 WHERE url = $2', [64, url])
  },

  /**
   * Re-rank servers by their current priority/updated_at order.
   *
   * Was one UPDATE per server. Now a single statement: the CASE maps each url to
   * its new rank and the WHERE restricts it to those same urls. `$N` is a single
   * parameter slot, so the CASE and the IN list share the same indices and only
   * N values are bound.
   */
  async updateServerPriority(): Promise<void> {
    const db = await getDB()
    const server_list = await db.select<{ url: string }[]>(
      'SELECT url FROM servers ORDER BY priority DESC, updated_at DESC'
    )
    const total = server_list.length
    if (total === 0) return

    const whens: string[] = []
    const params: unknown[] = []
    for (let i = 0; i < total; i++) {
      // Only generated placeholders ($1..$N) and loop-index ranks are
      // concatenated into the query — no user data is interpolated. Server
      // URLs are bound via params.
      whens.push('WHEN $' + (params.length + 1) + ' THEN ' + (total - i))
      params.push(server_list[i].url)
    }
    const inClause = server_list.map((_, i) => '$' + (i + 1)).join(', ')
    await db.execute(
      'UPDATE servers SET priority = CASE url ' + whens.join(' ') + ' END WHERE url IN (' + inClause + ')',
      params
    )
  }
}
