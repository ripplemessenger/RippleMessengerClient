import { getDB } from './core'

/** Raw row as stored in the handshakes table (self_json/pair_json are TEXT). */
interface RawHandshakeRow {
  self_address: string
  pair_address: string
  partition: number
  sequence: number
  aes_key: string | null
  private_key: string
  public_key: string
  self_json: string
  pair_json: string | null
}

/** Display-ready handshake record (json fields parsed back to objects). */
export interface Handshake {
  self_address: string
  pair_address: string
  partition: number
  sequence: number
  aes_key: string | null
  private_key: string
  public_key: string
  self_json: Record<string, unknown>
  pair_json: Record<string, unknown> | null
}

export const api = {
  async initHandshakeFromLocal(
    self_address: string,
    pair_address: string,
    partition: number,
    sequence: number,
    private_key: string,
    public_key: string,
    self_json: object
  ) {
    const db = await getDB()
    await db.execute(
      'INSERT INTO handshakes (self_address, pair_address, partition, sequence, private_key, public_key, self_json) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [self_address, pair_address, partition, sequence, private_key, public_key, JSON.stringify(self_json)]
    )
  },

  async initHandshakeFromRemote(
    self_address: string,
    pair_address: string,
    partition: number,
    sequence: number,
    aes_key: string,
    private_key: string,
    public_key: string,
    self_json: object,
    pair_json: object
  ) {
    const db = await getDB()
    await db.execute(
      'INSERT INTO handshakes (self_address, pair_address, partition, sequence, aes_key, private_key, public_key, self_json, pair_json) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
      [self_address, pair_address, partition, sequence, aes_key, private_key, public_key, JSON.stringify(self_json), JSON.stringify(pair_json)]
    )
  },

  async updateHandshake(
    self_address: string,
    pair_address: string,
    partition: number,
    sequence: number,
    aes_key: string,
    self_json: object,
    pair_json: object
  ) {
    const db = await getDB()
    await db.execute(
      'UPDATE handshakes SET aes_key = $1, self_json = $2, pair_json = $3 WHERE self_address = $4 AND pair_address = $5 AND partition = $6 AND sequence = $7',
      [aes_key, JSON.stringify(self_json), JSON.stringify(pair_json), self_address, pair_address, partition, sequence]
    )
  },

  async getHandshake(
    self_address: string,
    pair_address: string,
    partition: number,
    sequence: number
  ): Promise<Handshake | null> {
    const dbInstance = await getDB()
    const handshakes = await dbInstance.select<RawHandshakeRow[]>(
      'SELECT * FROM handshakes WHERE self_address = $1 AND pair_address = $2 AND partition = $3 AND sequence = $4 LIMIT 1',
      [self_address, pair_address, partition, sequence]
    )
    if (handshakes.length > 0) {
      const row = handshakes[0]
      return {
        ...row,
        self_json: JSON.parse(row.self_json),
        pair_json: row.pair_json ? JSON.parse(row.pair_json) : null
      }
    }
    return null
  },
}
