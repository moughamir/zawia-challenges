import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'

/*
  Dark is the stage; light is a paper reading mode for reviewing reports in
  daylight. The choice is stored per browser and applied on <html> so the CSS
  token overrides in styles.css take effect.
*/

export type Theme = 'dark' | 'light'
const KEY = 'zawia:theme'

function read(): Theme {
  if (typeof window === 'undefined') return 'dark'
  const stored = window.localStorage.getItem(KEY)
  if (stored === 'light' || stored === 'dark') return stored
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

type ThemeState = { theme: Theme; setTheme: (t: Theme) => void; toggle: () => void }
const ThemeContext = createContext<ThemeState | null>(null)

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(read)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.style.colorScheme = theme
    try {
      window.localStorage.setItem(KEY, theme)
    } catch {
      /* storage blocked: the theme still applies for this session */
    }
  }, [theme])

  const setTheme = (next: Theme) => setThemeState(next)
  return <ThemeContext.Provider value={{ theme, setTheme, toggle: () => setThemeState((t) => (t === 'dark' ? 'light' : 'dark')) }}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeState {
  const value = useContext(ThemeContext)
  if (!value) return { theme: 'dark', setTheme: () => {}, toggle: () => {} }
  return value
}
