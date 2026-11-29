import { getDB } from './core'

/** A stored account entry (accounts table row, no transformation applied). */
export interface AccountRecord {
  address: string
  salt: string
  cipher_data: string
  updated_at: number
}

export const api = {
  async getAllAccounts(): Promise<AccountRecord[]> {
    const dbInstance = await getDB()
    return await dbInstance.select<AccountRecord[]>('SELECT * FROM accounts ORDER BY updated_at DESC')
  },

  async getAccountByAddress(address: string): Promise<AccountRecord | null> {
    const dbInstance = await getDB()
    const accounts = await dbInstance.select<AccountRecord[]>(
      'SELECT * FROM accounts WHERE address = $1 LIMIT 1',
      [address]
    )
    return accounts.length > 0 ? accounts[0] : null
  },

  async addAccount(address: string, salt: string, cipher_data: string, timestamp: number) {
    const db = await getDB()
    await db.execute('INSERT INTO accounts (address, salt, cipher_data, updated_at) VALUES ($1, $2, $3, $4)', [
      address,
      salt,
      cipher_data,
      timestamp
    ])
  },

  async updateAccount(address: string, salt: string, cipher_data: string, timestamp: number) {
    const db = await getDB()
    await db.execute('UPDATE accounts SET salt = $1, cipher_data = $2, updated_at = $3 WHERE address = $4', [
      salt,
      cipher_data,
      timestamp,
      address
    ])
  },

  async deleteAccountByAddress(address: string) {
    const db = await getDB()
    await db.execute('DELETE FROM accounts WHERE address = $1', [address])
  },

  async updateAccountUpdatedAt(address: string, timestamp: number) {
    const db = await getDB()
    await db.execute('UPDATE accounts SET updated_at = $1 WHERE address = $2', [timestamp, address])
  }
}
