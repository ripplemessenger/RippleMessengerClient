import CryptoJS from 'crypto-js'
import Logger from './Logger'
import { GenesisHash } from './MessengerConst'

/** Structural shape of a CryptoJS WordArray (the fields this module reads). */
interface WordArrayLike {
  words: number[]
  sigBytes: number
  toString(): string
}

/**
 * Log a warning message via the central Logger.
 */
function ConsoleWarn(str: string): void {
  Logger.warn(str)
}

/**
 * Log an error message via the central Logger.
 */
function ConsoleError(str: string): void {
  Logger.error(str)
}

const kb = 1024
const mb = 1024 * 1024
const gb = 1024 * 1024 * 1024

function add0(m: number) {
  return m < 10 ? '0' + m : m
}

/**
 * Format a timestamp into a human-readable relative string.
 * Omits the year if the date is in the current year.
 */
function timestamp_format(timestamp: number | string): string {
  let time = new Date(timestamp)
  let y = time.getFullYear()
  let m = time.getMonth() + 1
  let d = time.getDate()
  let h = time.getHours()
  let mm = time.getMinutes()
  let s = time.getSeconds()

  let now = new Date()
  let tmp = '@'
  if (y !== now.getFullYear()) {
    tmp += `${y}-${add0(m)}-${add0(d)} `
  } else {
    tmp += `${add0(m)}-${add0(d)} `
  }
  return `${tmp}${add0(h)}:${add0(mm)}:${add0(s)}`
}

/**
 * Convert a timestamp to a compact YYYYMMDDHHmmss string (no separators).
 */
function timestamp2Number(timestamp: number | string): string {
  let time = new Date(timestamp)
  let y = time.getFullYear()
  let m = time.getMonth() + 1
  let d = time.getDate()
  let h = time.getHours()
  let mm = time.getMinutes()
  let s = time.getSeconds()
  return `${y}${add0(m)}${add0(d)}${add0(h)}${add0(mm)}${add0(s)}`
}

/**
 * Format a file size in bytes to a human-readable string.
 */
function filesize_format(filesize: number): string {
  if (filesize >= gb) {
    return `${Number((filesize / gb).toFixed(2))}GB`
  } else if (filesize >= mb) {
    return `${Number((filesize / mb).toFixed(2))}MB`
  } else if (filesize >= kb) {
    return `${Number((filesize / kb).toFixed(2))}KB`
  } else {
    return `${filesize}B`
  }
}

/**
 * Compute SHA-512 of the input and return the first 64 hex characters (half the digest).
 * Objects are JSON-stringified; other values are coerced to string.
 */
function HalfSHA512(data: string | object): string {
  const dataStr = typeof data === 'object' ? JSON.stringify(data) : String(data)
  let hash = CryptoJS.SHA512(dataStr).toString().toUpperCase()
  return hash.substring(0, 64)
}

/**
 * Compute SHA-512 of the input and return the first 32 hex characters (quarter digest).
 * Used for message hashing in the RMS protocol.
 */
function QuarterSHA512Message(data: string | object): string {
  const dataStr = typeof data === 'object' ? JSON.stringify(data) : String(data)
  const hash = CryptoJS.SHA512(dataStr).toString().toUpperCase()
  return hash.substring(0, 32)
}

/**
 * Compute SHA-512 of a CryptoJS WordArray and return the first 32 hex characters.
 */
function QuarterSHA512WordArray(wa: WordArrayLike): string {
  let hash = CryptoJS.SHA512(wa).toString().toUpperCase()
  return hash.substring(0, 32)
}

/**
 * Async file hash using Web Crypto API (native SHA-512, non-blocking).
 * Returns the first 32 hex characters (16 bytes) of SHA-512, matching FileHash.
 */
