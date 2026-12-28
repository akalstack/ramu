import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { contrastRatio, DEFAULT_THEME, mixColors, themeCssVariables } from '@ramu/shared/theme'
import { THEME_PRESETS } from '@ramu/shared/themePresets'

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')

/** How much of the floating surface is its own colour, the rest being what lies behind it. */
function opacity() {
  const values = [...css.matchAll(/--float-bg:\s*([^;]+);/g)].map((match) => match[1]!)
  expect(values.length).toBeGreaterThan(0)
  return Math.min(
    ...values.map((value) => {
      if (value === 'var(--raised)') return 1
      const share = /var\(--raised\)\s+([\d.]+)%/.exec(value)
      expect(share, value).not.toBeNull()
      return Number(share![1]) / 100
    }),
  )
}

it('menus stay readable over a white and a black background, in every built-in theme', () => {
  const share = opacity()
  for (const theme of [DEFAULT_THEME, ...THEME_PRESETS])
    for (const mode of ['light', 'dark'] as const) {
      const colors = themeCssVariables(theme[mode])
      expect(colors['--raised'], theme.id).toMatch(/^#[0-9a-f]{6}$/)
      for (const behind of ['#ffffff', '#000000']) {
        const surface = mixColors(behind, colors['--raised']!, share)
        for (const text of ['--text', '--text-2', '--text-3'])
          expect(
            contrastRatio(colors[text]!, surface),
            `${theme.id} ${mode} ${text} over ${behind}`,
          ).toBeGreaterThanOrEqual(4.5)
      }
    }
})
