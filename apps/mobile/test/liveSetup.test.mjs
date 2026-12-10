import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  addableProjects,
  liveAddressProblem,
  liveSettings,
  localAppLine,
  localAppOn,
  migrationsText,
  uptimeHistory,
} from '../src/runtime/liveSetup.ts'
import { optimistic } from '../src/runtime/optimistic.ts'

const say = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ''))
const time = (at) => `t${at}`
const off = { state: 'off', mode: null, lasting: null, url: null, error: null, since: null }
const uptime = (fields = {}) => ({
  enabled: true,
  address: 'https://shop.example',
  source: 'saved',
  url: 'https://shop.example/health',
  last: null,
  downSince: null,
  gap: null,
  incident: null,
  deployedAt: null,
  ...fields,
})

test('the card’s menu sets the live address, the database and, where the host can run it, the app here', () => {
  assert.deepEqual(liveSettings({ local: off }), ['address', 'local', 'database'])
  assert.deepEqual(liveSettings({ local: null }), ['address', 'database'])
})

test('takes an http or https live address, and an empty one to forget it', () => {
  assert.equal(liveAddressProblem('', say), null)
  assert.equal(liveAddressProblem('  https://shop.example  ', say), null)
  assert.equal(liveAddressProblem('http://10.0.0.2:3000', say), null)
  assert.equal(liveAddressProblem('ftp://shop.example', say), 'Give an http or https address.')
  assert.equal(liveAddressProblem('shop.example', say), 'Give an http or https address.')
  assert.equal(liveAddressProblem(`https://x.example/${'a'.repeat(2000)}`, say), 'Give an http or https address.')
})

test('the uptime history says what is checked, the last check, a failing run, the incident and an unknown span', () => {
  const lines = uptimeHistory(
    uptime({
      last: { at: 5, result: 'down', status: 502, ms: 80, failure: null },
      downSince: 4,
      incident: { taskId: 't', openedAt: 4, fixAskedAt: null },
      gap: { from: 1, to: 2 },
    }),
    say,
    time,
  )
  assert.deepEqual(
    lines.map((line) => [line.key, line.bad]),
    [
      ['watch', false],
      ['last', true],
      ['down', true],
      ['incident', false],
      ['gap', false],
    ],
  )
  assert.match(lines[0].text, /checks https:\/\/shop\.example\/health every five minutes/)
  assert.equal(lines[2].text, 'Failing since t4')
  // A watch turned off has no history to show.
  assert.deepEqual(uptimeHistory(uptime({ enabled: false }), say, time), [])
  assert.match(uptimeHistory(uptime({ url: null }), say, time)[0].text, /Checks start once/)
})

test('the app on this computer reads as building, live at its address, failed or starting', () => {
  assert.equal(localAppLine(off, say), null)
  assert.equal(localAppOn(off), false)
  assert.equal(localAppOn(null), false)
  assert.equal(localAppLine({ ...off, state: 'building' }, say), 'Building the app…')
  assert.equal(
    localAppLine({ ...off, state: 'running', url: 'https://a.trycloudflare.com' }, say),
    'Live at https://a.trycloudflare.com',
  )
  assert.equal(localAppLine({ ...off, state: 'running' }, say), 'Starting its tunnel…')
  assert.equal(localAppLine({ ...off, state: 'failed', error: 'no Dockerfile' }, say), 'It did not start.')
  assert.equal(localAppOn({ ...off, state: 'failed' }), true)
})

test('the database sheet names the migrate command and whether an address is saved, never the address', () => {
  assert.equal(
    migrationsText({ command: 'pnpm migrate', addressSaved: true }, say),
    'Before each production deploy, Ramu runs pnpm migrate against this database. An address is saved on this computer.',
  )
  assert.match(
    migrationsText({ command: null, addressSaved: false }, say),
    /^Add a migrate command.*No address is saved yet\.$/,
  )
})

test('offers a live address to each project on a read host that has no card yet', () => {
  const projects = [
    { id: 'mac:p1', computerId: 'mac', name: 'Shop' },
    { id: 'mac:p2', computerId: 'mac', name: 'Blog' },
    { id: 'vps:p3', computerId: 'vps', name: 'Api' },
  ]
  const listed = [{ host: 'mac', card: { projectId: 'p1' } }]
  assert.deepEqual(addableProjects(projects, listed, ['mac']), [{ host: 'mac', projectId: 'p2', name: 'Blog' }])
})

test('a change shows at once, takes the host’s answer, and is put back with the reason when refused', async () => {
  const seen = []
  const errors = []
  const set = (value) => seen.push(value)
  assert.equal(
    await optimistic({ set, previous: 'a', next: 'b', call: async () => 'c', fail: (m) => errors.push(m) }),
    true,
  )
  assert.equal(
    await optimistic({ set, previous: 'c', next: 'd', call: async () => undefined, fail: (m) => errors.push(m) }),
    true,
  )
  assert.equal(
    await optimistic({
      set,
      previous: 'd',
      next: 'e',
      call: async () => {
        throw new Error('Not allowed')
      },
      fail: (m) => errors.push(m),
    }),
    false,
  )
  assert.deepEqual(seen, ['b', 'c', 'd', 'e', 'd'])
  assert.deepEqual(errors, ['Not allowed'])
})

test('the production database is typed into a masked field, and publishing from this computer asks first', () => {
  const source = readFileSync(new URL('../src/components/LiveSetup.tsx', import.meta.url), 'utf8')
  assert.match(source, /label=\{say\('Production database address'\)\}[\s\S]*?secureTextEntry/)
  assert.match(source, /say\('Publish from this computer\?'\)/)
  assert.match(source, /'deploy\.setLiveAddress'/)
  const card = readFileSync(new URL('../src/components/LiveCard.tsx', import.meta.url), 'utf8')
  assert.match(card, /<LiveSettingPanel host=\{host\}/)
})