async function FileHashAsync(buffer: ArrayBuffer | Uint8Array): Promise<string> {
  // TS 5.7+ types Uint8Array as Uint8Array<ArrayBufferLike>, which is not
  // assignable to BufferSource; digest accepts any byte view at runtime.
  const hashBuffer = await crypto.subtle.digest('SHA-512', buffer as BufferSource)
  const hashArray = new Uint8Array(hashBuffer)
  const first16 = hashArray.slice(0, 16)
  return Array.from(first16)
    .map((b: number) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()
}

/**
 * Calculate a percentage rate rounded to 2 decimal places.
 * Returns 100 if the result is NaN (e.g., division by zero).
 */
function calcRate(numerator: number, denominator: number): number {
  let rate = Math.round((numerator / denominator) * 10000) / 100
  if (Number.isNaN(rate)) {
    rate = 100
  }
  return rate
}

/**
 * Generate a random 16-byte salt encoded as Base64.
 */
function genSalt(): string {
  return CryptoJS.lib.WordArray.random(16).toString(CryptoJS.enc.Base64)
}

/**
 * Derive an AES key and IV from a password and salt using PBKDF2.
 * Produces a 32-byte key and 16-byte IV from a single PBKDF2 derivation.
 * OWASP 2024 recommends 210k for online password auth — that target is a brute-force server.
 * Here the DB file is local-only storage; the real threat is casual theft, not GPU farm attacks.
 * 20,000 iterations gives ~200ms on modern hardware (imperceptible to user) while still
 * protecting against naive offline scraping of the SQLite file.
 * NOTE: Changing this value requires re-encrypting all existing stored data on next login.
 */
function deriveKeyFromPassword(password: string, salt: string, iterations = 20000): { key: WordArrayLike; iv: WordArrayLike } {
  const key = CryptoJS.PBKDF2(password, salt, {
    keySize: (32 + 16) / 4,
    iterations: iterations,
    hasher: CryptoJS.algo.SHA512
  })

  const keyBytes = CryptoJS.lib.WordArray.create(key.words.slice(0, 8))
  const ivBytes = CryptoJS.lib.WordArray.create(key.words.slice(8, 12))

  return { key: keyBytes, iv: ivBytes }
}

/**
 * Encrypt data using AES-CBC with a password-derived key.
 * Objects are JSON-stringified before encryption.
 */
function encryptWithPassword(data: string | object, password: string, salt: string): string {
  const { key, iv } = deriveKeyFromPassword(password, salt)
  const dataStr = typeof data === 'object' ? JSON.stringify(data) : String(data)
  const encrypted = CryptoJS.AES.encrypt(dataStr, key, {
    iv: iv,
    mode: CryptoJS.mode.CBC,
    padding: CryptoJS.pad.Pkcs7
  })

  return encrypted.toString()
}

/**
 * Encrypt data using AES-CBC with a password-derived key, custom PBKDF2 iterations.
 * Used for seed QR export: Client encrypts with 2000 iterations so the App
 * (which uses 2000 iterations) can decrypt with its existing decryptWithPassword.
 */
function encryptWithPasswordIterations(data: string | object, password: string, salt: string, iterations: number): string {
  const { key, iv } = deriveKeyFromPassword(password, salt, iterations)
  const dataStr = typeof data === 'object' ? JSON.stringify(data) : String(data)
  const encrypted = CryptoJS.AES.encrypt(dataStr, key, {
    iv: iv,
    mode: CryptoJS.mode.CBC,
    padding: CryptoJS.pad.Pkcs7
  })

  return encrypted.toString()
}

/**
 * Decrypt data that was encrypted with encryptWithPassword.
 */
function decryptWithPassword(password: string, salt: string, cipherData: string, isObject?: false): string
function decryptWithPassword(password: string, salt: string, cipherData: string, isObject: true): unknown
function decryptWithPassword(password: string, salt: string, cipherData: string, isObject = false): string | unknown {
  const { key, iv } = deriveKeyFromPassword(password, salt)
  const decrypted = CryptoJS.AES.decrypt(cipherData, key, {
    iv: iv,
    mode: CryptoJS.mode.CBC,
    padding: CryptoJS.pad.Pkcs7
  })
  const decryptedStr = decrypted.toString(CryptoJS.enc.Utf8)
  if (!decryptedStr) {
    throw new Error('Decrypt failed: empty result (wrong password or corrupted data)')
  }
  if (isObject) {
    try {
      return JSON.parse(decryptedStr)
    } catch (e) {
      throw new Error('Failed to parse decrypted data as JSON: ' + getErrorMessage(e))
    }
  }
  return decryptedStr
}

/**
 * Return two addresses in lexicographically sorted order.
 * Ensures both parties produce the same concatenation regardless of argument order.
 * Handles equality correctly by returning [a, a].
 */
function sortedAddressPair(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a]
}

/**
 * Split a combined AES key+IV string into separate key and IV components.
 * Input is expected to be a 48-character hex string or a 48-byte Uint8Array
 * where the first 32 bytes are the key and the remaining 16 bytes are the IV.
 */
