import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { heldCookie, siteOfCookie, type ElectronCookie } from '@ramu/shared/browserImport'
import { PROFILE_COOKIES } from '@ramu/shared/types/browser'
import { BrowserImporter, sourceRoot } from '../src/browser/browserImport'
import { BrowserProfiles } from '../src/browser/browserProfiles'

let home: string
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'ramu-import-saved-'))
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

const SOURCE = 'Profiles/abc.default'
const BOTH = ['example.com', 'other.org']

/** Made-up profiles that keep their cookies in memory, so what one holds after an import can be read back. */
function jars(refuses: (cookie: ElectronCookie) => boolean) {
  const held = new Map<string, Map<string, ElectronCookie>>()
  const jar = (profile: string) => held.get(profile) ?? held.set(profile, new Map()).get(profile)!
  const key = (cookie: ElectronCookie) => [cookie.name, cookie.url, cookie.domain].join('|')
  return {
    browser: {
      cookies: async (profile: string) => [...jar(profile).values()],
      countCookies: async (profile: string) => jar(profile).size,
      removeCookie: async (profile: string, cookie: ElectronCookie) => void jar(profile).delete(key(cookie)),
      setCookie: async (profile: string, cookie: ElectronCookie) => {
        if (refuses(cookie)) throw new Error('refused')
        jar(profile).set(key(cookie), cookie)
      },
    },
    put(host: string, name: string, value: string, profile = 'default') {
      const cookie = heldCookie({ name, value, domain: host, secure: true, expirationDate: 4_000_000_000 })
      jar(profile).set(key(cookie), cookie)
    },
    holds: (profile = 'default') =>
      [...jar(profile).values()].map((cookie) => `${siteOfCookie(cookie)} ${cookie.name}=${cookie.value}`).sort(),
  }
}

/** A made-up Firefox with two websites, read and waiting for the choice of where it goes. */
async function ready({
  refuses = () => false,
  flush = async () => {},
}: { refuses?: (cookie: ElectronCookie) => boolean; flush?: () => Promise<void> } = {}) {
  const root = sourceRoot('firefox', home)
  mkdirSync(join(root, SOURCE), { recursive: true })
  writeFileSync(join(root, 'profiles.ini'), `[Profile0]\nName=default\nIsRelative=1\nPath=${SOURCE}\n`)
  const db = new DatabaseSync(join(root, SOURCE, 'cookies.sqlite'))
  db.exec(
    `CREATE TABLE moz_cookies (host TEXT, name TEXT, value TEXT, path TEXT, expiry INTEGER, isSecure INTEGER, isHttpOnly INTEGER, sameSite INTEGER, originAttributes TEXT)`,
  )
  const insert = db.prepare('INSERT INTO moz_cookies VALUES (?,?,?,?,?,?,?,?,?)')
  insert.run('.example.com', 'sid', 'first', '/', 4_000_000_000, 1, 1, 1, '')
  insert.run('app.example.com', 'host', 'second', '/', 0, 0, 0, 0, '')
  insert.run('.other.org', 'o', 'third', '/', 4_000_000_000, 1, 0, 1, '')
  db.close()
  const profiles = new BrowserProfiles(join(home, 'profiles.json'))
  const { browser, ...jar } = jars(refuses)
  const importer = new BrowserImporter({ profiles, home, ...browser, flush, clearData: async () => {} })
  const { token } = await importer.inspect('firefox', SOURCE)
  return { importer, profiles, browser, token, ...jar }
}
const intoDefault = (...replace: string[]) => ({ profileId: 'default', replace })

it('copies into Default', async () => {
  const { importer, profiles, holds, token } = await ready()
  const done = await importer.run(token, BOTH, intoDefault())
  expect(done).toMatchObject({ profileId: 'default', saved: true, result: { imported: 3, failed: 0, kept: 0 } })
  expect(holds()).toEqual(['example.com host=second', 'example.com sid=first', 'other.org o=third'])
  expect(profiles.catalog().profiles[0]).toMatchObject({ importedSites: 2, importedAt: expect.any(Number) })
})

it('copies into another saved profile, and refuses Temporary, one not kept yet and one that is gone', async () => {
  const { importer, profiles, holds, token } = await ready()
  const hidden = profiles.stage('Not kept')
  for (const profileId of ['temporary', hidden.id, 'gone', '../default'])
    await expect(importer.run(token, BOTH, { profileId, replace: [] })).rejects.toThrow(
      'Choose a saved browser profile.',
    )
  const work = profiles.create('Work')
  await importer.run(token, ['other.org'], { profileId: work.id, replace: [] })
  expect(holds(work.id)).toEqual(['other.org o=third'])
  expect(holds()).toEqual([])
})

