import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { SETTINGS_CATALOG } from '@ramu/shared/settingsCatalog'
import { SETTINGS_MENU } from '@ramu/shared/settingsMenu'
import { APP_AUTO_UPDATE } from '@ramu/shared/updates'

const SRC = join(import.meta.dirname, '../src')
const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? sources(path) : /\.tsx?$/.test(name) ? [path] : []
  })
const code = sources(SRC)
  .map((file) => readFileSync(file, 'utf8'))
  .join('\n')
const SHARED = join(import.meta.dirname, '../../../packages/shared/src')
// Rows whose titles come from shared labels: the grants, the task sizes and the usage limit choice.
const shared = ['grants.ts', 'startedThreads.ts', 'chat/limitPolicy.ts']
  .map((file) => readFileSync(join(SHARED, file), 'utf8'))
  .join('\n')

it('gives every Settings row a catalog entry, so search and agents find it by the title it shows', () => {
  const catalogued = new Set(SETTINGS_CATALOG.flatMap((entry) => (entry.path ? [entry.path] : [])))
  const rows = [...code.matchAll(/setting="([^"$]+)"/g)].map((match) => match[1]!)
  expect(rows.filter((path) => !catalogued.has(path) && (APP_AUTO_UPDATE || path !== 'appAutoUpdate'))).toEqual([])
})

it('opens every catalog row on a page the menu has', () => {
  const sections = new Set<string>(SETTINGS_MENU.map((entry) => entry.id))
  expect(SETTINGS_CATALOG.filter((entry) => !sections.has(entry.section)).map((entry) => entry.title)).toEqual([])
})

it('draws every catalog title on the desktop, so a search result lands on its row', () => {
  // Titles built from a template ("{0}’s own /goal") or drawn by a part of the page that names itself differently.
  const built = new Set([
    'Codex’s own /goal',
    'Claude Code’s own /goal',
    'OpenCode’s own /goal',
    'Cursor’s own /goal',
    'About Ramu',
    'Default terminal tabs',
    'Provider binaries',
    // Each provider's card lists its logins as "{0} logins".
    'Provider logins',
    'Keyboard shortcuts',
    'Connect a device',
  ])
  const drawn = (title: string) =>
    [`'${title}'`, `"${title}"`, `'${title.replace(/'/g, "\\'")}'`].some(
      (literal) => code.includes(literal) || shared.includes(literal),
    )
  expect(SETTINGS_CATALOG.map((entry) => entry.title).filter((title) => !built.has(title) && !drawn(title))).toEqual([])
})
