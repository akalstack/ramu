import { expect, it } from 'vitest'
import { contrastRatio } from '../src/color'
import { PROJECT_TILE_COLORS, MONOGRAM_LEAST, monogramFor, projectMonogram, projectTileColor } from '../src/projectIcon'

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

it('sizes letters to fit whole in any tile, one or two of them', () => {
  for (const least of Object.values(MONOGRAM_LEAST))
    for (const size of [11, 12, 13, 14, 16, 18, 20, 24, 28, 48, 56])
      for (const name of ['my app', 'ramu', '日本 アプリ', '𝔸 b']) {
        const { letters, fontSize } = monogramFor(name, size, least)
        // Two letters take about 1.6 of their size across, one about 1.
        expect(fontSize * (Array.from(letters).length > 1 ? 1.6 : 1)).toBeLessThanOrEqual(size)
      }
  // In proportion on a large tile, and small beside a name.
  expect(monogramFor('my app', 48, 9)).toEqual({ letters: 'MA', fontSize: 19 })
  expect(monogramFor('ramu', 48, 9)).toEqual({ letters: 'R', fontSize: 24 })
  expect(monogramFor('my app', 13, 9)).toEqual({ letters: 'MA', fontSize: 7 })
})

it('keeps a row’s letters readable, with one letter where two would not be', () => {
  const { desktop, phone } = MONOGRAM_LEAST
  expect(monogramFor('my app', 20, desktop)).toEqual({ letters: 'MA', fontSize: 9 })
  expect(monogramFor('my app', 16, desktop)).toEqual({ letters: 'M', fontSize: 9 })
  expect(monogramFor('my app', 24, phone)).toEqual({ letters: 'MA', fontSize: 10 })
  expect(monogramFor('my app', 20, phone)).toEqual({ letters: 'MA', fontSize: 10 })
  expect(monogramFor('my app', 18, phone)).toEqual({ letters: 'M', fontSize: 10 })
  // Larger in-app text enlarges the tile, and its letters with it.
  expect(monogramFor('my app', 30, phone)).toEqual({ letters: 'MA', fontSize: 12 })
  expect(monogramFor('𝔸 b', 16, desktop).letters).toBe('𝔸')
})
