import type { RamuTheme, ThemeVariant } from '@ramu/shared/theme'
import { resolvedAppearance, type ResolvedAppearance } from '../appearance'
import { drawnBackdrop } from '../theme/backdrop'

/**
 * Workbench colors of the `ramu` Monaco theme, matching the tokens in styles.css. Shiki supplies only the token colors;
 * the GitHub theme's workbench colors (near-black side surfaces, green bracket boxes, blue cursor) are not used.
 */
export const RAMU_EDITOR_COLORS = {
  foreground: '#c7c7cc',
  focusBorder: '#9d90ff66',
  'editor.background': '#111113',
  'editor.foreground': '#e4e4e7',
  'editorGutter.background': '#111113',
  'editor.lineHighlightBackground': '#ffffff08',
  'editor.lineHighlightBorder': '#00000000',
  'editor.selectionBackground': '#9d90ff40',
  'editor.inactiveSelectionBackground': '#9d90ff24',
  'editor.selectionHighlightBackground': '#9d90ff1f',
  'editor.wordHighlightBackground': '#ffffff12',
  'editor.wordHighlightStrongBackground': '#ffffff12',
  'editor.findMatchBackground': '#f2b14966',
  'editor.findMatchHighlightBackground': '#f2b14933',
  'editor.foldBackground': '#ffffff08',
  'editorCursor.foreground': '#9d90ff',
  'editorLineNumber.foreground': '#5e5e66',
  'editorLineNumber.activeForeground': '#a3a3ab',
  'editorIndentGuide.background1': '#ffffff10',
  'editorIndentGuide.activeBackground1': '#ffffff24',
  'editorWhitespace.foreground': '#ffffff1f',
  'editorBracketMatch.background': '#ffffff12',
  'editorBracketMatch.border': '#00000000',
  'editorBracketHighlight.foreground1': '#c7c7cc',
  'editorBracketHighlight.foreground2': '#c7c7cc',
  'editorBracketHighlight.foreground3': '#c7c7cc',
  'editorBracketHighlight.unexpectedBracket.foreground': '#ff6961',
  'editorWidget.background': '#1f1f22',
  'editorWidget.border': '#ffffff12',
  'editorHoverWidget.background': '#1f1f22',
  'editorHoverWidget.border': '#ffffff12',
  'editorSuggestWidget.background': '#1f1f22',
  'editorSuggestWidget.border': '#ffffff12',
  'editorSuggestWidget.selectedBackground': '#ffffff14',
  'input.background': '#ffffff0d',
  'input.border': '#ffffff12',
  'list.hoverBackground': '#ffffff0e',
  'list.activeSelectionBackground': '#ffffff14',
  'list.focusBackground': '#ffffff14',
  'widget.shadow': '#00000059',
  'scrollbar.shadow': '#00000000',
  'scrollbarSlider.background': '#ffffff1a',
  'scrollbarSlider.hoverBackground': '#ffffff30',
  'scrollbarSlider.activeBackground': '#ffffff40',
  'editorOverviewRuler.border': '#00000000',
  'diffEditor.insertedTextBackground': '#30d15826',
  'diffEditor.insertedLineBackground': '#30d1580f',
  'diffEditor.removedTextBackground': '#ff696126',
  'diffEditor.removedLineBackground': '#ff69610f',
  'diffEditorGutter.insertedLineBackground': '#30d1581a',
  'diffEditorGutter.removedLineBackground': '#ff69611a',
  'diffEditor.diagonalFill': '#ffffff0a',
  'diffEditor.border': '#ffffff12',
  // Collapsed unchanged lines ("54 hidden lines") sit on a quiet raised strip, not the theme's black side bar.
  'diffEditor.unchangedRegionBackground': '#232327',
  'diffEditor.unchangedRegionForeground': '#a1a1a8',
  'diffEditor.unchangedRegionShadow': '#00000000',
  'diffEditor.unchangedCodeBackground': '#ffffff05',
  'editorGutter.addedBackground': '#30d158b3',
  'editorGutter.modifiedBackground': '#f2b149b3',
  'editorGutter.deletedBackground': '#ff6961b3',
  // The diff's overview strip beside its scrollbar: where the added and removed lines are in the whole file.
  'diffEditorOverview.insertedForeground': '#30d158b3',
  'diffEditorOverview.removedForeground': '#ff6961b3',
}

