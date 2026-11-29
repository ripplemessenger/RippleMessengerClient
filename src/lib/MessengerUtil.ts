import CryptoJS from 'crypto-js'
import { Buffer } from 'buffer'
import * as rippleKeyPairs from 'ripple-keypairs'
import Logger from './Logger'
import { Epoch } from './MessengerConst'
import {
  ConsoleWarn,
  HalfSHA512,
  Int2Bool,
  QuarterSHA512Message,
  QuarterSHA512WordArray,
  sortedAddressPair,
  getErrorMessage
} from './AppUtil'
import { NonceMax } from './AppConst'
import type { BulletinFileEntry, BulletinQuoteRef, BulletinRow, ChatMessageRow } from '../store/rootState'

/**
 * Raw bulletin row as returned by SQLite: `json` is the raw JSON string at the
 * boundary (parsed in place by safeJsonParseMsg / bulletin2Display), `is_marked`
 * is an SQLite integer, and `tag` / `file` / `quote` do not exist as columns —
 * they are added by the display transform.
 */
export interface BulletinRawRow {
  hash: string
  address: string
  sequence: number
  content: string
  json: any
  signed_at: number
  pre_hash?: string
  next_hash?: string | null
  is_marked: number | boolean
  marked_at?: number
  tag?: string[]
  file?: BulletinFileEntry[]
  quote?: BulletinQuoteRef[]
}

/**
 * Raw group/private message row as returned by SQLite: `json` stays a string at
 * the boundary (parsed in place by safeJsonParseMsg / parseMessageCommon), the
 * *_at / is_* columns are SQLite integers and are converted to booleans in place,
 * and `sour`/`dest`/`address`/`group_hash` come from the table the row was read
 * from (private_messages vs group_messages).
 */
export interface RawMessageRow {
  hash: string
  sequence: number
  json: string | Record<string, unknown>
  content: any
  signed_at: number
  pre_hash?: string
  is_confirmed: number | boolean
  is_marked: number | boolean
  is_readed: number | boolean
  is_object: number | boolean
  object_type: number
  marked_at?: number
  address?: string
  sour?: string
  dest?: string
  group_hash?: string
}

const ADDRESS_PREFIX_LENGTH = 7
const ADDRESS_SUFFIX_LENGTH = 5
const HASH_PREFIX_LENGTH = 6

/**
 * Look up a display name for an address from the map.
 * Falls back to a truncated address if no name is registered.
 */
function AddressToName(address_map: Record<string, string>, address: string) {
  if (!address) {
    return 'not a address'
  }
  if (address_map[address] != null) {
    return address_map[address]
  } else {
    return `${address.substring(0, ADDRESS_PREFIX_LENGTH)}...${address.substring(address.length - ADDRESS_SUFFIX_LENGTH)}`
  }
}

/**
 * Compute the file hash (Quarter SHA-512) of a binary buffer.
 */
function FileHash(buffer: Uint8Array) {
  const wordArray = CryptoJS.lib.WordArray.create(buffer)
  const hash = QuarterSHA512WordArray(wordArray)
  return hash
}

/**
 * Compute the encrypted hash for a private file.
 * Uses sorted address concatenation to ensure both parties get the same result.
 */
function PrivateFileEHash(address1: string, address2: string, hash: string) {
  const [a, b] = sortedAddressPair(address1, address2)
  const ehash = QuarterSHA512Message(a + b + hash)
  return ehash
}

/**
 * Compute the encrypted hash for a group file.
 */
function GroupFileEHash(group_hash: string, file_hash: string) {
  const ehash = QuarterSHA512Message(group_hash + file_hash)
  return ehash
}

/**
 * Calculate the DH (Diffie-Hellman) sequence number for a private message.
 * Used to partition messages into time-based buckets for sync efficiency.
 */
