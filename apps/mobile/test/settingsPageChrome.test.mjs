import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { SETTINGS_ROWS } from '../src/runtime/settingsModel.ts'
import { catalogEntryFor } from '../../../packages/shared/src/settingsCatalog.ts'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

test('a settings page names its scope in the bar under the title, not as a line under the back button', () => {
  const page = read('../src/app/settings/[section].tsx')
  assert.match(page, /<SettingsHeader[^>]*\bscope=\{id\}/s)
  assert.doesNotMatch(page, /<PageScope\b/)
  assert.match(read('../src/components/SettingsChrome.tsx'), /subtitle=\{\s*scope \|\| host \? \(?\s*<PageScope\b/)
})

test('an every-host page offers its chooser in the bar and shows and edits the host chosen there', () => {
  const page = read('../src/app/settings/[section].tsx')
  assert.match(page, /<SettingsHeader[^>]*\bpageHost=\{pageHost\}[^>]*\bonPageHost=\{setPageHost\}/s)
  assert.match(page, /useHostSettings\(shown, !!pageHost, section\?\.scope === 'host'\)/)
  assert.match(page, /'Changes apply only to \{0\}\.'/)
  assert.ok(read('../../../packages/shared/src/locales/id.ts').includes(`'Changes apply only to {0}.':`))
})

test('no settings bar puts the host at the trailing edge, where iOS slides the title on a swipe back', () => {
  const chrome = read('../src/components/SettingsChrome.tsx')
  const header = chrome.slice(chrome.indexOf('export function SettingsHeader'))
  assert.doesNotMatch(header, /\bright=\{/)
  assert.doesNotMatch(chrome, /HostChipButton/)
})

test('the Apply to choices fit three across a phone in both languages', () => {
  const strings = read('../src/i18n.ts')
  const values = (key) => [...strings.matchAll(new RegExp(`^\\s*${key}: '([^']*)'`, 'gm'))].map((match) => match[1])
  const segments = ['scopeAllShort', 'scopeMobileShort', 'scopeThisPhone'].flatMap(values)
  assert.equal(segments.length, 6)
  for (const label of segments) assert.ok(label.length <= 12, `${label} is cut off in a third of a phone`)
  assert.match(read('../src/components/ScopedChoiceRow.tsx'), /scopeSegmentText\(t, 'mobile', kind\)/)
})

test("the started threads' provider switch explains itself in plain words, the same on phone and desktop", () => {
  const row = SETTINGS_ROWS.models
    .flatMap((group) => group.rows)
    .find((entry) => entry.path === 'startedThreads.providers')
  const help = catalogEntryFor('startedThreads.providers').help
  assert.equal(row.help, help)
  assert.doesNotMatch(help, /Threads agents start/)
  assert.match(help, /^When an agent starts a thread, it can use only the providers switched on here\./)
  assert.ok(read('../../../packages/shared/src/locales/id.ts').includes(`'${help}':`))
  assert.ok(read('../../web/src/settings/ThreadModelSettings.tsx').includes(`'${help}'`))
})
