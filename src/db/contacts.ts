import { getDB } from './core'

/** A contact row as stored in the contacts table. */
export interface ContactRecord {
  address: string
  nickname: string
  updated_at: number
}

export const api = {
  async getAllContacts(): Promise<ContactRecord[]> {
    const dbInstance = await getDB()
    return await dbInstance.select<ContactRecord[]>('SELECT * FROM contacts ORDER BY updated_at DESC')
  },

  async getContactByAddress(address: string): Promise<ContactRecord | null> {
    const dbInstance = await getDB()
    const contacts = await dbInstance.select<ContactRecord[]>(
      'SELECT * FROM contacts WHERE address = $1 LIMIT 1',
      [address]
    )
    return contacts.length > 0 ? contacts[0] : null
  },

  async addContact(address: string, nickname: string, timestamp: number): Promise<boolean> {
    const db = await getDB()
    await db.execute(
      'INSERT INTO contacts (address, nickname, updated_at) VALUES ($1, $2, $3)',
      [address, nickname, timestamp]
    )
    return true
  },

  async updateContactNickname(address: string, nickname: string, timestamp: number): Promise<boolean> {
    const db = await getDB()
    await db.execute(
      'UPDATE contacts SET nickname = $1, updated_at = $2 WHERE address = $3',
      [nickname, timestamp, address]
    )
    return true
  },

  async deleteContactByAddress(address: string): Promise<boolean> {
    const db = await getDB()
    await db.execute('DELETE FROM contacts WHERE address = $1', [address])
    return true
  },
}
