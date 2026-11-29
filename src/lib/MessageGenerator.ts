import * as rippleKeyPairs from 'ripple-keypairs'
import { QuarterSHA512Message } from './AppUtil'
import { ActionCode, FileRequestType, ObjectType } from './MessengerConst'
import { Sign } from './MessengerUtil'
import type { GroupDeleteObject } from '@ripplemessenger/protocol'

/**
 * A signed protocol payload (loose: JSON Schema is the authority).
 */
/**
 * A signed protocol payload. Fields differ per message type and the JSON Schema
 * is the real authority, so the value type is unknown; callers that know the
 * shape narrow it or read it through their own JSDoc types.
 */
export type SignedJson = Record<string, unknown>

/**
 * Avatar request entry: which address, and the avatar timestamp we hold.
 */
export interface AvatarRequestEntry {
  Address: string
  SignedAt: number
}

/**
 * Pending confirm entry carried in private/group messages.
 */
export interface ConfirmEntry {
  Sequence: number
  Hash: string
  Address?: string
}

let mgInstance: MessageGenerator | null = null

/**
 * Clear the singleton MessageGenerator, zeroing out all cached keys.
 * Call on logout to prevent private key residue in memory.
 */
export function clearMessageGenerator(): void {
  if (mgInstance) {
    mgInstance.Seed = null
    mgInstance.PublicKey = null
    mgInstance.PrivateKey = null
    mgInstance = null
  }
}

/**
 * Initialize a new MessageGenerator from a seed.
 * Derives the public/private keypair using the XRPL ripple-keypairs library.
 */
export function initMessageGenerator(seed: string): MessageGenerator {
  const keypair = rippleKeyPairs.deriveKeypair(seed)
  return new MessageGenerator(seed, keypair.publicKey, keypair.privateKey)
}

/**
 * Get the singleton MessageGenerator, initializing or re-initializing if the seed changed.
 */
export function getMessageGenerator(seed: string): MessageGenerator {
  if (mgInstance === null) {
    mgInstance = initMessageGenerator(seed)
  } else if (mgInstance.Seed !== seed) {
    mgInstance = initMessageGenerator(seed)
  }
  return mgInstance
}

/**
 * Generates signed JSON messages for the RMS WebSocket protocol.
 * All public methods on mgAPI delegate to this class.
 */
class MessageGenerator {
  /**
 * Cleared to null by clearMessageGenerator before the instance is dropped.
 */
  Seed: string | null
  PublicKey: string | null
  PrivateKey: string | null

  constructor(seed: string, public_key: string, private_key: string) {
    this.Seed = seed
    this.PublicKey = public_key
    this.PrivateKey = private_key
  }

  /**
 * Sign a JSON object by hashing it (QuarterSHA512), signing with the private key,
 * and attaching the Signature field. Returns a new object; input is not mutated.
 */
  signJson<T extends SignedJson>(json: T): T & { Signature: string } {
    const json_hash = QuarterSHA512Message(json)
    // clearMessageGenerator() nulls the key only as it drops the instance, so
    // signJson can never observe a null here.
    const sig = Sign(json_hash, this.PrivateKey as string)
    return { ...json, Signature: sig }
  }
}

/**
 * Facade for generating signed RMS protocol messages.
 * Each function takes a seed, derives the keypair, and returns a JSON-stringified signed message.
 */