function DHSequence(partition: number, timestamp: number, address1: string, address2: string) {
  const [a, b] = sortedAddressPair(address1, address2)
  let tmpInt = parseInt(HalfSHA512(a + b).substring(0, HASH_PREFIX_LENGTH), 16)
  let cursor = (tmpInt % partition) * 1000
  // String() preserves the original parseInt(number) coercion exactly while
  // making the intended truncation explicit to the type checker.
  let seq = parseInt(String((timestamp - (Epoch + cursor)) / (partition * 1000)))
  return seq
}

/**
 * Sign a message string using the Ripple keypairs library with a private key.
 */
function Sign(msg: string, sk: string) {
  let sig = rippleKeyPairs.sign(msg, sk)
  return sig
}

/**
 * Verify the digital signature of a JSON message object.
 * Creates a shallow copy, removes Signature, hashes, and verifies against PublicKey.
 * Does not mutate the input object.
 */
function VerifyJsonSignature(json: unknown): boolean {
  if (typeof json !== 'object' || json === null) return false
  const record = json as Record<string, unknown>
  const sig = record['Signature']
  const publicKey = record.PublicKey
  const copy = Object.assign({}, record)
  delete copy['Signature']
  const json_hash = QuarterSHA512Message(copy)
  if (typeof sig === 'string' && typeof publicKey === 'string' && rippleKeyPairs.verify(json_hash, sig, publicKey)) {
    return true
  }
  ConsoleWarn('signature invalid...')
  Logger.debug('[VerifyJsonSignature] invalid signature', record)
  return false
}

/**
 * Convert a Uint32 number to a 4-byte Buffer.
 */
function Uint32ToBuffer(num: number, isBigEndian = true): Buffer | false {
  if (num < 0 || num > NonceMax) {
    return false
  }
  const buf = Buffer.alloc(4)
  if (isBigEndian) {
    buf.writeUInt32BE(num, 0)
  } else {
    buf.writeUInt32LE(num, 0)
  }
  return buf
}

/**
 * Read the first 4 bytes of an ArrayBuffer as a Uint32.
 */
function ArrayBufferToUint32(arrayBuffer: ArrayBuffer, isBigEndian = true): number {
  const buf = Buffer.from(arrayBuffer)
  return isBigEndian ? buf.readUInt32BE(0) : buf.readUInt32LE(0)
}

/**
 * Generate a random integer in the inclusive range [min, max].
 * Uses crypto.getRandomValues() instead of Math.random().
 */
function genRandomInt(min: number, max: number) {
  min = Math.ceil(min)
  max = Math.floor(max)
  const range = max - min + 1
  const array = new Uint32Array(1)
  crypto.getRandomValues(array)
  return min + (array[0] % range)
}

/**
 * Generate a random nonce value in the range [0, NonceMax].
 * Used to identify file transfer chunks.
 */
function genNonce() {
  return genRandomInt(0, NonceMax)
}

/**
 * Calculate the total number of pages for pagination.
 */
function calcTotalPage(total: number | string, page_size: number | string) {
  const t = Number(total)
  const p = Number(page_size)
  if (!Number.isInteger(t) || !Number.isInteger(p) || t < 0 || p <= 0) {
    return 1
  }
  return Math.ceil(t / p)
}

/**
 * Parse a comma-separated tag string, trimming whitespace and filtering empties.
 * Only succeeds if the string ends with a comma (user signal of completion).
 */
function trimEndCommasAndValidate(str: string): string[] | false {
  if (typeof str !== 'string' || str === '') {
    return false
  }
  const endCommaReg = /,+$/
  const resultStr = str.replace(endCommaReg, '')
  const isEndWithComma = endCommaReg.test(str)
  const tmp_tag_list = resultStr.split(',')
  let tag_list: string[] = []
  for (let i = 0; i < tmp_tag_list.length; i++) {
    const tag = tmp_tag_list[i].trim()
    if (tag !== '') {
      tag_list.push(tag)
    }
  }
  return isEndWithComma && tag_list.length > 0 ? tag_list : false
}

/**
 * Get the index of a member in a sorted group member list.
 */
function getMemberIndex(members: string[], member: string) {
  const sortedMembers = [...members]
  sortedMembers.sort()
  const index = sortedMembers.findIndex(m => m === member)
  return index
}

