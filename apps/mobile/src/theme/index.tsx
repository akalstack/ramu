import {
  readAppearance,
  readSelectedThemeId,
  readTextSize,
  readThemeLibraryText,
  readThemeSyncText,
  saveAppearance,
  saveSelectedThemeId,
  saveTextSize,
  saveThemeLibraryText,
  saveThemeSyncText,
  type TextSize,
} from '../storage'
import {
  DEFAULT_THEME,
  checkTheme,
  contrastRatio,
  parseTheme,
  type RamuTheme,
  type ThemeIssue,
} from '@ramu/shared/theme'
import { themePreset } from '@ramu/shared/themePresets'
import { mobilePalette, rgba } from '@ramu/shared/themeMobile'
import { pageLayer, readableBackdrop, type ThemeBackdrop } from '@ramu/shared/themeBackdrop'
import { subscribeThemePictures, themePicture, themePicturesVersion } from './pictures'
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Appearance, Platform, useColorScheme } from 'react-native'

// Ported from apps/web/src/styles.css: neutral gray surfaces separated by shade,
// violet only for primary actions and highlights.
// A true-black page (dark pixels stay off on OLED phones) with cards a clear step above it, as the light theme's white cards stand off its gray page.
const dark = {
  window: '#000000',
  canvas: '#0d0d0f',
  raised: '#1f1f22',
  raised2: '#16161a',
  bubble: '#252529',
  code: '#0d0d0f',
  fill: 'rgba(255,255,255,0.06)',
  pressed: 'rgba(255,255,255,0.1)',
  line: 'rgba(255,255,255,0.08)',
  lineStrong: 'rgba(255,255,255,0.13)',
  text: '#f4f4f5',
  body: '#e4e4e7',
  soft: '#c6c6cc',
  muted: '#a3a3ab',
  placeholder: '#8e8e96',
  // Filled buttons are large on a phone; a deeper violet than the desktop's
  // #7652d4 keeps them from overpowering the neutral surfaces.
  primary: '#5b40ad',
  primaryInk: '#ffffff',
  accent: '#b7a6f3',
  accentWash: 'rgba(183,166,243,0.10)',
  // Selected chips and toggles: a quiet tonal violet, not the loud filled primary.
  accentSoft: 'rgba(183,166,243,0.18)',
  // Words a find or quote led to: strong enough to spot in a long reply, still readable under.
  mark: 'rgba(183,166,243,0.38)',
  ok: '#30d158',
  okWash: 'rgba(48,209,88,0.08)',
  warn: '#ffb340',
  warnWash: 'rgba(255,179,64,0.08)',
  bad: '#ff6961',
  badWash: 'rgba(255,105,97,0.08)',
  terminal: '#0e0e10',
  /** What a page paints: the window color, or the see-through layer over the theme's background. */
  page: '#000000',
  /** What navigation containers paint behind pages: the window color, or nothing so the background shows once. */
  stage: '#000000',
}

export type Palette = typeof dark

// iOS grouped look: cards are white on a cool gray page, so groups separate by shade like the dark theme does.
const light: Palette = {
  window: '#f2f2f7',
  canvas: '#f2f2f7',
  raised: '#e5e5ea',
  raised2: '#ffffff',
  bubble: '#e9e9ee',
  code: '#f4f4f6',
  fill: 'rgba(60,60,67,0.08)',
  pressed: 'rgba(60,60,67,0.12)',
  line: 'rgba(60,60,67,0.10)',
  lineStrong: 'rgba(60,60,67,0.18)',
  text: '#111113',
  body: '#27272a',
  soft: '#3f3f46',
  // Small grey text stays at 4.5:1 or more on the page, on cards and on the grouped gray rows.
  muted: '#5b5b63',
  placeholder: '#6e6e76',
  primary: '#5b40ad',
  primaryInk: '#ffffff',
  accent: '#6a46c8',
  accentWash: 'rgba(118,82,212,0.10)',
  accentSoft: 'rgba(106,70,200,0.13)',
  mark: 'rgba(106,70,200,0.24)',
  // The desktop's light status colors: they label errors and results as text, so they keep 4.5:1 on the page.
  ok: '#1a7f37',
  okWash: 'rgba(26,127,55,0.10)',
  warn: '#9a5b00',
  warnWash: 'rgba(154,91,0,0.10)',
  bad: '#c62828',
  badWash: 'rgba(198,40,40,0.10)',
  terminal: '#0e0e10',
  page: '#f2f2f7',
  stage: '#f2f2f7',
}

