import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/deviceStorage', () => ({
  deviceStorage: { getItem: () => null, setItem: () => {}, subscribe: () => () => {} },
}))
vi.mock('@/components/desktop-button', () => ({ Button: () => null }))
vi.mock('@/components/choice-group', () => ({ SEGMENT_ITEM_CLASS: '' }))
vi.mock('../src/changes/styles', () => ({ ICON_BUTTON_CLASS: '' }))
vi.mock('../src/i18n', () => ({ t: (text: string) => text, useLanguage: () => {} }))

const { DEFAULT_DIFF_OPTIONS, diffEditorOptions, readDiffOptions, refreshUnchangedRegions } =
  await import('../src/git/diffLayout')

describe('diff options', () => {
  it('start as Monaco reads diffs, with whitespace-only changes hidden and every line shown', () => {
    expect(readDiffOptions(null)).toEqual(DEFAULT_DIFF_OPTIONS)
    expect(diffEditorOptions(DEFAULT_DIFF_OPTIONS)).toMatchObject({
      ignoreTrimWhitespace: true,
      hideUnchangedRegions: { enabled: false },
    })
  })

  it('keep what the person chose, and fall back to the default for anything unreadable', () => {
    const chosen = readDiffOptions(JSON.stringify({ hideWhitespace: false, collapseUnchanged: true }))
    expect(diffEditorOptions(chosen)).toMatchObject({
      ignoreTrimWhitespace: false,
      hideUnchangedRegions: { enabled: true },
    })
    expect(readDiffOptions('{"hideWhitespace":"no"}')).toEqual(DEFAULT_DIFF_OPTIONS)
    expect(readDiffOptions('not json')).toEqual(DEFAULT_DIFF_OPTIONS)
  })

  it("gives a diff its model again so folding turned on later finds the regions, keeping the reader's place", () => {
    const calls: string[] = []
    const model = { original: 'o', modified: 'm' }
    const state = { scroll: 40 }
    refreshUnchangedRegions({
      getModel: () => model as never,
      saveViewState: () => (calls.push('save'), state as never),
      setModel: (next) => calls.push(next ? 'model' : 'detach'),
      restoreViewState: (restored) => calls.push(restored === (state as never) ? 'restore' : 'wrong'),
    })
    expect(calls).toEqual(['save', 'detach', 'model', 'restore'])
    const none: string[] = []
    refreshUnchangedRegions({
      getModel: () => null,
      saveViewState: () => null,
      setModel: () => none.push('set'),
      restoreViewState: () => none.push('restore'),
    })
    expect(none).toEqual([])
  })
})
