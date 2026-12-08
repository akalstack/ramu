import { isCustomTheme } from './themes'
import { drawnBackdrop } from './backdrop'
import type { RamuTheme, ThemeVariant } from '@ramu/shared/theme'
import type { ResolvedAppearance } from '../appearance'

const LIGHT_TERMINAL = {
  background: '#f4f4f7',
  foreground: '#26262b',
  cursor: '#5b47e6',
  cursorAccent: '#f4f4f7',
  selectionBackground: '#5b47e633',
  black: '#26262b',
  red: '#c62828',
  green: '#1a7f37',
  yellow: '#8a5a00',
  blue: '#1f5fbf',
  magenta: '#8a3fa8',
  cyan: '#0f7a80',
  white: '#62626a',
  brightBlack: '#62626a',
  brightRed: '#d32f2f',
  brightGreen: '#2e8f4a',
  brightYellow: '#9a6a00',
  brightBlue: '#2f6fd0',
  brightMagenta: '#9a4fb8',
  brightCyan: '#1a8a90',
  brightWhite: '#8a8a92',
}

/**
 * The dark theme keeps xterm's ANSI palette; the light one darkens every color that would vanish on white. Both use
 * the code panel's own background (`--code-bg`), so the terminal and its tab bar read as one surface.
 */
export function terminalTheme(appearance: ResolvedAppearance, custom: RamuTheme) {
  if (isCustomTheme(custom)) {
    const colors = terminalThemeForVariant(custom[appearance], appearance)
    // Over a theme background the terminal is drawn as see-through as the code panel, like code blocks are.
    const opacity = drawnBackdrop(custom, appearance)?.panels.code
    if (opacity === undefined) return colors
    const alpha = Math.round(opacity * 255)
      .toString(16)
      .padStart(2, '0')
    return { ...colors, background: `${colors.background}${alpha}` }
  }
  if (appearance === 'dark') return { background: '#0c0c0f', cursor: '#72b4ff', selectionBackground: '#72b4ff35' }
  return LIGHT_TERMINAL
}

/** Candidate mapping shares the live terminal's custom-theme path without changing the app theme. */
export function terminalThemeForVariant(variant: ThemeVariant, appearance: ResolvedAppearance) {
  const c = variant.colors
  return {
    ...(appearance === 'light' ? LIGHT_TERMINAL : {}),
    background: c.codeBackground,
    foreground: c.textBody,
    cursor: c.accent,
    cursorAccent: c.codeBackground,
    selectionBackground: `${c.accent}40`,
  }
}
