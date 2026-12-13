import { useState, useEffect, useRef } from 'react'
import { useDispatch } from 'react-redux'
import { useTranslation } from 'react-i18next'
import { invoke } from '@tauri-apps/api/core'
import {
  IoColorPaletteOutline,
  IoNotificationsOutline,
  IoNotificationsOffOutline,
  IoInformationCircleOutline
} from 'react-icons/io5'
import { TbAdjustments } from 'react-icons/tb'

import ToggleSwitch from '../../components/ToggleSwitch'
import ProfileSection from './ProfileSection'
import ServerNetworkSection from './ServerNetworkSection'

import { useTheme } from '../../components/ThemeProvider'
import { FLASH_DURATION_MS } from '../../lib/AppConst'
import { getSettingBool, getSettingString } from '../../lib/SettingsUtil'
import { playNotificationSound } from '../../lib/SoundUtil'
import { setFlashNoticeMessage } from '../../store/slices/CommonSlice'

const STORAGE_KEY_CLOSE_TO_TRAY = 'closeToTray'
const STORAGE_KEY_NOTIFICATIONS = 'enableNotifications'
const STORAGE_KEY_MESSAGE_SOUND = 'messageSound'
const STORAGE_KEY_START_MINIMIZED = 'startMinimized'
const STORAGE_KEY_AUTO_DOWNLOAD_FOLLOW = 'autoDownloadFollowFiles'
const STORAGE_KEY_AUTO_DOWNLOAD_PRIVATE = 'autoDownloadPrivateFiles'
const STORAGE_KEY_AUTO_DOWNLOAD_GROUP = 'autoDownloadGroupFiles'
const STORAGE_KEY_SCREENSHOT_HOTKEY = 'screenshotHotkey'

const THEME_OPTIONS: { value: string; key: string; icon: string }[] = [
  { value: 'light', key: 'setting.light', icon: '☀️' },
  { value: 'dark', key: 'setting.dark', icon: '🌙' },
  { value: 'system', key: 'setting.system', icon: '💻' }
]

const SOUND_OPTIONS: { value: string; key?: string; label?: string; icon: string }[] = [
  { value: 'none', key: 'setting.none', icon: '🔇' },
  { value: 'chime', label: 'Chime', icon: '🔔' },
  { value: 'pop', label: 'Pop', icon: '🫧' },
  { value: 'ping', label: 'Ping', icon: '📞' },
  { value: 'bloop', label: 'Bloop', icon: '💬' },
  { value: 'ding', label: 'Ding', icon: '🔔' },
  { value: 'blip', label: 'Blip', icon: '👾' }
]

// Map a physical KeyboardEvent.code to the key name Tauri's global-shortcut parser accepts
const codeToHotkeyKey = (code: string): string | null => {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3)
  if (/^Digit[0-9]$/.test(code)) return code.slice(5)
  if (/^Numpad[0-9]$/.test(code)) return code
  if (/^Numpad(Enter|Add|Subtract|Multiply|Divide|Decimal|Equal)$/.test(code)) return code
  if (/^F([0-9]|1[0-9]|2[0-4])$/.test(code)) return code
  const NAMED = new Set([
    'Backquote', 'Backslash', 'BracketLeft', 'BracketRight', 'Comma', 'Minus', 'Period',
    'Quote', 'Semicolon', 'Slash', 'Equal', 'Space', 'Tab', 'Enter', 'Escape',
    'Backspace', 'Delete', 'Insert', 'Home', 'End', 'PageUp', 'PageDown',
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
    'CapsLock', 'ScrollLock', 'NumLock', 'Pause', 'PrintScreen'
  ])
  return NAMED.has(code) ? code : null
}

