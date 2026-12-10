import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { indonesian } from '@ramu/shared/locales/id'
import { AGENT_SETTINGS, SETTINGS_CATALOG } from '@ramu/shared/settingsCatalog'
import { SETTINGS_MENU, SETTINGS_MENU_GROUPS } from '@ramu/shared/settingsMenu'

const SRC = join(import.meta.dirname, '../src')

/** Copy that reads the same in Indonesian (names, acronyms, placeholders); everything else needs a catalog entry. */
const SAME_IN_INDONESIAN = new Set(['AI', 'OK', 'review-checklist'])

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? sources(path) : /\.tsx?$/.test(name) ? [path] : []
  })
}

describe('Indonesian catalog coverage', () => {
  it('has an entry for every literal passed to t(), so new copy is not shipped untranslated', () => {
    const missing = new Set<string>()
    for (const file of sources(SRC))
      for (const match of readFileSync(file, 'utf8').matchAll(/(?<![\w.$])t\(\s*(['"])((?:\\.|(?!\1).)*)\1\s*[,)]/g)) {
        // `translate` looks the trimmed text up, so spacing around icons or values is not part of the key.
        const key = match[2]!.replace(/\\(['"\\])/g, '$1').trim()
        if (key && /[A-Za-z]/.test(key) && !Object.hasOwn(indonesian, key) && !SAME_IN_INDONESIAN.has(key))
          missing.add(key)
      }
    expect([...missing].sort()).toEqual([])
  })

  it('has an entry for every Settings search title and help, and every title a change card shows', () => {
    // Product names read the same in Indonesian. Agent-only help is read by agents, in English.
    const names = new Set(['Bitbucket Cloud', 'Azure DevOps', 'Google Gemini', 'ElevenLabs'])
    const copy = [
      ...SETTINGS_CATALOG.flatMap((entry) => [entry.title, ...(entry.help ? [entry.help] : [])]),
      ...AGENT_SETTINGS.map((entry) => entry.title),
    ]
    expect(copy.filter((text) => !names.has(text) && !Object.hasOwn(indonesian, text))).toEqual([])
  })

  it('has an entry for every Settings section, group and catalog choice, which both apps draw', () => {
    const copy = [
      ...SETTINGS_MENU_GROUPS,
      ...SETTINGS_MENU.map((entry) => entry.label),
      ...[...SETTINGS_CATALOG, ...AGENT_SETTINGS].flatMap(
        (entry) => entry.options?.map((option) => option.label) ?? [],
      ),
    ]
    // Plain numbers read the same in Indonesian.
    expect(copy.filter((text) => /[A-Za-z]/.test(text) && !Object.hasOwn(indonesian, text))).toEqual([])
  })
})
