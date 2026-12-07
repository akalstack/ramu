import { expect, it, vi } from 'vitest'

vi.mock('../src/appearance', () => ({ resolvedAppearance: () => 'dark' }))
vi.mock('../src/theme/backdrop', () => ({ drawnBackdrop: () => null }))

const { applyEditorTheme, editorThemeVersion, subscribeEditorTheme } = await import('../src/editor/editorTheme')

it('tells code colored outside an editor to color itself again after the theme is set, not before', () => {
  const order: string[] = []
  const setTheme = vi.fn((name: string) => order.push(`set ${name}`))
  const stop = subscribeEditorTheme(() => order.push(`recolor ${editorThemeVersion()}`))
  const before = editorThemeVersion()
  applyEditorTheme(setTheme, 'ramu-light')
  expect(order).toEqual(['set ramu-light', `recolor ${before + 1}`])
  stop()
  applyEditorTheme(setTheme, 'ramu')
  expect(order.at(-1)).toBe('set ramu')
})