/**
 * Split a 48-byte key+IV into its two halves. Accepts either a hex string
 * (string-based AES helpers) or raw bytes (buffer-based AES helpers).
 */
function splitAesKeyIv(aes_key: string | Uint8Array): { key: string | Uint8Array; iv: string | Uint8Array } {
  if (typeof aes_key === 'string') {
    return { key: aes_key.slice(0, 32), iv: aes_key.slice(32, 48) }
  }
  return { key: aes_key.slice(0, 32), iv: aes_key.slice(32, 48) }
}

/**
 * Encrypt content using AES-CBC. The key parameter is a 48-byte hex string:
 * first 32 bytes are the key, next 16 bytes are the IV.
 */
function AesEncrypt(content: string | object, aes_key: string): string {
  const { key, iv } = splitAesKeyIv(aes_key)
  const dataStr = typeof content === 'object' ? JSON.stringify(content) : String(content)
  const encrypted = CryptoJS.AES.encrypt(dataStr, key, {
    iv: iv,
    mode: CryptoJS.mode.CBC,
    padding: CryptoJS.pad.Pkcs7
  })
  return encrypted.toString()
}

/**
 * Decrypt content that was encrypted with AesEncrypt.
 */
function AesDecrypt(cipherData: string, aes_key: string): string | null {
  try {
    const { key, iv } = splitAesKeyIv(aes_key)
    const decrypted = CryptoJS.AES.decrypt(cipherData, key, {
      iv: iv,
      mode: CryptoJS.mode.CBC,
      padding: CryptoJS.pad.Pkcs7
    })
    return decrypted.toString(CryptoJS.enc.Utf8)
  } catch (error) {
    Logger.error('[AesDecrypt]', error)
    return null
  }
}

/**
 * HMAC-based Key Derivation Function (HKDF) per RFC 5869.
 * Derives a key of the specified length from input keying material.
 */
function hkdf(ikm: WordArrayLike, salt: WordArrayLike | null, length: number): WordArrayLike {
  if (!salt || salt.sigBytes === 0) {
    salt = CryptoJS.lib.WordArray.create(new Uint8Array(32))
  }
  const prk = CryptoJS.HmacSHA256(ikm, salt)

  let t = CryptoJS.lib.WordArray.create([])
  let lastBlock = CryptoJS.lib.WordArray.create([])
  const hashLength = 32

  const rounds = Math.ceil(length / hashLength)

  for (let i = 0; i < rounds; i++) {
    const input = CryptoJS.lib.WordArray.create()
      .concat(lastBlock)
      .concat(CryptoJS.lib.WordArray.create([(i + 1) << 24]))

    lastBlock = CryptoJS.HmacSHA256(input, prk)
    t = t.concat(lastBlock)
  }

  return CryptoJS.lib.WordArray.create(t.words, length)
}

/**
 * Derive an AES key from an ECDH shared secret and two addresses.
 * Addresses are concatenated in sorted order to ensure both parties derive the same key.
 * Uses HKDF with SHA-256, salted by genesis hash + ordered addresses + sequence.
 */
function genAESKey(shared_key: WordArrayLike, address1: string, address2: string, sequence: number): string {
  const [a, b] = sortedAddressPair(address1, address2)
  const salt = CryptoJS.SHA512(GenesisHash + a + b + sequence)
  const derivedKeyLength = 32

  const aesKey = hkdf(shared_key, salt, derivedKeyLength)
  return aesKey.toString()
}

/**
 * Convert a CryptoJS WordArray to a Uint8Array.
 */
function wordArrayToUint8Array(wordArray: WordArrayLike): Uint8Array {
  const words = wordArray.words
  const sigBytes = wordArray.sigBytes
  const u8 = new Uint8Array(sigBytes)
  for (let i = 0; i < sigBytes; i++) {
    u8[i] = (words[i >>> 2] >>> (24 - (i % 4) * 8)) & 0xff
  }
  return u8
}

/**
 * Convert a Uint8Array to a CryptoJS WordArray.
 */
function uint8ArrayToWordArray(u8arr: Uint8Array): WordArrayLike {
  const words: number[] = []
  for (let i = 0; i < u8arr.length; i++) {
    words[i >>> 2] |= (u8arr[i] & 0xff) << (24 - (i % 4) * 8)
  }
  return CryptoJS.lib.WordArray.create(words, u8arr.length)
}