/**
 * Get the member at a given index from a sorted group member list.
 */
function getMemberByIndex(members: string[], index: number): string | undefined {
  const sortedMembers = [...members]
  sortedMembers.sort()
  return sortedMembers[index]
}

/**
 * Safely parse the json field of a message object.
 * Shared helper — returns true on success so callers skip their catch fallbacks.
 */
function safeJsonParseMsg<T extends { json: unknown; hash?: string }>(msg: T): boolean {
  try {
    msg.json = JSON.parse(msg.json as string)
    return true
  } catch (e) {
    Logger.warn('Failed to parse message json:', msg.hash, getErrorMessage(e))
    msg.json = {}
    return false
  }
}

/**
 * Transform a raw bulletin record into a display-ready object.
 * Parses JSON payload and extracts content, tags, files, and quotes.
 */
function bulletin2Display<T extends BulletinRawRow>(bulletin: T): T & BulletinRow {
  if (safeJsonParseMsg(bulletin)) {
    bulletin.content = bulletin.json.Content || ''
    bulletin.tag = bulletin.json.Tag !== undefined ? bulletin.json.Tag : []
    bulletin.file = bulletin.json.File !== undefined ? bulletin.json.File : []
    bulletin.quote = bulletin.json.Quote !== undefined ? bulletin.json.Quote : []
  } else {
    bulletin.content = bulletin.content || ''
    bulletin.tag = bulletin.tag || []
    bulletin.file = bulletin.file || []
    bulletin.quote = bulletin.quote || []
  }
  return {
    ...bulletin,
    content: bulletin.content || '',
    tag: bulletin.tag ?? [],
    file: bulletin.file ?? [],
    quote: bulletin.quote ?? [],
    is_marked: Int2Bool(bulletin.is_marked)
  }
}

/**
 * Transform a raw private or group message record into a display-ready object.
 * Parses JSON payload, converts integer flags to booleans, and parses content if flagged.
 */
function parseMessageCommon<T extends RawMessageRow>(msg: T): T & ChatMessageRow {
  safeJsonParseMsg(msg)
  msg.is_confirmed = Int2Bool(msg.is_confirmed)
  msg.is_marked = Int2Bool(msg.is_marked)
  msg.is_readed = Int2Bool(msg.is_readed)
  msg.is_object = Int2Bool(msg.is_object)
  if (msg.is_object && typeof msg.content === 'string') {
    try {
      msg.content = JSON.parse(msg.content)
    } catch (e) {
      Logger.warn('Failed to parse message content:', msg.hash, (e as Error).message)
    }
  }
  return msg as T & ChatMessageRow
}

/**
 * Transform a raw private message record into a display-ready object.
 */
function privateMessage2Display<T extends RawMessageRow>(msg: T): T & ChatMessageRow {
  return parseMessageCommon(msg)
}

/**
 * Transform a raw group message record into a display-ready object.
 */
function groupMessage2Display<T extends RawMessageRow>(msg: T): T & ChatMessageRow {
  return parseMessageCommon(msg)
}

/**
 * Build the subdirectory path for a file hash. Splits hash into 3-char segments.
 */
function buildFileSubPath(hash: string) {
  return [hash.substring(0, 3), hash.substring(3, 6)]
}

/**
 * Build the full file path segments from base directories and a file hash.
 */
function buildFileFullPath(baseDir: string, fileDir: string, hash: string) {
  const parts = buildFileSubPath(hash)
  return [baseDir, fileDir, ...parts, hash]
}

export {
  AddressToName,
  FileHash,
  PrivateFileEHash,
  GroupFileEHash,
  Sign,
  VerifyJsonSignature,
  DHSequence,
  buildFileSubPath,
  buildFileFullPath,
  Uint32ToBuffer,
  ArrayBufferToUint32,
  genNonce,
  calcTotalPage,
  trimEndCommasAndValidate,
  getMemberIndex,
  getMemberByIndex,
  bulletin2Display,
  privateMessage2Display,
  groupMessage2Display
}