export const radius = { xs: 4, s: 8, row: 10, m: 12, l: 20, xl: 24, full: 999 } as const
export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 24 } as const
export const font = {
  caption: 12,
  control: 13,
  body: 15,
  heading: 17,
  title: 22,
  hero: 28,
  mono: Platform.select({
    ios: 'Menlo',
    android: 'monospace',
    default: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  }),
} as const

export type Appearance = 'system' | 'light' | 'dark'
export type { TextSize }
/** Multiplies the app's own sizes on top of the OS text size, which RN already applies. */
export const TEXT_SCALE: Record<TextSize, number> = { default: 1, large: 1.12, larger: 1.25 }

/** Themes kept on this phone. Each document is validated again on load, so damaged text never reaches the palette. */
const MAX_THEMES = 20
function readLibrary(): RamuTheme[] {
  try {
    const raw = JSON.parse(readThemeLibraryText() ?? '[]') as unknown
    if (!Array.isArray(raw)) return []
    return raw.flatMap((item) => {
      const parsed = parseTheme(item)
      return parsed.ok ? [parsed.theme] : []
    })
  } catch {
    return []
  }
}
/** What account sync needs beside the library: when each theme was kept, what was removed, which pictures are synced. */
export interface ThemeSyncState {
  at: Record<string, number>
  removed: { id: string; at: number }[]
  pictures: Record<string, { parts: number }>
}
export function readSyncState(): ThemeSyncState {
  try {
    const raw = JSON.parse(readThemeSyncText() ?? '{}') as Partial<ThemeSyncState>
    return { at: raw.at ?? {}, removed: raw.removed ?? [], pictures: raw.pictures ?? {} }
  } catch {
    return { at: {}, removed: [], pictures: {} }
  }
}
function noteChange(id: string, removed = false) {
  const state = readSyncState()
  const now = Date.now()
  if (removed) {
    delete state.at[id]
    state.removed = [{ id, at: now }, ...state.removed.filter((entry) => entry.id !== id)].slice(0, 200)
  } else {
    state.at[id] = now
    state.removed = state.removed.filter((entry) => entry.id !== id)
  }
  saveThemeSyncText(JSON.stringify(state))
}

/** A trial is only ever a preview: it reverts on its own after this long unless it is kept. */
const TRIAL_MS = 2 * 60_000

interface ThemeValue {
  /** The theme in effect (the trial while one runs), and the kept themes. Ramu Default is not in the list. */
  theme: RamuTheme
  themes: RamuTheme[]
  trial: RamuTheme | null
  /** Shows a theme without keeping it; null reverts. Never persisted. */
  tryTheme: (theme: RamuTheme | null) => void
  /** Keeps and selects a theme; one that fails the readability checks is refused with its issues. */
  keepTheme: (theme: RamuTheme) => ThemeIssue[]
  /** Selects a kept or built-in theme, or Ramu Default with no id. */
  selectTheme: (id: string | null) => void
  removeTheme: (id: string) => void
  /** Renames a kept theme; false when the name is empty or the theme is not a kept one. */
  renameTheme: (id: string, name: string) => boolean
  /** Takes the library an account sync settled on; the theme this phone shows stays its own choice. */
  adoptSynced: (themes: RamuTheme[], state: ThemeSyncState) => void
  c: Palette
  /** The phone background drawn behind every page, with its picture, once readability is ensured; null for none. */
  backdrop: { backdrop: ThemeBackdrop; uri: string; window: string } | null
  scheme: 'light' | 'dark'
  appearance: Appearance
  setAppearance: (a: Appearance) => void
  textSize: TextSize
  setTextSize: (size: TextSize) => void
}

