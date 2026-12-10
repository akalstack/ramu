import { expect, it } from 'vitest'
import { contrastRatio } from '../src/color'
import { PROJECT_TILE_COLORS, monogramFontSize, projectMonogram, projectTileColor } from '../src/projectIcon'

it('takes the first letters of the first two words, else one letter', () => {
  expect(projectMonogram('ramu')).toBe('R')
  expect(projectMonogram('lion-parcel')).toBe('LP')
  expect(projectMonogram('myApp')).toBe('MA')
  expect(projectMonogram('  the big repo ')).toBe('TB')
  expect(projectMonogram('2048 game')).toBe('2G')
  expect(projectMonogram('日本 アプリ')).toBe('日ア')
  expect(projectMonogram('élan')).toBe('É')
  expect(projectMonogram('---')).toBe('#')
})

it('gives the same name the same color, ignoring case and spacing', () => {
  expect(projectTileColor('Ramu')).toBe(projectTileColor(' ramu '))
  const used = new Set(['ramu', 'web', 'api', 'docs', 'mobile', 'site', 'infra', 'lion-parcel'].map(projectTileColor))
  expect(used.size).toBeGreaterThan(3)
  for (const name of ['a', 'b', 'zz', '']) expect(projectTileColor(name)).toBeLessThan(PROJECT_TILE_COLORS.length)
})

it('keeps every tile readable in both themes', () => {
  for (const { light, dark } of PROJECT_TILE_COLORS) {
    expect(contrastRatio(light.background, light.foreground)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(dark.background, dark.foreground)).toBeGreaterThanOrEqual(4.5)
  }
})

it('sizes a monogram so two letters fit whole even in a row’s tiny tile', () => {
  // Two letters take about 1.6 of their size across; the tile keeps them inside its width.
  for (const size of [11, 12, 13, 14, 16, 20, 28, 48, 56]) {
    expect(monogramFontSize(size, 'MA') * 1.6).toBeLessThanOrEqual(size)
    expect(monogramFontSize(size, 'R')).toBeGreaterThanOrEqual(monogramFontSize(size, 'MA'))
  }
  // Readable at a row's size, and in proportion on a large tile.
  expect(monogramFontSize(13, 'MA')).toBe(7)
  expect(monogramFontSize(13, 'R')).toBe(7)
  expect(monogramFontSize(48, 'MA')).toBe(19)
  expect(monogramFontSize(48, 'R')).toBe(24)
  // Letters are counted as characters, not code units.
  expect(monogramFontSize(13, '日ア')).toBe(monogramFontSize(13, 'MA'))
  expect(monogramFontSize(13, '𝔸')).toBe(monogramFontSize(13, 'R'))
})