export default function TabGeneral() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const { theme, setTheme } = useTheme()

  // Close to tray — defaults to true (current behavior)
  const [closeToTray, setCloseToTray] = useState(() => getSettingBool(STORAGE_KEY_CLOSE_TO_TRAY, true))

  // Desktop notifications — defaults to true
  const [enableNotifications, setEnableNotifications] = useState(() => getSettingBool(STORAGE_KEY_NOTIFICATIONS, true))

  // Message sound — defaults to 'chime'
  const [messageSound, setMessageSound] = useState(() => getSettingString(STORAGE_KEY_MESSAGE_SOUND, 'none'))

  // Start minimized — defaults to false
  const [startMinimized, setStartMinimized] = useState(() => getSettingBool(STORAGE_KEY_START_MINIMIZED, false))

  // Auto-download followed files — defaults to true
  const [autoDownloadFollow, setAutoDownloadFollow] = useState(() =>
    getSettingBool(STORAGE_KEY_AUTO_DOWNLOAD_FOLLOW, true)
  )

  // Auto-download private chat files — defaults to true
  const [autoDownloadPrivate, setAutoDownloadPrivate] = useState(() =>
    getSettingBool(STORAGE_KEY_AUTO_DOWNLOAD_PRIVATE, true)
  )

  // Auto-download group chat files — defaults to true
  const [autoDownloadGroup, setAutoDownloadGroup] = useState(() =>
    getSettingBool(STORAGE_KEY_AUTO_DOWNLOAD_GROUP, true)
  )

  // Screenshot hotkey — defaults to first candidate
  const [screenshotHotkey, setScreenshotHotkey] = useState(() =>
    getSettingString(STORAGE_KEY_SCREENSHOT_HOTKEY, 'Ctrl+Alt+O')
  )
  const [activeHotkey, setActiveHotkey] = useState<string | null>(null)
  const [hotkeyError, setHotkeyError] = useState<string | null>(null)
  const [recordingHotkey, setRecordingHotkey] = useState(false)

  const handleHotkeyChange = async (value: string) => {
    setScreenshotHotkey(value)
    setHotkeyError(null)
    try {
      await invoke('set_screenshot_hotkey', { hotkey: value })
      setActiveHotkey(value)
    } catch (e) {
      setHotkeyError(String(e))
    }
  }

  // One-shot keydown capture, attached directly on button click.
  const recordingCleanupRef = useRef<(() => void) | null>(null)

  const startHotkeyRecording = () => {
    if (recordingCleanupRef.current) return
    setHotkeyError(null)
    setRecordingHotkey(true)
    const teardown = () => {
      window.removeEventListener('keydown', handler, true)
      setRecordingHotkey(false)
      recordingCleanupRef.current = null
    }
    const handler = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      // Escape (no modifiers) cancels recording
      if (e.code === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
        teardown()
        return
      }
      const parts: string[] = []
      if (e.ctrlKey) parts.push('Ctrl')
      if (e.altKey) parts.push('Alt')
      if (e.shiftKey) parts.push('Shift')
      if (e.metaKey) parts.push('Cmd')
      const key = codeToHotkeyKey(e.code)
      if (!key) return // modifier-only or unmappable key: keep waiting
      parts.push(key)
      if (parts.length < 2) return // no modifier required by design (at least modifier + key)
      teardown()
      void handleHotkeyChange(parts.join('+'))
    }
    recordingCleanupRef.current = teardown
    window.addEventListener('keydown', handler, true)
  }

  useEffect(() => () => recordingCleanupRef.current?.(), [])

  // Fetch the currently active hotkey from the backend
  useEffect(() => {
    invoke<string | null>('get_screenshot_hotkey')
      .then((hk) => setActiveHotkey(hk))
      .catch(() => {})
  }, [])

  // Persist close-to-tray preference
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY_CLOSE_TO_TRAY, String(closeToTray))
  }, [closeToTray])

  // Persist notification preference
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY_NOTIFICATIONS, String(enableNotifications))
  }, [enableNotifications])

  // Persist message sound preference
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY_MESSAGE_SOUND, messageSound)
  }, [messageSound])

  // Persist start minimized preference
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY_START_MINIMIZED, String(startMinimized))
  }, [startMinimized])

  // Persist auto-download follow files preference
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY_AUTO_DOWNLOAD_FOLLOW, String(autoDownloadFollow))
  }, [autoDownloadFollow])

  // Persist auto-download private files preference
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY_AUTO_DOWNLOAD_PRIVATE, String(autoDownloadPrivate))
  }, [autoDownloadPrivate])

  // Persist auto-download group files preference
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY_AUTO_DOWNLOAD_GROUP, String(autoDownloadGroup))
  }, [autoDownloadGroup])

  // Persist screenshot hotkey preference
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY_SCREENSHOT_HOTKEY, screenshotHotkey)
  }, [screenshotHotkey])

  const handleThemeChange = (value: string) => {
    setTheme(value)
    dispatch(setFlashNoticeMessage({ message: t('setting.theme_changed', { value }), duration: FLASH_DURATION_MS }))
  }

  const handleMessageSoundChange = (value: string) => {
    setMessageSound(value)
    playNotificationSound(value)
    dispatch(setFlashNoticeMessage({ message: t('setting.sound_changed', { value }), duration: FLASH_DURATION_MS }))
  }

  return (
    <>
      {/* Profile Section */}
      <ProfileSection />

      {/* Theme Section */}
      <div className="w-full max-w-full min-w-0 rounded-xl card p-6 flex flex-col gap-4 mt-4">
        <div className="flex items-center gap-2 mb-2">
          <IoColorPaletteOutline className="text-xl text-primary dark:text-dark-primary" />
          <h3 className="text-lg font-semibold text-text-primary dark:text-dark-text-primary">
            {t('setting.appearance')}
          </h3>
        </div>

        <div className="flex flex-col gap-3">
          <span className="label">{t('setting.theme')}</span>
          <div className="flex gap-3 flex-wrap">
            {THEME_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => handleThemeChange(opt.value)}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg border transition-all ${
                  theme === opt.value
                    ? 'border-primary dark:border-dark-primary bg-primary/10 dark:bg-dark-primary/10 text-text-primary dark:text-dark-text-primary shadow-sm'
                    : 'border-primary/20 dark:border-primary/30 hover:border-primary/40 dark:hover:border-primary/50 text-text-secondary dark:text-dark-text-secondary'
                }`}
              >
                <span className="text-base">{opt.icon}</span>
                <span className="text-sm font-medium">{t(opt.key)}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Behavior Section */}
      <div className="w-full max-w-full min-w-0 rounded-xl card p-6 flex flex-col gap-4 mt-4">
        <div className="flex items-center gap-2 mb-2">
          <TbAdjustments className="text-xl text-primary dark:text-dark-primary" />
          <h3 className="text-lg font-semibold text-text-primary dark:text-dark-text-primary">
            {t('setting.behavior')}
          </h3>
        </div>

        {/* Close to Tray */}
        <div className="flex items-center justify-between gap-4 py-2 border-b border-primary/10 dark:border-primary/20 last:border-b-0">
          <div className="flex flex-col">
            <span className="text-text-primary dark:text-dark-text-primary font-medium">
              {t('setting.close_to_tray')}
            </span>
            <span className="text-sm text-text-secondary dark:text-dark-text-secondary">
              {t('setting.close_to_tray_desc')}
            </span>
          </div>
          <ToggleSwitch
            isChecked={closeToTray}
            onClick={async () => {
              const next = !closeToTray
              setCloseToTray(next)
              try {
                await invoke('set_close_to_tray', { closeToTray: next })
              } catch (e) {
                console.error('Failed to set close to tray:', e)
              }
            }}
            ariaLabel={t('setting.close_to_tray')}
          />
        </div>

        {/* Start Minimized */}
        <div className="flex items-center justify-between gap-4 py-2 border-b border-primary/10 dark:border-primary/20 last:border-b-0">
          <div className="flex flex-col">
            <span className="text-text-primary dark:text-dark-text-primary font-medium">
              {t('setting.start_minimized')}
            </span>
            <span className="text-sm text-text-secondary dark:text-dark-text-secondary">
              {t('setting.start_minimized_desc')}
            </span>
          </div>
          <ToggleSwitch
            isChecked={startMinimized}
            onClick={async () => {
              const next = !startMinimized
              setStartMinimized(next)
              try {
                await invoke('set_start_minimized', { startMinimized: next })
              } catch (e) {
                console.error('Failed to set start minimized:', e)
              }
            }}
            ariaLabel={t('setting.start_minimized')}
          />
        </div>

        {/* Desktop Notifications */}
        <div className="flex items-center justify-between gap-4 py-2 border-b border-primary/10 dark:border-primary/20 last:border-b-0">
          <div className="flex flex-col">
            <span className="text-text-primary dark:text-dark-text-primary font-medium">
              {t('setting.desktop_notifications')}
            </span>
            <span className="text-sm text-text-secondary dark:text-dark-text-secondary">
              {enableNotifications ? (
                <>
                  <IoNotificationsOutline className="inline mr-1 text-status-success" />
                  {t('setting.notifications_enabled')}
                </>
              ) : (
                <>
                  <IoNotificationsOffOutline className="inline mr-1 text-text-secondary/60" />
                  {t('setting.notifications_disabled')}
                </>
              )}
            </span>
          </div>
          <ToggleSwitch
            isChecked={enableNotifications}
            onClick={() => setEnableNotifications((v) => !v)}
            ariaLabel={t('setting.desktop_notifications')}
          />
        </div>

        {/* Message Sound */}
        <div className="flex items-center justify-between gap-4 py-2 border-b border-primary/10 dark:border-primary/20 last:border-b-0">
          <div className="flex flex-col">
            <span className="text-text-primary dark:text-dark-text-primary font-medium">
              {t('setting.message_sound')}
            </span>
            <span className="text-sm text-text-secondary dark:text-dark-text-secondary">
              {t('setting.message_sound_desc')}
            </span>
          </div>
          <div className="flex gap-2 flex-wrap">
            {SOUND_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => handleMessageSoundChange(opt.value)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border transition-all ${
                  messageSound === opt.value
                    ? 'border-primary dark:border-dark-primary bg-primary/10 dark:bg-dark-primary/10 text-text-primary dark:text-dark-text-primary shadow-sm'
                    : 'border-primary/20 dark:border-primary/30 hover:border-primary/40 dark:hover:border-primary/50 text-text-secondary dark:text-dark-text-secondary'
                }`}
              >
                <span className="text-sm">{opt.icon}</span>
                <span className="text-xs font-medium">{opt.key ? t(opt.key) : opt.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Auto-download Followed Files */}
        <div className="flex items-center justify-between gap-4 py-2">
          <div className="flex flex-col">
            <span className="text-text-primary dark:text-dark-text-primary font-medium">
              {t('setting.auto_download_follow_files')}
            </span>
            <span className="text-sm text-text-secondary dark:text-dark-text-secondary">
              {t('setting.auto_download_follow_files_desc')}
            </span>
          </div>
          <ToggleSwitch
            isChecked={autoDownloadFollow}
            onClick={() => setAutoDownloadFollow((v) => !v)}
            ariaLabel={t('setting.auto_download_follow_files')}
          />
        </div>

        {/* Auto-download Private Chat Files */}
        <div className="flex items-center justify-between gap-4 py-2 border-b border-primary/10 dark:border-primary/20 last:border-b-0">
          <div className="flex flex-col">
            <span className="text-text-primary dark:text-dark-text-primary font-medium">
              {t('setting.auto_download_private_files')}
            </span>
            <span className="text-sm text-text-secondary dark:text-dark-text-secondary">
              {t('setting.auto_download_private_files_desc')}
            </span>
          </div>
          <ToggleSwitch
            isChecked={autoDownloadPrivate}
            onClick={() => setAutoDownloadPrivate((v) => !v)}
            ariaLabel={t('setting.auto_download_private_files')}
          />
        </div>

        {/* Auto-download Group Chat Files */}
        <div className="flex items-center justify-between gap-4 py-2 border-b border-primary/10 dark:border-primary/20 last:border-b-0">
          <div className="flex flex-col">
            <span className="text-text-primary dark:text-dark-text-primary font-medium">
              {t('setting.auto_download_group_files')}
            </span>
            <span className="text-sm text-text-secondary dark:text-dark-text-secondary">
              {t('setting.auto_download_group_files_desc')}
            </span>
          </div>
          <ToggleSwitch
            isChecked={autoDownloadGroup}
            onClick={() => setAutoDownloadGroup((v) => !v)}
            ariaLabel={t('setting.auto_download_group_files')}
          />
        </div>

        {/* Screenshot Hotkey */}
        <div className="flex items-center justify-between gap-4 py-2">
          <div className="flex flex-col">
            <span className="text-text-primary dark:text-dark-text-primary font-medium">
              {t('setting.screenshot_hotkey')}
            </span>
            <span className="text-sm text-text-secondary dark:text-dark-text-secondary">
              {hotkeyError ? (
                <span className="text-status-error">{hotkeyError}</span>
              ) : activeHotkey ? (
                t('setting.screenshot_hotkey_active', { hotkey: activeHotkey })
              ) : (
                t('setting.screenshot_hotkey_desc')
              )}
            </span>
          </div>
          <div className="flex gap-2 items-center">
            <button
              type="button"
              onClick={startHotkeyRecording}
              className={`px-4 py-1.5 rounded-lg border font-mono text-xs transition-all ${
                recordingHotkey
                  ? 'border-primary dark:border-dark-primary bg-primary/15 dark:bg-dark-primary/15 text-text-primary dark:text-dark-text-primary animate-pulse'
                  : 'border-primary/20 dark:border-primary/30 hover:border-primary/40 dark:hover:border-primary/50 text-text-secondary dark:text-dark-text-secondary'
              }`}
            >
              {recordingHotkey ? t('setting.hotkey_recording') : t('setting.screenshot_hotkey_change')}
            </button>
          </div>
        </div>
      </div>

      {/* Server Network Section */}
      <ServerNetworkSection />

      {/* LAN Sync Section */}
      <div className="w-full max-w-full min-w-0 rounded-xl card p-6 flex flex-col gap-4 mt-4">
        <div className="flex items-center gap-2 mb-2">
          <IoInformationCircleOutline className="text-xl text-primary dark:text-dark-primary" />
          <h3 className="text-lg font-semibold text-text-primary dark:text-dark-text-primary">
            {t('setting.lan_sync')}
          </h3>
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-status-success" />
            <span className="text-sm text-text-primary dark:text-dark-text-primary">
              {t('setting.lan_sync_status')}
            </span>
          </div>
          <span className="text-sm text-text-secondary dark:text-dark-text-secondary">
            {t('setting.lan_sync_desc')}
          </span>
          <span className="text-xs text-text-secondary/60 dark:text-dark-text-secondary/60 font-mono">
            {t('setting.lan_sync_port')}: 52343
          </span>
        </div>
      </div>

      {/* Info */}
      <div className="w-full max-w-full min-w-0 rounded-xl card p-4 flex flex-col gap-2 mt-4">
        <div className="flex items-center gap-2">
          <IoInformationCircleOutline className="text-base text-primary dark:text-dark-primary" />
          <span className="text-sm text-text-secondary dark:text-dark-text-secondary">
            {t('setting.settings_saved')}
          </span>
        </div>
      </div>
    </>
  )
}
