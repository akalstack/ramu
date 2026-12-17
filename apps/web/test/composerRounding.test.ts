import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const css = readFileSync(new URL('../src/chat.css', import.meta.url), 'utf8')

function radiusOf(selector: string): string | undefined {
  const start = css.indexOf(`\n${selector} {`)
  const body = css.slice(start, css.indexOf('}', start))
  return /border-radius:\s*([^;]+);/.exec(body)?.[1]
}

it('keeps the composer bar controls fully rounded', () => {
  expect(radiusOf('.composer-bar .control-btn')).toBe('var(--radius-full)')
  expect(radiusOf('.composer-bar > button.icon')).toBe('50%')
  expect(radiusOf('.composer-bar .send')).toBe('50%')
  expect(radiusOf('.composer-tray-chip-trigger')).toBe('var(--radius-full)')
})