it('keeps what a profile has for a website unless it is replaced, and says which websites those are', async () => {
  const { importer, put, holds, token } = await ready()
  put('.example.com', 'sid', 'mine')
  put('.example.com', 'extra', 'mine')
  put('.elsewhere.net', 'e', 'mine')
  expect(await importer.check(token, BOTH, 'default')).toEqual({
    held: 3,
    adds: 1,
    taken: [{ domain: 'example.com', held: 2, copies: 2 }],
  })
  const done = await importer.run(token, BOTH, intoDefault())
  expect(done.result).toMatchObject({ imported: 1, kept: 1, restored: [] })
  expect(holds()).toEqual([
    'elsewhere.net e=mine',
    'example.com extra=mine',
    'example.com sid=mine',
    'other.org o=third',
  ])
})

it('replaces a whole website, leaving none of its earlier cookies', async () => {
  const { importer, put, holds, token } = await ready()
  put('.example.com', 'sid', 'mine')
  put('mail.example.com', 'extra', 'mine')
  put('.elsewhere.net', 'e', 'mine')
  await importer.run(token, ['example.com'], intoDefault('example.com'))
  expect(holds()).toEqual(['elsewhere.net e=mine', 'example.com host=second', 'example.com sid=first'])
})

it('puts a website back as it was when one of its new cookies is refused, and copies the others', async () => {
  const { importer, profiles, put, holds, token } = await ready({ refuses: (cookie) => cookie.value === 'second' })
  put('.example.com', 'sid', 'mine')
  const done = await importer.run(token, BOTH, intoDefault('example.com'))
  expect(done.result).toMatchObject({ imported: 1, restored: ['example.com'], lost: [] })
  expect(holds()).toEqual(['example.com sid=mine', 'other.org o=third'])
  expect(profiles.importedSites('default').map((site) => site.domain)).toEqual(['other.org'])
})

it('leaves the profile as it was when the cookies cannot be saved to disk', async () => {
  const flush = async () => {
    throw new Error('disk full')
  }
  const { importer, profiles, put, holds, token } = await ready({ flush })
  put('.example.com', 'sid', 'mine')
  await expect(importer.run(token, BOTH, intoDefault('example.com'))).rejects.toThrow('as it was before')
  expect(holds()).toEqual(['example.com sid=mine'])
  expect(profiles.importedSites('default')).toEqual([])
})

it('names a website whose earlier cookies could not be put back either', async () => {
  const { importer, put, token } = await ready({ refuses: (cookie) => cookie.value !== 'first' })
  put('.example.com', 'sid', 'mine')
  const done = await importer.run(token, ['example.com'], intoDefault('example.com'))
  expect(done.result).toMatchObject({ imported: 0, restored: [], lost: ['example.com'] })
})

it('refuses what does not fit before anything changes, and counts what a replacement frees', async () => {
  const { importer, browser, put, holds, token } = await ready()
  for (let index = 0; index < PROFILE_COOKIES - 2; index++) put('.full.net', `c${index}`, 'mine')
  put('.example.com', 'sid', 'mine')
  const before = holds()
  await expect(importer.run(token, BOTH, intoDefault('example.com'))).rejects.toThrow('cannot keep that many cookies')
  expect(holds()).toEqual(before)
  // One cookie makes way for two, which is exactly full.
  const done = await importer.run(token, ['example.com'], intoDefault('example.com'))
  expect(done.result.imported).toBe(2)
  expect(await browser.countCookies('default')).toBe(PROFILE_COOKIES)
})

it('takes only imported websites out again, and remembers no more than their names and dates', async () => {
  const { importer, profiles, put, holds, token } = await ready()
  put('.elsewhere.net', 'e', 'mine')
  await importer.run(token, BOTH, intoDefault())
  put('.example.com', 'later', 'signed in again')
  expect(importer.websites('default')).toEqual(BOTH.map((domain) => ({ domain, at: expect.any(Number) })))
  expect(readFileSync(join(home, 'profiles.json'), 'utf8')).not.toMatch(/first|second|third|sid/)
  expect(new BrowserProfiles(join(home, 'profiles.json')).importedSites('default')).toHaveLength(2)
  await importer.removeImported('default')
  expect(holds()).toEqual(['elsewhere.net e=mine'])
  expect(profiles.catalog().profiles[0]).not.toHaveProperty('importedSites')
})

it('remembers the websites of a new profile once it is kept, and forgets them with its website data', async () => {
  const { importer, profiles, token } = await ready()
  const staged = await importer.run(token, BOTH, 'From Firefox')
  importer.keep(staged.profileId)
  expect(profiles.importedSites(staged.profileId)).toHaveLength(2)
  profiles.forgetImports(staged.profileId)
  expect(profiles.importedSites(staged.profileId)).toEqual([])
})
