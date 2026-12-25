import { expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const SRC = join(import.meta.dirname, '../src')

// Hover, press, selection and focus change in the same frame, so no shared control, base rule or screen eases a
// colour, a fill, a border or a ring.
const COLOUR =
  /(^|[\s,])(all|colors?|background(-color)?|border([\w-]*color)?|outline[\w-]*|box-shadow|fill|stroke)\b|^\s*[\d.]/

const TRANSITIONS = [
  /\btransition-(all|colors|shadow)\b/g,
  /\btransition-\[([^\]]+)\]/g,
  /\[transition(?:-property)?:([^\]]+)\]/g,
  /(?<![[\w-])transition(?:-property)?\s*:([^;}]+)/g,
  // Tailwind's bare class, which eases every colour.
  /className=.*?(?<=["'` ])(transition)(?=["'` ])/g,
]

function eased(text: string): string[] {
  return TRANSITIONS.flatMap((pattern, index) =>
    [...text.matchAll(pattern)]
      .filter((match) => {
        // The first and last patterns name no property: what they match always eases colour.
        if (index === 0 || index === TRANSITIONS.length - 1) return true
        return COLOUR.test(match[1]!.replaceAll('_', ' ').trim())
      })
      .map((match) => match[0].trim()),
  )
}

it('never eases a colour or a fill', () => {
  const found = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.(tsx?|css)$/.test(name))
    .flatMap((name) =>
      eased(readFileSync(join(SRC, name), 'utf8')).map((use) => `${relative(SRC, join(SRC, name))}: ${use}`),
    )
  expect(found).toEqual([])
})

it.each([
  'transition-colors',
  'transition-all',
  'transition-[background-color,opacity]',
  '[transition:opacity_1s,_color_1s]',
  'button { transition: background 0.12s ease; }',
  'a { transition: 0.2s; }',
  'className="ring-1 transition hover:ring-2"',
])('would catch %s', (source) => {
  expect(eased(source)).not.toEqual([])
})

it.each(['transition-transform', 'transition-[opacity,translate]', 'a { transition: opacity 1s, scale 1s; }'])(
  'allows %s',
  (source) => {
    expect(eased(source)).toEqual([])
  },
)
