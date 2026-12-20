import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { expect, it } from 'vitest'

const SRC = join(import.meta.dirname, '../src')
const STATIC = /^(?:import|export)\s+(?!type\b)(?:[^']*?\sfrom\s+)?'([^']+)'/gm

const fileOf = (path: string) =>
  ['', '.ts', '.tsx', '/index.ts', '/index.tsx']
    .map((end) => path + end)
    .find((file) => existsSync(file) && statSync(file).isFile())

it('starts without the editor, the terminal or a second renderer', () => {
  // Their code loads once the app is on screen (lib/loadLater.tsx). One static import anywhere the first screen reaches
  // puts megabytes back in front of it.
  const heavy = /^(monaco-editor|@xterm\/(?!xterm\/css)|@tiptap|shiki|@shikijs|react-dom\/server)/
  const from = new Map<string, string | null>([[join(SRC, 'main.tsx'), null]])
  const found: string[] = []
  for (const path of from.keys()) {
    if (!/\.tsx?$/.test(path)) continue
    for (const [, name] of readFileSync(path, 'utf8').matchAll(STATIC)) {
      if (heavy.test(name!)) {
        const chain = [name!]
        for (let at: string | null = path; at; at = from.get(at) ?? null) chain.unshift(relative(SRC, at))
        found.push(chain.join(' > '))
      }
      const target = name!.startsWith('@/')
        ? join(SRC, name!.slice(2))
        : name!.startsWith('.')
          ? join(dirname(path), name!)
          : null
      const file = target && fileOf(target)
      if (file && !from.has(file)) from.set(file, path)
    }
  }
  expect(from.size).toBeGreaterThan(300)
  expect(found).toEqual([])
})