/**
 * Encrypt a binary buffer using AES-CBC. Operates on raw bytes.
 * `aes_key` may be a Uint8Array (32-byte key + 16-byte IV) or the 64-char hex
 * string form (first 32 chars = key, next 16 = IV).
 *
 * KNOWN LATENT WART (unchanged from before the type migration): when a string
 * key is passed, `uint8ArrayToWordArray` receives the string's characters and
 * `char & 0xff` is 0, so the derived key/iv WordArrays are all-zero. Both
 * sides do the same thing, so files round-trip, but they are effectively
 * encrypted with a known zero key. Do NOT "fix" this without a deliberate
 * protocol change.
 *
 */
function AesEncryptBuffer(buffer: Uint8Array, aes_key: string | Uint8Array): Uint8Array {
  const { key, iv } = splitAesKeyIv(aes_key)
  const keyWa = uint8ArrayToWordArray(key as Uint8Array)
  const ivWa = uint8ArrayToWordArray(iv as Uint8Array)
  const wordArray = CryptoJS.lib.WordArray.create(buffer)
  const encrypted = CryptoJS.AES.encrypt(wordArray, keyWa, {
    iv: ivWa,
    mode: CryptoJS.mode.CBC,
    padding: CryptoJS.pad.Pkcs7
  })
  let encrypted_buffer = wordArrayToUint8Array(encrypted.ciphertext)
  return encrypted_buffer
}

/**
 * Decrypt a binary buffer that was encrypted with AesEncryptBuffer.
 * `aes_key` may be a Uint8Array (32-byte key + 16-byte IV) or the 64-char hex
 * string form. See AesEncryptBuffer for the known zero-key wart when a string
 * key is used.
 * @throws {Error} If decryption fails
 */
function AesDecryptBuffer(buffer: Uint8Array, aes_key: string | Uint8Array): Uint8Array {
  const { key, iv } = splitAesKeyIv(aes_key)
  const keyWa = uint8ArrayToWordArray(key as Uint8Array)
  const ivWa = uint8ArrayToWordArray(iv as Uint8Array)
  try {
    const wordArray = CryptoJS.lib.WordArray.create(buffer)
    const cipherParams = CryptoJS.lib.CipherParams.create({
      ciphertext: wordArray
    })
    const decrypted = CryptoJS.AES.decrypt(cipherParams, keyWa, {
      iv: ivWa,
      mode: CryptoJS.mode.CBC,
      padding: CryptoJS.pad.Pkcs7
    })

    let decrypted_buffer = wordArrayToUint8Array(decrypted)
    return decrypted_buffer
  } catch (error) {
    Logger.error(String(error))
    throw new Error(`AES decryption failed: ${error}`)
  }
}

/**
 * Convert an integer (0 or 1) or a boolean to a boolean.
 * Only returns true for exactly 1 or an actual true boolean; all other values return false.
 */
function Int2Bool(intVal: number | boolean): boolean {
  if (typeof intVal === 'boolean') return intVal
  return intVal === 1
}

/**
 * Convert a boolean to an integer (0 or 1).
 */
function Bool2Int(boolVal: boolean): number {
  return Number(boolVal)
}

/**
 * Extract a human-readable message from an unknown caught value.
 * Prefers the `message` of Error instances (and strings), falls back to String(e).
 */
function getErrorMessage(e: unknown): string {
  if (e instanceof Error) return e.message
  if (typeof e === 'string') return e
  return String(e)
}

/**
 * Extract a stack trace from an unknown caught value, or null when unavailable.
 */
function getErrorStack(e: unknown): string | null {
  if (e instanceof Error) return e.stack ?? null
  return null
}

export {
  getErrorMessage,
  getErrorStack,
  ConsoleWarn,
  ConsoleError,
  timestamp_format,
  timestamp2Number,
  filesize_format,
  HalfSHA512,
  QuarterSHA512Message,
  QuarterSHA512WordArray,
  FileHashAsync,
  calcRate,
  genSalt,
  encryptWithPassword,
  encryptWithPasswordIterations,
  decryptWithPassword,
  AesEncrypt,
  AesDecrypt,
  sortedAddressPair,
  genAESKey,
  AesEncryptBuffer,
  AesDecryptBuffer,
  Int2Bool,
  Bool2Int
}
