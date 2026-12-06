import { createContext, useContext, useEffect, useState } from 'react'
import { applyLocale } from '../content'

export type Locale = 'en' | 'fr' | 'ar'

const STORAGE_KEY = 'zawia:locale'

function readInitial(): Locale {
  if (typeof window === 'undefined') return 'en'
  const stored = window.localStorage.getItem(STORAGE_KEY)
  if (stored === 'en' || stored === 'fr' || stored === 'ar') return stored
  const nav = window.navigator.language.toLowerCase()
  if (nav.startsWith('ar')) return 'ar'
  if (nav.startsWith('fr')) return 'fr'
  return 'en'
}

interface LocaleContextValue {
  locale: Locale
  setLocale: (l: Locale) => void
  dir: 'ltr' | 'rtl'
}

const LocaleContext = createContext<LocaleContextValue | null>(null)

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => {
    const initial = readInitial()
    applyLocale(initial)
    return initial
  })
  useEffect(() => { applyLocale(locale) }, [locale])
  const setLocale = (l: Locale) => {
    setLocaleState(l)
    if (typeof window !== 'undefined') window.localStorage.setItem(STORAGE_KEY, l)
  }
  const dir = locale === 'ar' ? 'rtl' : 'ltr'
  useEffect(() => {
    document.documentElement.lang = locale === 'ar' ? 'ar' : locale === 'fr' ? 'fr' : 'en'
    document.documentElement.dir = dir
  }, [locale, dir])
  return <LocaleContext.Provider value={{ locale, setLocale, dir }}>{children}</LocaleContext.Provider>
}

export function useLocale(): LocaleContextValue {
  const v = useContext(LocaleContext)
  if (!v) throw new Error('useLocale must be used within LocaleProvider')
  return v
}