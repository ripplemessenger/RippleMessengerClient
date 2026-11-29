import Ajv, { type ValidateFunction } from 'ajv'
import Logger from './Logger'
import {
  AvatarListSchema,
  AvatarRequestSchema,
  ReplyBulletinListSchema,
  BulletinRequestSchema,
  BulletinSchema,
  TagBulletinListSchema,
  DeclareSchema,
  ECDHHandshakeSchema,
  FileRequestSchema,
  GroupSyncSchema,
  GroupListSchema,
  GroupMessageListSchema,
  GroupMessageSchema,
  GroupMessageSyncSchema,
  MessageObjectBulletinSchema,
  MessageObjectGroupChatFileSchema,
  MessageObjectPrivateChatFileSchema,
  PrivateMessageSchema,
  PrivateMessageSyncSchema,
  RandomBulletinListSchema,
  ServerAddressListSchema
} from '@ripplemessenger/protocol/schema'

const ajv = new Ajv({ allErrors: true })

/**
 * Parse a JSON string, returning the parsed object or false on failure.
 */
function deriveJson(str: string): Record<string, unknown> | false {
  try {
    return JSON.parse(str) as Record<string, unknown>
  } catch {
    Logger.debug('not a json')
    return false
  }
}

const schemaMap = {
  DeclareSchema,
  AvatarRequestSchema,
  AvatarListSchema,
  FileRequestSchema,
  BulletinSchema,
  BulletinRequestSchema,
  ServerAddressListSchema,
  ReplyBulletinListSchema,
  TagBulletinListSchema,
  RandomBulletinListSchema,
  ECDHHandshakeSchema,
  PrivateMessageSchema,
  PrivateMessageSyncSchema,
  GroupSyncSchema,
  GroupMessageSyncSchema,
  GroupListSchema,
  GroupMessageSchema,
  GroupMessageListSchema
}

const compiled: Record<string, ValidateFunction> = Object.fromEntries(
  Object.entries(schemaMap).map(([name, schema]) => [name, ajv.compile(schema)])
)

/**
 * Internal validator delegate. Runs the named compiled AJV schema against a JSON object.
 */
function validate(name: string, json: unknown): boolean {
  try {
    if (compiled[name](json)) return true
    Logger.warn(`${name} invalid`)
    return false
  } catch {
    return false
  }
}

function checkDeclareSchema(json: unknown): boolean {
  return validate('DeclareSchema', json)
}

function checkAvatarRequestSchema(json: unknown): boolean {
  return validate('AvatarRequestSchema', json)
}

function checkAvatarListSchema(json: unknown): boolean {
  return validate('AvatarListSchema', json)
}

function checkFileRequestSchema(json: unknown): boolean {
  return validate('FileRequestSchema', json)
}

function checkBulletinSchema(json: unknown): boolean {
  return validate('BulletinSchema', json)
}

function checkBulletinRequestSchema(json: unknown): boolean {
  return validate('BulletinRequestSchema', json)
}

function checkServerAddressListSchema(json: unknown): boolean {
  return validate('ServerAddressListSchema', json)
}

function checkReplyBulletinListSchema(json: unknown): boolean {
  return validate('ReplyBulletinListSchema', json)
}

function checkTagBulletinListSchema(json: unknown): boolean {
  return validate('TagBulletinListSchema', json)
}

function checkRandomBulletinListSchema(json: unknown): boolean {
  return validate('RandomBulletinListSchema', json)
}

// Chat Handshake
function checkECDHHandshakeSchema(json: unknown): boolean {
  return validate('ECDHHandshakeSchema', json)
}

// Private
function checkPrivateMessageSchema(json: unknown): boolean {
  return validate('PrivateMessageSchema', json)
}

function checkPrivateMessageSyncSchema(json: unknown): boolean {
  return validate('PrivateMessageSyncSchema', json)
}

// Group
function checkGroupSyncSchema(json: unknown): boolean {
  return validate('GroupSyncSchema', json)
}

function checkGroupMessageSyncSchema(json: unknown): boolean {
  return validate('GroupMessageSyncSchema', json)
}

function checkGroupListSchema(json: unknown): boolean {
  return validate('GroupListSchema', json)
}

function checkGroupMessageSchema(json: unknown): boolean {
  return validate('GroupMessageSchema', json)
}

function checkGroupMessageListSchema(json: unknown): boolean {
  return validate('GroupMessageListSchema', json)
}

const vMessageObjectBulletinSchema = ajv.compile(MessageObjectBulletinSchema)
const vMessageObjectPrivateChatFileSchema = ajv.compile(MessageObjectPrivateChatFileSchema)
const vMessageObjectGroupChatFileSchema = ajv.compile(MessageObjectGroupChatFileSchema)

/**
 * Validate an incoming message object against the union of Bulletin, PrivateChatFile, and GroupChatFile schemas.
 * Returns true if the object matches any one of them.
 */
function checkMessageObjectSchema(json: unknown): boolean {
  try {
    // Non-object values (numbers, booleans, strings, arrays) are plain text messages,
    // not MessageObjects — skip validation silently.
    if (typeof json !== 'object' || json === null || Array.isArray(json)) {
      return false
    }
    if (
      vMessageObjectBulletinSchema(json) ||
      vMessageObjectPrivateChatFileSchema(json) ||
      vMessageObjectGroupChatFileSchema(json)
    ) {
      Logger.debug('MessageObject schema ok')
      return true
    } else {
      Logger.warn('MessageObject schema invalid', JSON.stringify(json))
      return false
    }
  } catch {
    return false
  }
}

export {
  deriveJson,
  checkDeclareSchema,
  checkAvatarRequestSchema,
  checkAvatarListSchema,
  checkFileRequestSchema,
  checkBulletinRequestSchema,
  checkBulletinSchema,
  // checkBulletinAddressRequestSchema,
  checkServerAddressListSchema,
  // checkReplyBulletinRequestSchema,
  checkReplyBulletinListSchema,
  // checkTagBulletinRequestSchema,
  checkTagBulletinListSchema,
  checkRandomBulletinListSchema,
  checkECDHHandshakeSchema,

  // private chat
  checkPrivateMessageSchema,
  checkPrivateMessageSyncSchema,

  // group chat
  checkGroupSyncSchema,
  checkGroupListSchema,
  checkGroupMessageSyncSchema,
  checkGroupMessageSchema,
  checkGroupMessageListSchema,
  checkMessageObjectSchema
}