const ThemeContext = createContext<ThemeValue | null>(null)

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme()
  const [appearance, updateAppearance] = useState<Appearance>(readAppearance)
  // Native search, toolbars, tabs and dialogs must follow the app's override too.
  useEffect(() => {
    if (Platform.OS !== 'web') Appearance.setColorScheme(appearance === 'system' ? 'unspecified' : appearance)
  }, [appearance])
  const [textSize, updateTextSize] = useState<TextSize>(readTextSize)
  const setTextSize = (value: TextSize) => {
    saveTextSize(value)
    updateTextSize(value)
  }
  const setAppearance = (value: Appearance) => {
    saveAppearance(value)
    updateAppearance(value)
  }
  const scheme = appearance === 'system' ? (system === 'light' ? 'light' : 'dark') : appearance
  const [themes, setThemes] = useState<RamuTheme[]>(readLibrary)
  const [selectedId, setSelectedId] = useState(readSelectedThemeId)
  const [trial, setTrial] = useState<RamuTheme | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const tryTheme = (theme: RamuTheme | null) => {
    clearTimeout(timer.current)
    setTrial(theme)
    if (theme) timer.current = setTimeout(() => setTrial(null), TRIAL_MS)
  }
  const keepTheme = (theme: RamuTheme) => {
    const issues = checkTheme(theme)
    if (issues.length) return issues
    const next = [theme, ...themes.filter((saved) => saved.id !== theme.id)].slice(0, MAX_THEMES)
    // The library is written before the pointer, so a failed write never selects a theme that is not stored.
    saveThemeLibraryText(JSON.stringify(next))
    saveSelectedThemeId(theme.id)
    noteChange(theme.id)
    setThemes(next)
    setSelectedId(theme.id)
    tryTheme(null)
    return []
  }
  const selectTheme = (id: string | null) => {
    const next = id && (themes.some((theme) => theme.id === id) || themePreset(id)) ? id : ''
    saveSelectedThemeId(next)
    setSelectedId(next)
  }
  const renameTheme = (id: string, name: string) => {
    const label = name.trim().slice(0, 80)
    if (!label || !themes.some((theme) => theme.id === id)) return false
    const next = themes.map((theme) => (theme.id === id ? { ...theme, name: label } : theme))
    saveThemeLibraryText(JSON.stringify(next))
    noteChange(id)
    setThemes(next)
    return true
  }
  const adoptSynced = (next: RamuTheme[], state: ThemeSyncState) => {
    const kept = next.slice(0, MAX_THEMES)
    saveThemeLibraryText(JSON.stringify(kept))
    saveThemeSyncText(JSON.stringify(state))
    setThemes(kept)
  }
  const removeTheme = (id: string) => {
    const next = themes.filter((theme) => theme.id !== id)
    saveThemeLibraryText(JSON.stringify(next))
    noteChange(id, true)
    setThemes(next)
    if (selectedId === id) {
      saveSelectedThemeId('')
      setSelectedId('')
    }
  }
  const theme = trial ?? themes.find((item) => item.id === selectedId) ?? themePreset(selectedId) ?? DEFAULT_THEME
  // A picture kept after the theme was chosen (a card still fetching) draws as soon as it lands.
  const [pictures, setPictures] = useState(themePicturesVersion)
  useEffect(() => subscribeThemePictures(() => setPictures(themePicturesVersion())), [])
  const { palette, backdrop } = useMemo(() => {
    if (theme.id === DEFAULT_THEME.id) return { palette: scheme === 'light' ? light : dark, backdrop: null }
    const variant = theme[scheme]
    const base = mobilePalette(variant)
    const wanted = theme.backgrounds?.phone
    const picture = wanted?.source === 'image' && wanted.image ? themePicture(wanted.image) : null
    if (!wanted || !picture) return { palette: { ...base, page: base.window, stage: base.window }, backdrop: null }
    // Checked again here, so a background never draws less solid than this theme's colors need.
    const drawn = readableBackdrop(wanted, theme.light, theme.dark)
    const layer = pageLayer(variant, drawn)
    return {
      palette: { ...base, page: rgba(layer.color, layer.opacity), stage: 'transparent' },
      backdrop: { backdrop: drawn, uri: picture.uri, window: variant.colors.window },
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a newly kept picture is picked up through its version
  }, [theme, scheme, pictures])
  const value = useMemo(
    () => ({
      theme,
      themes,
      trial,
      tryTheme,
      keepTheme,
      selectTheme,
      removeTheme,
      renameTheme,
      adoptSynced,
      c: palette,
      backdrop,
      scheme,
      appearance,
      setAppearance,
      textSize,
      setTextSize,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [scheme, appearance, textSize, theme, themes, trial, palette, backdrop] by design; the values it reads beyond these are current as of that run
    [scheme, appearance, textSize, theme, themes, trial, palette, backdrop],
  )
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

/**
 * The status bar's content for a screen color: light on a dark background. A theme's light or dark palette can be
 * either, so the appearance alone would leave the clock and battery dark on a dark theme.
 */
export function statusBarStyle(background: string, scheme: 'light' | 'dark'): 'light' | 'dark' {
  if (!/^#[0-9a-f]{6}$/i.test(background)) return scheme === 'dark' ? 'light' : 'dark'
  return contrastRatio(background, '#ffffff') >= contrastRatio(background, '#000000') ? 'light' : 'dark'
}

/** The theme, or null outside the provider (an error screen drawn above it). */
export const useThemeIfAny = (): ThemeValue | null => useContext(ThemeContext)

export function useTheme(): ThemeValue {
  const value = useContext(ThemeContext)
  if (!value) throw new Error('useTheme outside ThemeProvider')
  return value
}
