import { useSyncExternalStore } from 'react'
import {
  DEFAULT_THEME,
  checkTheme,
  parseTheme,
  themeCssVariables,
  type RamuTheme,
  type ThemeIssue,
} from '@ramu/shared/theme'
import { THEME_PRESETS, themePreset } from '@ramu/shared/themePresets'
import { MONO_STACK, fontStack } from '@ramu/shared/themeStyle'
import { STARTUP_COLORS_KEY, startupColorsOf } from '@ramu/shared/startupColors'
import { deviceStorage } from '../deviceStorage'
import { resolvedAppearance, subscribeAppearance, type ResolvedAppearance } from '../appearance'
import { applyBackdrop, subscribeBackdropImages } from './backdrop'

const LIBRARY_KEY = 'theme.library'
const SELECTED_KEY = 'theme.selected'
/** When each kept theme was last kept or renamed, which were removed, and the pictures already synced. */
const SYNC_KEY = 'theme.sync'
/** The themes the host's enabled plugins add, as last read, so the pick survives a restart before the host answers. */
const PLUGIN_KEY = 'theme.plugins'
/** A theme kept on this device. The library is small (a handful of themes), so device state holds it directly. */
const MAX_THEMES = 20

/** A candidate being tried: applied to this window only, never persisted until it is kept. */
let trial: RamuTheme | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((listener) => listener())

function parseLibrary(text: string): RamuTheme[] {
  try {
    const raw = JSON.parse(text) as unknown
    if (!Array.isArray(raw)) return []
    return raw.flatMap((item) => {
      const parsed = parseTheme(item)
      return parsed.ok ? [parsed.theme] : []
    })
  } catch {
    return []
  }
}

// useSyncExternalStore needs a stable snapshot, so the parsed library is reused until its stored text changes.
let cachedText: string | null = null
let cachedLibrary: RamuTheme[] = []
export function themeLibrary(): RamuTheme[] {
  const text = deviceStorage.getItem(LIBRARY_KEY) ?? '[]'
  if (text !== cachedText) {
    cachedText = text
    cachedLibrary = parseLibrary(text)
  }
  return cachedLibrary
}

/** A theme an enabled plugin on this window's host adds. It is picked like a kept one and removed with the plugin. */
export interface PluginThemeEntry {
  theme: RamuTheme
  pluginId: string
  plugin: string
  /** The digest of the theme as the plugin ships it, so an unchanged theme's pictures are not read again. */
  digest: string
}

let cachedPluginText: string | null = null
let cachedPluginThemes: PluginThemeEntry[] = []
export function pluginThemes(): PluginThemeEntry[] {
  const text = deviceStorage.getItem(PLUGIN_KEY) ?? '[]'
  if (text === cachedPluginText) return cachedPluginThemes
  cachedPluginText = text
  try {
    const raw = JSON.parse(text) as unknown
    cachedPluginThemes = (Array.isArray(raw) ? (raw as Partial<PluginThemeEntry>[]) : []).flatMap((entry) => {
      const parsed = parseTheme(entry.theme)
      return parsed.ok && typeof entry.pluginId === 'string' && typeof entry.plugin === 'string'
        ? [{ theme: parsed.theme, pluginId: entry.pluginId, plugin: entry.plugin, digest: String(entry.digest ?? '') }]
        : []
    })
  } catch {
    cachedPluginThemes = []
  }
  return cachedPluginThemes
}

/**
 * Takes the themes the host's plugins add now. A plugin theme in use whose plugin was removed or turned off leaves
 * Ramu Default in its place.
 */
export function adoptPluginThemes(entries: PluginThemeEntry[]) {
  const before = pluginThemes()
  deviceStorage.setItem(PLUGIN_KEY, JSON.stringify(entries))
  const selected = deviceStorage.getItem(SELECTED_KEY)
  if (
    selected &&
    before.some((entry) => entry.theme.id === selected) &&
    !entries.some((entry) => entry.theme.id === selected)
  )
    deviceStorage.removeItem(SELECTED_KEY)
  emit()
}