export const mgAPI = {
  /**
 * Generate a Declare message to authenticate with the server.
 */
  genDeclare(seed: string): string {
    const mg = getMessageGenerator(seed)
    const json: SignedJson = {
      Action: ActionCode.Declare,
      Timestamp: Date.now(),
      PublicKey: mg.PublicKey
    }
    return JSON.stringify(mg.signJson(json))
  },

  /**
 * Generate an avatar request for a list of addresses.
 */
  genAvatarRequest(seed: string, list: AvatarRequestEntry[]): string {
    const mg = getMessageGenerator(seed)
    const json: SignedJson = {
      Action: ActionCode.AvatarRequest,
      List: list,
      Timestamp: Date.now(),
      PublicKey: mg.PublicKey
    }
    return JSON.stringify(mg.signJson(json))
  },

  /**
 * Generate an avatar JSON response (not a WebSocket message).
 */
  genAvatarJson(seed: string, hash: string, size: number, timestamp: number): SignedJson {
    const mg = getMessageGenerator(seed)
    const json: SignedJson = {
      ObjectType: ObjectType.Avatar,
      Hash: hash,
      Size: size,
      Timestamp: timestamp,
      PublicKey: mg.PublicKey
    }
    return mg.signJson(json)
  },

  /**
 * Generate a request for random bulletins.
 */
  genRandomBulletinRequest(seed: string): string {
    const mg = getMessageGenerator(seed)
    const json: SignedJson = {
      Action: ActionCode.RandomBulletinRequest,
      Timestamp: Date.now(),
      PublicKey: mg.PublicKey
    }
    return JSON.stringify(mg.signJson(json))
  },

  /**
 * Generate a request for bulletins containing media files.
 */
  genMediaBulletinRequest(seed: string, limit: number): string {
    const mg = getMessageGenerator(seed)
    const json: SignedJson = {
      Action: ActionCode.MediaBulletinRequest,
      Limit: limit || 20,
      Timestamp: Date.now(),
      PublicKey: mg.PublicKey
    }
    return JSON.stringify(mg.signJson(json))
  },

  /**
 * Generate a request for the bulletin address list (leaderboard).
 */
  genBulletinAddressListRequest(seed: string, page: number): string {
    const mg = getMessageGenerator(seed)
    const json: SignedJson = {
      Action: ActionCode.BulletinAddressListRequest,
      Page: page,
      Timestamp: Date.now(),
      PublicKey: mg.PublicKey
    }
    return JSON.stringify(mg.signJson(json))
  },

  /**
 * Generate a request for bulletins from a specific address and sequence.
 * an XRPL address, not a count)
 */
  genBulletinRequest(seed: string, address: string, sequence: number, to: string): string {
    const mg = getMessageGenerator(seed)
    let json: SignedJson = {
      Action: ActionCode.BulletinRequest,
      Address: address,
      Sequence: sequence,
      To: to,
      Timestamp: Date.now(),
      PublicKey: mg.PublicKey
    }
    json = mg.signJson(json)
    return JSON.stringify(json)
  },

  /**
 * Generate a request for the server address list.
 */
  genServerAddressRequest(seed: string, page: number): string {
    const mg = getMessageGenerator(seed)
    let json: SignedJson = {
      Action: ActionCode.ServerAddressRequest,
      Page: page,
      Timestamp: Date.now(),
      PublicKey: mg.PublicKey
    }
    json = mg.signJson(json)
    return JSON.stringify(json)
  },

  /**
 * Generate a request for replies to a specific bulletin.
 */
  genReplyBulletinRequest(seed: string, hash: string, page: number): string {
    const mg = getMessageGenerator(seed)
    let json: SignedJson = {
      Action: ActionCode.ReplyBulletinRequest,
      Hash: hash,
      Page: page,
      Timestamp: Date.now(),
      PublicKey: mg.PublicKey
    }
    json = mg.signJson(json)
    return JSON.stringify(json)
  },

  /**
 * Generate a request for bulletins matching a tag.
 */
  genTagBulletinRequest(seed: string, tag: string[], page: number): string {
    const mg = getMessageGenerator(seed)
    let json: SignedJson = {
      Action: ActionCode.TagBulletinRequest,
      Tag: tag,
      Page: page,
      Timestamp: Date.now(),
      PublicKey: mg.PublicKey
    }
    json = mg.signJson(json)
    return JSON.stringify(json)
  },

  /**
 * Generate a file download request.
 * the server serves itself (callers legitimately pass 5 args)
 */
  genFileRequest(seed: string, type: number, hash: string, nonce: number, chunk_cursor: number, to?: string): string {
    const mg = getMessageGenerator(seed)
    const json: SignedJson = {
      Action: ActionCode.FileRequest,
      FileType: type,
      To: to,
      Hash: hash,
      Nonce: nonce,
      ChunkCursor: chunk_cursor,
      Timestamp: Date.now(),
      PublicKey: mg.PublicKey
    }
    return JSON.stringify(mg.signJson(json))
  },

  /**
 * Generate a group file download request.
 */
  genGroupFileRequest(seed: string, group_hash: string, hash: string, nonce: number, chunk_cursor: number): string {
    const mg = getMessageGenerator(seed)
    const json: SignedJson = {
      Action: ActionCode.FileRequest,
      FileType: FileRequestType.GroupChatFile,
      GroupHash: group_hash,
      Hash: hash,
      Nonce: nonce,
      ChunkCursor: chunk_cursor,
      Timestamp: Date.now(),
      PublicKey: mg.PublicKey
    }
    return JSON.stringify(mg.signJson(json))
  },

  /**
 * Generate a signed bulletin JSON object (not a WebSocket message string).
 */
  genBulletinJson(
    seed: string,
    sequence: number,
    pre_hash: string,
    tag: string[] | null,
    quote: SignedJson[] | null,
    file: SignedJson[] | null,
    content: string,
    timestamp: number
  ): SignedJson {
    const mg = getMessageGenerator(seed)
    const tmp_json: SignedJson = {
      ObjectType: ObjectType.Bulletin,
      Sequence: sequence,
      PreHash: pre_hash,
      Tag: tag,
      Quote: quote,
      File: file,
      Content: content,
      Timestamp: timestamp,
      PublicKey: mg.PublicKey
    }
    if (tag === null || tag.length === 0) {
      delete tmp_json['Tag']
    }
    if (quote === null || quote.length === 0) {
      delete tmp_json['Quote']
    }
    if (file === null || file.length === 0) {
      delete tmp_json['File']
    }
    return mg.signJson(tmp_json)
  },

  /**
 * Generate a bulletin subscription message.
 */
  genBulletinSubscribe(seed: string, list: SignedJson[]): SignedJson {
    const mg = getMessageGenerator(seed)
    const tmp_json: SignedJson = {
      Action: ActionCode.BulletinSubscribe,
      List: list,
      Timestamp: Date.now(),
      PublicKey: mg.PublicKey
    }
    return mg.signJson(tmp_json)
  },

  // chat
  /**
 * Generate an ECDH handshake message for establishing a private session.
 */
  genECDHHandshake(
    seed: string,
    partition: number,
    sequence: number,
    ecdh_pk: string,
    pair: string,
    address: string,
    timestamp: number
  ): SignedJson {
    const mg = getMessageGenerator(seed)
    const json: SignedJson = {
      ObjectType: ObjectType.ECDH,
      Partition: partition,
      Sequence: sequence,
      Self: ecdh_pk,
      Pair: pair,
      To: address,
      Timestamp: timestamp,
      PublicKey: mg.PublicKey
    }
    return mg.signJson(json)
  },

  /**
 * Generate a private message sync request to exchange sequence numbers.
 */
  genPrivateMessageSync(seed: string, pair_address: string, pair_sequence: number, self_sequence: number): string {
    const mg = getMessageGenerator(seed)
    const json: SignedJson = {
      Action: ActionCode.PrivateMessageSync,
      To: pair_address,
      PairSequence: pair_sequence,
      SelfSequence: self_sequence,
      Timestamp: Date.now(),
      PublicKey: mg.PublicKey
    }
    return JSON.stringify(mg.signJson(json))
  },

  /**
 * Generate a private chat message object (not stringified).
 */
  genPrivateMessage(
    seed: string,
    sequence: number,
    pre_hash: string,
    confirm: ConfirmEntry | null,
    content: string,
    dest_address: string,
    timestamp: number
  ): SignedJson {
    const mg = getMessageGenerator(seed)
    const json: SignedJson = {
      ObjectType: ObjectType.PrivateMessage,
      Sequence: sequence,
      PreHash: pre_hash,
      Confirm: confirm,
      Content: content,
      To: dest_address,
      Timestamp: timestamp,
      PublicKey: mg.PublicKey
    }
    if (confirm === null) {
      delete json['Confirm']
    }
    return mg.signJson(json)
  },

  // Group
  /**
 * Generate a group sync request to fetch all group memberships.
 */
  genGroupSync(seed: string): SignedJson {
    const mg = getMessageGenerator(seed)
    const json: SignedJson = {
      Action: ActionCode.GroupSync,
      Timestamp: Date.now(),
      PublicKey: mg.PublicKey
    }
    return mg.signJson(json)
  },

  /**
 * Generate a group creation message.
 */
  genGroupCreate(seed: string, hash: string, name: string, member: SignedJson[]): SignedJson {
    const mg = getMessageGenerator(seed)
    const json: SignedJson = {
      ObjectType: ObjectType.GroupCreate,
      Hash: hash,
      Name: name,
      Member: member,
      Timestamp: Date.now(),
      PublicKey: mg.PublicKey
    }
    return mg.signJson(json)
  },

  /**
 * Generate a group deletion message.
 */
  genGroupDelete(seed: string, hash: string): GroupDeleteObject {
    const mg = getMessageGenerator(seed)
    // getMessageGenerator never returns a cleared singleton, so PublicKey is non-null
    // (same invariant documented on signJson's PrivateKey).
    const json = {
      ObjectType: ObjectType.GroupDelete,
      Hash: hash,
      Timestamp: Date.now(),
      PublicKey: mg.PublicKey as string
    }
    // signJson attaches the Signature field; the fields above match GroupDeleteObject.
    return mg.signJson(json)
  },

  /**
 * Generate a group message sync request.
 * (messenger.ws.js passes ob_address here; group.js omits it entirely)
 */
  genGroupMessageSync(
    seed: string,
    hash: string,
    address: string,
    sequence: number,
    to?: number | boolean | string
  ): SignedJson {
    const mg = getMessageGenerator(seed)
    const json: SignedJson = {
      Action: ActionCode.GroupMessageSync,
      Hash: hash,
      Address: address,
      Sequence: sequence,
      To: to,
      Timestamp: Date.now(),
      PublicKey: mg.PublicKey
    }
    return mg.signJson(json)
  },

  /**
 * Generate a group chat message object. Content is NOT signed (restored after signing).
 */
  genGroupMessage(
    seed: string,
    group_hash: string,
    sequence: number,
    pre_hash: string,
    confirm: ConfirmEntry | null,
    content: string,
    timestamp: number
  ): SignedJson {
    const mg = getMessageGenerator(seed)
    let tmp: SignedJson = {
      ObjectType: ObjectType.GroupMessage,
      GroupHash: group_hash,
      Sequence: sequence,
      PreHash: pre_hash,
      Confirm: confirm,
      Content: content,
      Timestamp: timestamp,
      PublicKey: mg.PublicKey
    }
    if (confirm === null) {
      delete tmp['Confirm']
    }
    tmp = mg.signJson(tmp)
    tmp.Content = content
    return tmp
  },

  /**
 * Generate a group message list response object (not signed).
 */
  genGroupMessageList(seed: string, group_hash: string, to: string, list: SignedJson[], timestamp: number): SignedJson {
    const mg = getMessageGenerator(seed)
    const tmp: SignedJson = {
      ObjectType: ObjectType.GroupMessageList,
      GroupHash: group_hash,
      To: to,
      List: list,
      Timestamp: timestamp,
      PublicKey: mg.PublicKey
    }
    return tmp
  }
}
