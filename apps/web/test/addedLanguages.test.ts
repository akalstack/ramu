import { ADDED_LANGUAGES } from '@ramu/shared/workspace/codeLanguage'
import { createHighlighterCore } from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'
import { bundledLanguages } from 'shiki/langs'
import { bundledThemes } from 'shiki/themes'
import { expect, it } from 'vitest'
import blood from '../src/editor/grammars/blood.tmLanguage.json'

/** Made up for this test. */
const SAMPLE = `/// Adds up an order.
pub fn total(items: Items) -> f64 {
  let sum = 42
  return "none \${sum}"
}`

it('gives comments, words, types, numbers and strings of Blood their own colours', async () => {
  const theme = (await bundledThemes['github-dark-default']()).default
  const shiki = await createHighlighterCore({
    themes: [theme],
    langs: [{ ...(blood as object), name: 'blood' } as never],
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  })
  const tokens = shiki.codeToTokensBase(SAMPLE, { lang: 'blood', theme: 'github-dark-default' }).flat()
  const color = (text: string) => tokens.find((token) => token.content.trim() === text)?.color
  const colors = [color('/// Adds up an order.'), color('fn'), color('Items'), color('42'), color('"none')]
  expect(colors.every(Boolean)).toBe(true)
  const plain = tokens.find((token) => token.content.includes('{'))?.color
  for (const each of colors) expect(each).not.toBe(plain)
  expect(new Set(colors).size).toBeGreaterThanOrEqual(4)
})

it('has a grammar for every language of the shared list', () => {
  expect(ADDED_LANGUAGES.map(({ id }) => id).filter((id) => id !== 'blood' && !(id in bundledLanguages))).toEqual([])
})
