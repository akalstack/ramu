import { useResolvedAppearance } from '../appearance'
import { isCustomTheme, useEffectiveTheme } from '../theme/themes'
import { cancelPanelMotion } from '../workspace/panelMotion'
import { configureLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { BootScreen } from '../Brand'
import { useContext, useEffect, useState, type ReactNode, type ContextType } from 'react'
import { DEFAULT_APP_PREFERENCES, type AppPreferences } from '@ramu/shared/types'
import { invoke, ramu } from '../ipc'
import { notifyError } from '../chat/Notifications'
import { SANS_STACK, fontStack } from '@ramu/shared/themeStyle'
import { stableContext } from '../lib/stableContext'
import { useUsageSharing } from '../telemetry'

const Context = stableContext<{
  preferences: AppPreferences
  reload: () => Promise<void>
  save: (preferences: AppPreferences) => Promise<void>
} | null>('AppSettings', null)
/**
 * Primary, hover, accent text and the ink on the primary, per accent. The accent is also text and links, so on light
 * it is a deeper shade. Ramu violet is the default theme's own; running work stays violet whichever accent is chosen.
 */
const DARK_ACCENTS = {
  blue: ['#0a84ff', '#3395ff', '#64a8ff', '#ffffff'],
  violet: ['#8b7cff', '#9a8dff', '#9d90ff', '#0b0b10'],
  teal: ['#087f7b', '#11928e', '#5bd4ca', '#ffffff'],
}
const LIGHT_ACCENTS = {
  blue: ['#0a6cd6', '#0a84ff', '#0a5fc0', '#ffffff'],
  violet: ['#5b47e6', '#4f3bd9', '#5b47e6', '#ffffff'],
  teal: ['#087f7b', '#0a8f8a', '#06625f', '#ffffff'],
}

export function AppSettingsProvider({ children }: { children: ReactNode }) {
  const [preferences, setPreferences] = useState(DEFAULT_APP_PREFERENCES)
  const [loaded, setLoaded] = useState(false)
  const appearance = useResolvedAppearance()
  const theme = useEffectiveTheme()
  useUsageSharing(preferences.shareUsage)
  useEffect(() => {
    void Promise.all([invoke('settings.app.get'), invoke('app.systemLanguages').catch(() => navigator.languages)])
      .then(
        ([saved, languages]) => {
          const next = { ...DEFAULT_APP_PREFERENCES, ...saved }
          configureLanguage(next.language, languages, next.languagePack)
          setPreferences(next)
        },
        (reason) => notifyError(errorText(reason), 'Settings'),
      )
      .finally(() => setLoaded(true))
  }, [])
  useEffect(
    () =>
      ramu.on('settings:changed', (next) => {
        setPreferences(next)
        configureLanguage(next.language, navigator.languages, next.languagePack)
      }),
    [],
  )
  useEffect(() => {
    if (preferences.language !== 'system') return
    let disposed = false
    const refresh = () => {
      void invoke('app.systemLanguages').then(
        (languages) => {
          if (!disposed) configureLanguage('system', languages)
        },
        () => {},
      )
    }
    window.addEventListener('languagechange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      disposed = true
      window.removeEventListener('languagechange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [preferences.language])
  useEffect(() => {
    const root = document.documentElement
    const colors = (appearance === 'light' ? LIGHT_ACCENTS : DARK_ACCENTS)[preferences.accent]
    // A custom theme owns its own primary and accent colors; the accent choice applies to Ramu Default.
    if (!isCustomTheme(theme)) {
      root.style.setProperty('--primary', colors[0]!)
      root.style.setProperty('--primary-hover', colors[1]!)
      root.style.setProperty('--accent', colors[2]!)
      root.style.setProperty('--primary-ink', colors[3]!)
    }
    root.style.setProperty(
      '--sans',
      preferences.fontFamily === 'geist'
        ? "'Geist Variable', -apple-system, BlinkMacSystemFont, sans-serif"
        : // The device's own choice wins; "Theme's font" takes the theme's, or the system font when it has none.
          fontStack(preferences.fontFamily === 'theme' ? theme.style?.font : undefined, SANS_STACK),
    )
    root.style.setProperty('--ui-font-size', `${preferences.fontSize}px`)
    root.toggleAttribute('data-reduce-motion', preferences.reduceMotion)
    if (preferences.reduceMotion) {
      cancelPanelMotion()
      document.getAnimations().forEach((animation) => animation.cancel())
    }
    root.dataset.fontSmoothing = preferences.fontSmoothing ? 'grayscale' : 'system'
  }, [preferences, appearance, theme])
  return (
    <Context.Provider
      value={{
        preferences,
        reload: async () => {
          const next = { ...DEFAULT_APP_PREFERENCES, ...(await invoke('settings.app.get')) }
          const languages =
            next.language === 'system'
              ? await invoke('app.systemLanguages').catch(() => navigator.languages)
              : undefined
          configureLanguage(next.language, languages, next.languagePack)
          setPreferences(next)
        },
        save: async (value) => {
          await invoke('settings.app.set', value)
          const languages =
            value.language === 'system'
              ? await invoke('app.systemLanguages').catch(() => navigator.languages)
              : undefined
          configureLanguage(value.language, languages, value.languagePack)
          setPreferences(value)
        },
      }}
    >
      {loaded ? children : <BootScreen />}
    </Context.Provider>
  )
}
export function useOptionalAppSettings() {
  return useContext(Context)
}

export function useAppSettings() {
  const value = useContext(Context)
  if (!value) throw new Error('AppSettingsProvider missing')
  return value
}

export function AppSettingsOverride({
  value,
  children,
}: {
  value: NonNullable<ContextType<typeof Context>>
  children: ReactNode
}) {
  return <Context.Provider value={value}>{children}</Context.Provider>
}
