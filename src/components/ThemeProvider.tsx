import { createContext, useContext, useState, useEffect, useCallback } from 'react'
import type { ReactNode } from 'react'
import { getSettingString } from '../lib/SettingsUtil'

export interface ThemeContextValue {
  theme: string
  setTheme: (t: string) => void
  toggleTheme: () => void
}

/**
 * Context value is provided by ThemeProvider below; the default is undefined,
 * so consuming outside the provider is a programming error (as before).
 */
const ThemeContext = createContext<ThemeContextValue | undefined>(undefined)

function applyTheme(theme: string): void {
  if (theme === 'dark') {
    document.documentElement.classList.add('dark')
  } else if (theme === 'light') {
    document.documentElement.classList.remove('dark')
  } else {
    // 'system' — follow OS preference
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
    document.documentElement.classList.toggle('dark', prefersDark)
  }
}

export function ThemeProvider({ children }: { children?: ReactNode }) {
  const [theme, setThemeState] = useState<string>(() => {
    const saved = getSettingString('theme', 'light')
    // Apply immediately during hydration to avoid flash of wrong theme
    applyTheme(saved)
    return saved
  })

  useEffect(() => {
    applyTheme(theme)
    localStorage.setItem('theme', theme)

    // When in 'system' mode, listen for OS preference changes
    if (theme === 'system') {
      const mql = window.matchMedia('(prefers-color-scheme: dark)')
      const handler = () => applyTheme('system')
      mql.addEventListener('change', handler)
      return () => mql.removeEventListener('change', handler)
    }
  }, [theme])

  const setTheme = useCallback((value: string) => {
    setThemeState(value)
  }, [])

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'light' ? 'dark' : 'light'))
  }, [])

  return <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>{children}</ThemeContext.Provider>
}

export const useTheme = (): ThemeContextValue => {
  const ctx = useContext(ThemeContext)
  // 原本 provider 外使用会拿到 undefined 并在解构处炸开；这里给出明确报错点。
  if (ctx === undefined) throw new Error('useTheme must be used within <ThemeProvider>')
  return ctx
}
