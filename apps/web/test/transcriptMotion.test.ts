import { expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const SRC = join(import.meta.dirname, '../src')

// Anything in the transcript that eases its size, spacing or position moves every line below it while the person reads
// or types. Motion there is opacity and transform only.
const LAYOUT =
  /\b(all|(min-|max-)?(width|height)|padding[\w-]*|margin[\w-]*|top|left|right|bottom|inset[\w-]*|grid-template[\w-]*|flex[\w-]*|gap|font-size|line-height)\b/

const TRANSITIONS = [
  /\btransition-all\b/g,
  /\btransition-\[([^\]]+)\]/g,
  /\[transition(?:-property)?:([^\]]+)\]/g,
  /\btransition(?:-property)?\s*:([^;}]+)/g,
]

function* transcriptSources(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) yield* transcriptSources(path)
    else if (/\.(tsx?|css)$/.test(entry.name)) yield path
  }
}

const files = [...transcriptSources(join(SRC, 'chat')), join(SRC, 'chat.css'), join(SRC, 'prose.css')]

it('never transitions layout inside the transcript', () => {
  const found: string[] = []
  for (const path of files) {
    const text = readFileSync(path, 'utf8')
    for (const pattern of TRANSITIONS)
      for (const match of text.matchAll(pattern)) {
        const value = (match[1] ?? match[0]).replaceAll('_', ' ')
        if (LAYOUT.test(value)) found.push(`${relative(SRC, path)}: ${match[0].trim()}`)
      }
  }
  expect(found).toEqual([])
})