/** What the account sync needs beside the library itself. */
export interface ThemeSyncState {
  at: Record<string, number>
  removed: { id: string; at: number }[]
  pictures: Record<string, { parts: number }>
}

export function themeSyncState(): ThemeSyncState {
  try {
    const raw = JSON.parse(deviceStorage.getItem(SYNC_KEY) ?? '{}') as Partial<ThemeSyncState>
    return { at: raw.at ?? {}, removed: raw.removed ?? [], pictures: raw.pictures ?? {} }
  } catch {
    return { at: {}, removed: [], pictures: {} }
  }
}

function noteChange(id: string, removed = false) {
  const state = themeSyncState()
  const now = Date.now()
  if (removed) {
    delete state.at[id]
    state.removed = [{ id, at: now }, ...state.removed.filter((entry) => entry.id !== id)].slice(0, 200)
  } else {
    state.at[id] = now
    state.removed = state.removed.filter((entry) => entry.id !== id)
  }
  deviceStorage.setItem(SYNC_KEY, JSON.stringify(state))
}

/** Takes the library a sync round settled on. The theme this device shows stays its own choice. */
export function adoptSyncedLibrary(themes: RamuTheme[], state: ThemeSyncState) {
  deviceStorage.setItem(LIBRARY_KEY, JSON.stringify(themes.slice(0, MAX_THEMES)))
  deviceStorage.setItem(SYNC_KEY, JSON.stringify(state))
  emit()
}

/** A kept theme or one that ships with Ramu; Ramu Default is neither and is found by its own id. */
export function themeById(id: string | null | undefined): RamuTheme | undefined {
  if (!id) return undefined
  if (id === DEFAULT_THEME.id) return DEFAULT_THEME
  return (
    themeLibrary().find((theme) => theme.id === id) ??
    themePreset(id) ??
    pluginThemes().find((entry) => entry.theme.id === id)?.theme
  )
}
export const builtInThemes = (): readonly RamuTheme[] => THEME_PRESETS
export const isBuiltInTheme = (id: string) => !!themePreset(id)

export function selectedTheme(): RamuTheme {
  return themeById(deviceStorage.getItem(SELECTED_KEY)) ?? DEFAULT_THEME
}

/** The code font for editors and terminals: the theme's, then the fonts Ramu has always used for code. */
export const codeFontFamily = (theme: RamuTheme) =>
  fontStack(theme.style?.codeFont, "'SF Mono', Menlo, 'Geist Mono Variable', monospace")

/** What this window shows: the theme being tried, otherwise the selected one. */
export const effectiveTheme = () => trial ?? selectedTheme()
export const isCustomTheme = (theme: RamuTheme) => theme.id !== DEFAULT_THEME.id

/** Saves and selects a theme. A theme with readability failures is refused and its issues returned. */
export function keepTheme(theme: RamuTheme): ThemeIssue[] {
  const issues = checkTheme(theme)
  if (issues.length) return issues
  const others = themeLibrary().filter((saved) => saved.id !== theme.id)
  deviceStorage.setItem(LIBRARY_KEY, JSON.stringify([theme, ...others].slice(0, MAX_THEMES)))
  deviceStorage.setItem(SELECTED_KEY, theme.id)
  noteChange(theme.id)
  trial = null
  emit()
  return []
}

/** Selects a kept or built-in theme, or Ramu Default with no id. */
export function selectTheme(id: string | null) {
  if (id && id !== DEFAULT_THEME.id && themeById(id)) deviceStorage.setItem(SELECTED_KEY, id)
  else deviceStorage.removeItem(SELECTED_KEY)
  emit()
}

