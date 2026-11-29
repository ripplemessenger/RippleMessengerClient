/** Default WebSocket server URL (client-side deployment config) */
export const DefaultServer = 'wss://jp.ripplemessenger.com'

// Time constants (milliseconds)
/** Milliseconds in one minute */
export const Minute = 60 * 1000
/** Milliseconds in one hour */
export const Hour = 60 * Minute
/** Milliseconds in one day */
export const Day = 24 * Hour

// Storage directory names
/** Directory name for file attachments */
export const FileDir = 'file'
/** Directory name for avatar images */
export const AvatarDir = 'avatar'
/** Directory name for generated video covers */
export const CoverDir = 'cover'

/** Maximum bulletin cache entries; 0 means no caching */
export const DefaultBulletinCacheSize = 0

/** Maximum concurrent audio speakers in the app */
export const MaxSpeaker = 64

/**
 * Session type enum — distinguishes private chat from group chat.
 * `as const` keeps the literal types (0 / 1) so comparisons narrow properly.
 */
export const SessionType = {
  Private: 0,
  Group: 1
} as const
export type SessionTypeValue = (typeof SessionType)[keyof typeof SessionType]

// Partition constants
/** Default partition window in seconds (90 days) for ECDH key derivation */
export const DefaultPartition = 90 * 24 * 3600

// File transfer limits
/** Maximum nonce value (2^32 - 1) used to identify file transfer sessions */
export const NonceMax = 2 ** 32 - 1
/** File chunk size: 1 MB per WebSocket frame */
export const FileChunkSize = 1024 * 1024
/** Maximum file size: 64 MB */
export const FileMaxSize = 64 * 1024 * 1024
/** Regex matching image file extensions for inline preview */
export const FileImageExtRegex = /^(png|jpe?g|gif|webp)$/i
/** Regex matching video file extensions for feed filtering */
export const FileVideoExtRegex = /^(mp4|webm|mov|m4v)$/i
/** Regex matching audio file extensions for inline playback */
export const FileAudioExtRegex = /^(mp3|ogg|oga|wav|m4a|flac|aac|opus)$/i
/** Executable/script extensions — risky to auto-open, show warning instead */
export const RiskFileExts: string[] = ['exe', 'bat', 'cmd', 'ps1', 'vbs', 'wsf', 'msi', 'scr', 'reg', 'com']

// Bulletin pagination
/** Bulletins returned per page */
export const BulletinPageSize = 20
/** Characters shown in bulletin content previews */
export const BulletinContentPreviewSize = 256

// Message timing and pagination
/** Minimum interval (ms) between outgoing messages to throttle sends */
export const MessageInterval = 1000
/** Messages returned per sync page */
export const MessagePageSize = 50

/** Confirm dialog content type identifiers */
export const ConfirmContentOptions = {
  RemoveAccount: 'RemoveAccount',
  DelContact: 'DelContact',
  DelGroup: 'DelGroup',
  DelServer: 'DelServer',
  DelBulletin: 'DelBulletin',
  DelFile: 'DelFile',
  ClearOrphanedFiles: 'ClearOrphanedFiles',
  CopySeed: 'CopySeed'
} as const
export type ConfirmContentOption = (typeof ConfirmContentOptions)[keyof typeof ConfirmContentOptions]

// UI timing
/** Flash notification duration in milliseconds */
export const FLASH_DURATION_MS = 3000
/** File request time-to-live in milliseconds (120 seconds) */
export const FILE_REQUEST_TTL_MS = 120 * 1000
