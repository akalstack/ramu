import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const src = join(import.meta.dirname, '../src')

/** What the desktop startup check cannot open without an account or a server: their lists are held to the rule here. */
it('a list says it scrolls up and down, so a row a pixel too wide draws no second bar', () => {
  const both = globSync('**/*.tsx', { cwd: src }).flatMap((file) =>
    [...readFileSync(join(src, file), 'utf8').matchAll(/<(?:ul|ol)\b[^>]*?className=(?:"[^"]*"|\{`[^`]*`\})/g)]
      .filter(([tag]) => /\boverflow-auto\b/.test(tag))
      .map(([tag]) => `${file}: ${tag}`),
  )
  expect(both).toEqual([])
})

it("a dialog's body has room for a list that reaches into its margin", () => {
  const reach = Number(
    /--scroll-margin,(\d+)px/.exec(readFileSync(join(src, 'components/scroll-in-margin.ts'), 'utf8'))![1],
  )
  const body = /\.dialog-body\]:pr-([\d.]+)/.exec(readFileSync(join(src, 'Menu.tsx'), 'utf8'))!
  expect(Number(body[1]) * 4).toBeGreaterThanOrEqual(reach)
})