/** Renames a kept theme without touching its colors or id. Built-in themes keep their names. */
export function renameTheme(id: string, name: string): boolean {
  const next = name.trim().slice(0, 80)
  if (!next) return false
  const library = themeLibrary()
  if (!library.some((theme) => theme.id === id)) return false
  deviceStorage.setItem(
    LIBRARY_KEY,
    JSON.stringify(library.map((theme) => (theme.id === id ? { ...theme, name: next } : theme))),
  )
  noteChange(id)
  emit()
  return true
}

/** A new kept-theme id for a copy of `theme`, unique among the kept themes. */
export function copyOfTheme(theme: RamuTheme, copyName: string): RamuTheme {
  return {
    ...theme,
    id: `${theme.id.replace(/-copy-[a-z0-9]+$/, '')}-copy-${Date.now().toString(36)}`,
    name: copyName.slice(0, 80),
  }
}

export function removeTheme(id: string) {
  deviceStorage.setItem(LIBRARY_KEY, JSON.stringify(themeLibrary().filter((theme) => theme.id !== id)))
  if (deviceStorage.getItem(SELECTED_KEY) === id) deviceStorage.removeItem(SELECTED_KEY)
  noteChange(id, true)
  emit()
}

export function startTrial(theme: RamuTheme) {
  trial = theme
  emit()
}

export function endTrial() {
  if (!trial) return
  trial = null
  emit()
}

export function subscribeTheme(listener: () => void) {
  listeners.add(listener)
  const off = deviceStorage.subscribe((key) => [LIBRARY_KEY, SELECTED_KEY, PLUGIN_KEY].includes(key) && listener())
  const offAppearance = subscribeAppearance(listener)
  return () => {
    listeners.delete(listener)
    off()
    offAppearance()
  }
}

export const useEffectiveTheme = () => useSyncExternalStore(subscribeTheme, effectiveTheme)
export const useThemeLibrary = () => useSyncExternalStore(subscribeTheme, themeLibrary)
export const useSelectedTheme = () => useSyncExternalStore(subscribeTheme, selectedTheme)
export const usePluginThemes = () => useSyncExternalStore(subscribeTheme, pluginThemes)

const applied = new Set<string>()

/** Writes a custom theme's colors onto the root; Ramu Default clears them so styles.css supplies its own. */
export function applyTheme(root: HTMLElement, theme: RamuTheme, appearance: ResolvedAppearance) {
  for (const name of applied) root.style.removeProperty(name)
  applied.clear()
  applyBackdrop(root, theme, appearance)
  if (!isCustomTheme(theme)) {
    delete root.dataset.iconWeight
    delete root.dataset.iconShape
    delete root.dataset.iconTint
    return
  }
  const style = theme.style
  const variables = themeCssVariables(theme[appearance], style)
  if (style?.codeFont) variables['--mono'] = fontStack(style.codeFont, MONO_STACK)
  for (const [name, value] of Object.entries(variables)) {
    root.style.setProperty(name, value)
    applied.add(name)
  }
  if (style?.iconWeight) root.dataset.iconWeight = style.iconWeight
  else delete root.dataset.iconWeight
  if (style?.iconShape) root.dataset.iconShape = style.iconShape
  else delete root.dataset.iconShape
  if (style?.iconTint) root.dataset.iconTint = style.iconTint
  else delete root.dataset.iconTint
}

/** The next start opens on the saved theme's colors (a theme only being tried is not kept). */
function rememberStartupColors() {
  const colors = JSON.stringify(startupColorsOf(selectedTheme()))
  if (deviceStorage.getItem(STARTUP_COLORS_KEY) !== colors) deviceStorage.setItem(STARTUP_COLORS_KEY, colors)
}

/** Keeps the root in step with the chosen theme and appearance. */
export function installTheme(root: HTMLElement = document.documentElement) {
  const apply = () => {
    applyTheme(root, effectiveTheme(), resolvedAppearance())
    rememberStartupColors()
  }
  apply()
  const offTheme = subscribeTheme(apply)
  // A background picture loads after the theme applies; draw it once it arrives.
  const offImages = subscribeBackdropImages(apply)
  return () => {
    offTheme()
    offImages()
  }
}
