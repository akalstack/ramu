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
import { PHONE_TYPE, RADIUS, SPACE, TYPE_SCALE } from '@ramu/shared/tokens'
import { pageLayer, readableBackdrop, type ThemeBackdrop } from '@ramu/shared/themeBackdrop'
import { subscribeThemePictures, themePicture, themePicturesVersion } from './pictures'
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Appearance, Platform, useColorScheme, useWindowDimensions } from 'react-native'

// The redesign's colour roles (packages/shared/src/tokens.ts), tuned for the phone: rows sit on the window colour,
// cards a step above it. Violet is kept for running work and the primary action; amber only for what needs you.
const dark = {
  window: '#09090b',
  surface: '#111113',
  raised: '#1c1c20',
  raised2: '#18181b',
  sunken: '#0c0c0e',
  code: '#0c0c0f',
  fill: 'rgba(255,255,255,0.06)',
  /** The desktop's quiet fills (styles.css --hover, --selected): a segmented track and a chosen chip. */
  hover: 'rgba(255,255,255,0.045)',
  selected: 'rgba(255,255,255,0.075)',
  pressed: 'rgba(255,255,255,0.1)',
  /** The desktop's `rgb(var(--ink) / 0.08)`: a control at rest that cannot act yet, such as Send with nothing to send. */
  idle: 'rgba(255,255,255,0.08)',
  line: 'rgba(255,255,255,0.07)',
  line2: 'rgba(255,255,255,0.12)',
  text: '#ededf0',
  text2: '#a5a5ae',
  text3: '#82828c',
  primary: '#6a58e8',
  primaryInk: '#ffffff',
  accent: '#9d90ff',
  accentWash: 'rgba(157,144,255,0.10)',
  // Selected chips and toggles: a quiet tonal violet, not the loud filled primary.
  accentSoft: 'rgba(157,144,255,0.18)',
  // Words a find or quote led to: strong enough to spot in a long reply, still readable under.
  mark: 'rgba(157,144,255,0.38)',
  run: '#9d90ff',
  runWash: 'rgba(157,144,255,0.16)',
  ok: '#4cc77a',
  okWash: 'rgba(76,199,122,0.10)',
  need: '#f2b149',
  needWash: 'rgba(242,177,73,0.14)',
  bad: '#ff6f66',
  badWash: 'rgba(255,111,102,0.10)',
  terminal: '#0e0e10',
  /** What a page paints: the window color, or the see-through layer over the theme's background. */
  page: '#09090b',
  /** What navigation containers paint behind pages: the window color, or nothing so the background shows once. */
  stage: '#09090b',
}

export type Palette = typeof dark

// Grouped look: white cards on a cool gray page, so groups separate by shade like the dark theme does.
const light: Palette = {
  window: '#f3f3f5',
  surface: '#f3f3f5',
  raised: '#e8e8ec',
  raised2: '#ffffff',
  sunken: '#f6f6f8',
  code: '#f4f4f7',
  fill: 'rgba(17,17,24,0.06)',
  hover: 'rgba(17,17,24,0.04)',
  selected: 'rgba(17,17,24,0.06)',
  pressed: 'rgba(17,17,24,0.1)',
  idle: 'rgba(17,17,24,0.08)',
  line: 'rgba(17,17,24,0.08)',
  line2: 'rgba(17,17,24,0.13)',
  text: '#111118',
  // Small grey text stays at 4.5:1 or more on the page and on cards.
  text2: '#50505a',
  text3: '#6e6e78',
  primary: '#5b47e6',
  primaryInk: '#ffffff',
  accent: '#5b47e6',
  accentWash: 'rgba(91,71,230,0.10)',
  accentSoft: 'rgba(91,71,230,0.13)',
  mark: 'rgba(91,71,230,0.24)',
  run: '#5b47e6',
  runWash: 'rgba(91,71,230,0.10)',
  // Status colors label errors and results as text, so they keep 4.5:1 on the page.
  ok: '#1a7f45',
  okWash: 'rgba(26,127,69,0.10)',
  need: '#a15f00',
  needWash: 'rgba(161,95,0,0.12)',
  bad: '#c8312b',
  badWash: 'rgba(200,49,43,0.09)',
  terminal: '#0e0e10',
  page: '#f3f3f5',
  stage: '#f3f3f5',
}

// Sizes come from the shared tokens (packages/shared/src/tokens.ts), so the phone and the desktop keep one scale.
export const radius = {
  xs: RADIUS.kbd,
  chip: RADIUS.chip,
  /** List rows and the buttons and fields inside them. */
  s: RADIUS.row,
  row: RADIUS.row,
  /** Small panes: tiles, code, 44pt fields. */
  m: RADIUS.pane,
  /** Cards, grouped lists and sheets. */
  l: RADIUS.card,
  card: RADIUS.card,
  /** The composer. */
  xl: RADIUS.composer,
  full: RADIUS.full,
} as const
export const space = { xs: SPACE[1], s: SPACE[2], m: SPACE[3], l: SPACE[4], xl: SPACE[6] } as const
/**
 * The phone's one type ladder, 11 · 12 · 13 · 15 · 17 · 22 · 28 · 34: every text takes a step from it, never a step plus
 * or minus a point, so the same kind of text is the same size on every page.
 */
export const font = {
  micro: TYPE_SCALE.micro,
  caption: TYPE_SCALE.caption,
  control: TYPE_SCALE.control,
  /** Reading text on the phone sits a step above the desktop's 14. */
  body: 15,
  rowTitle: PHONE_TYPE.title,
  rowSecondary: PHONE_TYPE.secondary,
  heading: 17,
  title: 22,
  /** A page's large title and a hero number, as iOS draws them. */
  largeTitle: 34,
  hero: TYPE_SCALE.hero,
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

/**
 * The most the OS text size enlarges text in a fixed-height row or chip. Past it the row would clip its lines, so text
 * there stops at this and the row grows with it.
 */
export const ROW_FONT_LIMIT = 1.3

/** A fixed row's height at the in-app text size and the OS text size, up to `ROW_FONT_LIMIT`. */
export function useRowHeight(base: number) {
  const { textSize } = useTheme()
  const { fontScale } = useWindowDimensions()
  return base * TEXT_SCALE[textSize] * Math.min(Math.max(fontScale, 1), ROW_FONT_LIMIT)
}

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
