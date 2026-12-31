import { readdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative } from 'node:path'
import { compile } from 'tailwindcss'
import { expect, it } from 'vitest'

const SRC = join(import.meta.dirname, '../src')
/** Written like a colour utility, but a CSS property or a plain word. */
const OTHER = new Set(['border-box', 'text-editing'])

/** A stylesheet `ui.css` imports: a file beside it, or a package's own. */
async function loadStylesheet(id: string, base: string) {
  const path = id.startsWith('.')
    ? join(base, id)
    : createRequire(join(SRC, 'ui.css')).resolve(id === 'tailwindcss' ? 'tailwindcss/index.css' : id)
  return { path, base: dirname(path), content: readFileSync(path, 'utf8') }
}

function* sources(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) yield* sources(path)
    else if (/\.tsx?$/.test(name)) yield path
  }
}

it('uses only colour names the theme defines: an unknown one, such as text-warn, silently draws no colour', async () => {
  const used = new Map<string, string>()
  for (const path of sources(SRC))
    for (const [name] of readFileSync(path, 'utf8').matchAll(
      /(?<![\w./@-])(?:text|bg|border|ring|fill|stroke)-[a-z]+(?:-[a-z0-9]+)*(?![\w-]*[([:])(?![\w./-])/g,
    ))
      if (!OTHER.has(name)) used.set(name, relative(SRC, path))
  const { build } = await compile(readFileSync(join(SRC, 'ui.css'), 'utf8'), { base: SRC, loadStylesheet })
  const css = build([...used.keys()])
  expect(
    [...used].filter(([name]) => !new RegExp(`\\.${name}(?![\\w-])`).test(css)).map((use) => use.join(' in ')),
  ).toEqual([])
})