/** The same workbench roles on the light canvas (`--surface`, `--raised` and friends in styles.css). */
export const RAMU_EDITOR_COLORS_LIGHT = {
  foreground: '#46464d',
  focusBorder: '#5b47e666',
  'editor.background': '#ffffff',
  'editor.foreground': '#26262b',
  'editorGutter.background': '#ffffff',
  'editor.lineHighlightBackground': '#00000008',
  'editor.lineHighlightBorder': '#00000000',
  'editor.selectionBackground': '#5b47e633',
  'editor.inactiveSelectionBackground': '#5b47e61f',
  'editor.selectionHighlightBackground': '#5b47e61a',
  'editor.wordHighlightBackground': '#0000000f',
  'editor.wordHighlightStrongBackground': '#0000000f',
  'editor.findMatchBackground': '#f2b14999',
  'editor.findMatchHighlightBackground': '#f2b14955',
  'editor.foldBackground': '#00000008',
  'editorCursor.foreground': '#5b47e6',
  'editorLineNumber.foreground': '#9a9aa2',
  'editorLineNumber.activeForeground': '#46464d',
  'editorIndentGuide.background1': '#0000000f',
  'editorIndentGuide.activeBackground1': '#00000024',
  'editorWhitespace.foreground': '#0000001f',
  'editorBracketMatch.background': '#0000000f',
  'editorBracketMatch.border': '#00000000',
  'editorBracketHighlight.foreground1': '#46464d',
  'editorBracketHighlight.foreground2': '#46464d',
  'editorBracketHighlight.foreground3': '#46464d',
  'editorBracketHighlight.unexpectedBracket.foreground': '#c62828',
  'editorWidget.background': '#ffffff',
  'editorWidget.border': '#0000001a',
  'editorHoverWidget.background': '#ffffff',
  'editorHoverWidget.border': '#0000001a',
  'editorSuggestWidget.background': '#ffffff',
  'editorSuggestWidget.border': '#0000001a',
  'editorSuggestWidget.selectedBackground': '#0000000f',
  'input.background': '#0000000d',
  'input.border': '#0000001a',
  'list.hoverBackground': '#0000000a',
  'list.activeSelectionBackground': '#00000014',
  'list.focusBackground': '#00000014',
  'widget.shadow': '#00000029',
  'scrollbar.shadow': '#00000000',
  'scrollbarSlider.background': '#0000001f',
  'scrollbarSlider.hoverBackground': '#00000038',
  'scrollbarSlider.activeBackground': '#00000048',
  'editorOverviewRuler.border': '#00000000',
  'diffEditor.insertedTextBackground': '#1a7f3730',
  'diffEditor.insertedLineBackground': '#1a7f3714',
  'diffEditor.removedTextBackground': '#c6282830',
  'diffEditor.removedLineBackground': '#c6282814',
  'diffEditorGutter.insertedLineBackground': '#1a7f3724',
  'diffEditorGutter.removedLineBackground': '#c6282824',
  'diffEditor.diagonalFill': '#0000000a',
  'diffEditor.border': '#0000001a',
  'diffEditor.unchangedRegionBackground': '#f6f6f8',
  'diffEditor.unchangedRegionForeground': '#62626a',
  'diffEditor.unchangedRegionShadow': '#00000000',
  'diffEditor.unchangedCodeBackground': '#00000005',
  'editorGutter.addedBackground': '#1a7f37b3',
  'editorGutter.modifiedBackground': '#9a5b00b3',
  'editorGutter.deletedBackground': '#c62828b3',
  'diffEditorOverview.insertedForeground': '#1a7f37b3',
  'diffEditorOverview.removedForeground': '#c62828b3',
}

/** The registered name of the editor theme derived from a custom color theme, while one is in use. */
let customEditorTheme: string | null = null
export const setCustomEditorTheme = (name: string | null) => (customEditorTheme = name)

const themeListeners = new Set<() => void>()
let themeVersion = 0
/**
 * Sets Monaco's theme and tells code colored outside an editor (`useColorizedLines`) to color itself again: its token
 * classes index the color map of the theme it was colored under, so a light theme would show them in dark colors.
 */
export function applyEditorTheme(setTheme: (name: string) => void, name: string) {
  setTheme(name)
  themeVersion++
  for (const listener of themeListeners) listener()
}
/** How many times the editor theme changed, for `useSyncExternalStore`. */
export const editorThemeVersion = () => themeVersion
export function subscribeEditorTheme(listener: () => void) {
  themeListeners.add(listener)
  return () => void themeListeners.delete(listener)
}

/** Monaco's theme is global; the name follows the resolved appearance, or the custom theme in use. */
export const editorThemeName = (appearance: 'light' | 'dark' = resolvedAppearance()) =>
  customEditorTheme ?? (appearance === 'light' ? 'ramu-light' : 'ramu')

/** Ramu's editor colors with the surfaces, text and accent taken from the theme. */
export function editorColorsFor(theme: RamuTheme, appearance: ResolvedAppearance): Record<string, string> {
  const colors = editorColorsForVariant(theme[appearance], appearance)
  // Over a theme background the editor lets the work area's see-through surface show instead of painting its own.
  if (!drawnBackdrop(theme, appearance)) return colors
  return { ...colors, 'editor.background': '#00000000', 'editorGutter.background': '#00000000' }
}

/** The same workbench mapping for an isolated candidate preview. */
export function editorColorsForVariant(variant: ThemeVariant, appearance: ResolvedAppearance): Record<string, string> {
  const c = variant.colors
  const widget = c.raised
  return {
    ...(appearance === 'light' ? RAMU_EDITOR_COLORS_LIGHT : RAMU_EDITOR_COLORS),
    foreground: c.soft,
    focusBorder: `${c.accent}66`,
    'editor.background': c.canvas,
    'editor.foreground': c.textBody,
    'editorGutter.background': c.canvas,
    'editor.selectionBackground': `${c.accent}40`,
    'editor.inactiveSelectionBackground': `${c.accent}24`,
    'editor.selectionHighlightBackground': `${c.accent}1f`,
    'editorCursor.foreground': c.accent,
    'editorLineNumber.foreground': c.placeholder,
    'editorLineNumber.activeForeground': c.muted,
    'editorWidget.background': widget,
    'editorHoverWidget.background': widget,
    'editorSuggestWidget.background': widget,
    'diffEditor.unchangedRegionBackground': c.raised,
    'diffEditor.unchangedRegionForeground': c.muted,
    'diffEditorOverview.insertedForeground': `${c.ok}b3`,
    'diffEditorOverview.removedForeground': `${c.bad}b3`,
  }
}
