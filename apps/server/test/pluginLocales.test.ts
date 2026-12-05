import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { onlyLooks, pluginKinds } from '@ramu/shared/plugins'
import { readPluginFolder } from '../src/plugins/folder'
import { loadPluginLanguage } from '../src/plugins/locales'

function plugin(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'ramu-plugin-locale-'))
  const all = { '.claude-plugin/plugin.json': JSON.stringify({ name: 'francais', version: '1.0.0' }), ...files }
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(join(root, path, '..'), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

describe('translations in a plugin', () => {
  it('lists each language with what it translates, and loads only the entries that pass the check', () => {
    const root = plugin({
      'locales/fr.json': JSON.stringify({ Themes: 'Thèmes', 'Delete {name}?': 'Supprimer ?' }),
    })
    const { contents } = readPluginFolder(root)
    expect(contents.locales).toEqual([{ code: 'fr', file: 'locales/fr.json', strings: 1 }])
    expect(contents.problems).toEqual([{ file: 'locales/fr.json', message: expect.stringContaining('{name}') }])
    // A translation alone is a translation, runs nothing and installs with the lighter review.
    expect(pluginKinds(contents)).toEqual(['translation'])
    expect(onlyLooks(contents)).toBe(true)
    expect(loadPluginLanguage(root, 'locales/fr.json')).toEqual({ Themes: 'Thèmes' })
  })

  it('refuses a file not named by a language code, one for a built-in language, and one that is not JSON', () => {
    const root = plugin({
      'locales/French.json': '{}',
      'locales/id.json': JSON.stringify({ Themes: 'Tema' }),
      'locales/de.json': '{',
    })
    const { contents } = readPluginFolder(root)
    expect(contents.locales).toEqual([])
    expect(contents.problems.map((problem) => problem.file).sort()).toEqual([
      'locales/French.json',
      'locales/de.json',
      'locales/id.json',
    ])
  })
})
