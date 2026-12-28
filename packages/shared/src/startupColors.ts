import { DEFAULT_THEME, themeCssVariables, type RamuTheme } from './theme'

/**
 * The colors a window starts on before the page's styles load: the theme's window color, its mark and
 * its accent, for each appearance. The page saves them under this device-state key whenever the theme changes, and the desktop window and
 * the first frame of index.html (public/boot.js) read them back, so a start never flashes a different background.
 */
export const STARTUP_COLORS_KEY = 'ramu.startup-colors'

/** `accent` draws the agent's pointer over a native page, where no style of the interface reaches. */
type StartupColor = { window: string; mark: string; accent: string }
type StartupColors = { dark: StartupColor; light: StartupColor }

/** Ramu Default, as styles.css draws it. */
export const DEFAULT_STARTUP_COLORS: StartupColors = {
  dark: { window: '#09090b', mark: '#ededf0', accent: '#9d90ff' },
  light: { window: '#f3f3f5', mark: '#111118', accent: '#5b47e6' },
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i

export function startupColorsOf(theme: RamuTheme): StartupColors {
  if (theme.id === DEFAULT_THEME.id) return DEFAULT_STARTUP_COLORS
  const of = (appearance: 'dark' | 'light'): StartupColor => {
    const variables = themeCssVariables(theme[appearance], theme.style)
    const fallback = DEFAULT_STARTUP_COLORS[appearance]
    const color = (name: string, other: string) => (HEX.test(variables[name] ?? '') ? variables[name]! : other)
    return {
      window: color('--window', fallback.window),
      mark: color('--brand-mark', fallback.mark),
      accent: color('--accent', fallback.accent),
    }
  }
  return { dark: of('dark'), light: of('light') }
}

/** Saved colors, or Ramu Default for anything missing or not a plain hex color. */
export function parseStartupColors(saved: string | null | undefined): StartupColors {
  let value: unknown
  try {
    value = saved ? JSON.parse(saved) : undefined
  } catch {
    value = undefined
  }
  const pick = (appearance: 'dark' | 'light'): StartupColor => {
    const entry = (value as Partial<Record<string, Partial<Record<string, unknown>>>> | undefined)?.[appearance]
    const fallback = DEFAULT_STARTUP_COLORS[appearance]
    const color = (key: keyof StartupColor) =>
      typeof entry?.[key] === 'string' && HEX.test(entry[key]) ? entry[key] : fallback[key]
    return { window: color('window'), mark: color('mark'), accent: color('accent') }
  }
  return { dark: pick('dark'), light: pick('light') }
}
