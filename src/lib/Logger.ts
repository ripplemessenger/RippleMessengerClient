import { debug as tDebug, info as tInfo, warn as tWarn, error as tError } from '@tauri-apps/plugin-log'

const isDev = import.meta.env.DEV

/**
 * Format a log message with optional JSON-serialized arguments.
 */
function format(msg: string, ...args: unknown[]): string {
  if (args.length === 0) return msg
  return msg + ' ' + args.map((a: unknown) => JSON.stringify(a, null, 2)).join(' ')
}

/** A printf-style log method: message plus any values to serialise as JSON. */
type LogFn = (msg: string, ...args: unknown[]) => void

/**
 * Logger proxy that routes to console in dev mode and Tauri log plugin in production.
 */
const Logger = {
  /** Log a debug-level message. */
  debug: ((msg: string, ...args: unknown[]) => {
    if (isDev) return console.debug(format(msg, ...args))
    tDebug(format(msg, ...args))
  }) as LogFn,

  /** Log an info-level message. */
  info: ((msg: string, ...args: unknown[]) => {
    if (isDev) return console.info(format(msg, ...args))
    tInfo(format(msg, ...args))
  }) as LogFn,

  /** Log a warning-level message. */
  warn: ((msg: string, ...args: unknown[]) => {
    if (isDev) return console.warn(format(msg, ...args))
    tWarn(format(msg, ...args))
  }) as LogFn,

  /** Log an error-level message. */
  error: ((msg: string, ...args: unknown[]) => {
    if (isDev) return console.error(format(msg, ...args))
    tError(format(msg, ...args))
  }) as LogFn
}

export default Logger
