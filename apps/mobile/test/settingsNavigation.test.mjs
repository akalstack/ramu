import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  SETTINGS_ROWS,
  SETTINGS_SECTIONS,
  searchSettings,
  sectionLabel,
  settingsHref,
  settingsRouteFor,
  settingsSaver,
  visibleGroups,
} from '../src/runtime/settingsModel.ts'
import { actionPlaceStep } from '../src/runtime/actionPlace.ts'
import { SETTINGS_MENU } from '../../../packages/shared/src/settingsMenu.ts'

const setting = (path, value, schema = { type: typeof value }) => ({ path, value, schema, agentMayChange: true })
const snapshot = (...settings) => ({ protocol: 1, settings })

test('every desktop section id lands somewhere on the phone, never on a blank page', () => {
  const routes = Object.fromEntries(SETTINGS_MENU.map((entry) => [entry.id, settingsRouteFor(entry.id)]))
  for (const section of SETTINGS_SECTIONS.filter((entry) => entry.id !== 'usage'))
    assert.deepEqual(settingsRouteFor(section.id), { kind: 'section', section: section.id })
  assert.deepEqual(routes.account, { kind: 'section', section: 'account' })
  assert.deepEqual(routes.providers, { kind: 'section', section: 'providers' })
  assert.deepEqual(routes.usage, { kind: 'usage' })
  assert.deepEqual(routes.connectors, { kind: 'customize' })
  assert.deepEqual(routes.skills, { kind: 'customize' })
  // Chats has a phone page (Chat in Ramu); linking a chat app stays on the host, where that page points.
  assert.deepEqual(routes['chat-apps'], { kind: 'section', section: 'chat-apps' })
  for (const hostOnly of ['projects', 'editor', 'shortcuts']) assert.deepEqual(routes[hostOnly], { kind: 'menu' })
  assert.deepEqual(settingsRouteFor('no-such-section'), { kind: 'menu' })
  assert.deepEqual(settingsRouteFor(undefined), { kind: 'menu' })
  // Inherited object keys are not sections.
  assert.deepEqual(settingsRouteFor('toString'), { kind: 'menu' })
})

test('every desktop section has a name on the phone, and Customize opens on the More tab', () => {
  // A connector that is on but signed out asks for Customize, which the phone keeps on its More tab, not in its menu.
  assert.equal(sectionLabel('connectors'), 'Customize')
  assert.deepEqual(settingsHref('connectors', 'Services'), {
    pathname: '/customize',
    params: { section: 'connectors' },
  })
  for (const entry of SETTINGS_MENU) assert.equal(typeof sectionLabel(entry.id), 'string')
  assert.equal(sectionLabel('no-such-section'), 'Settings')
})

test('a settings link opens the mapped screen and keeps the setting it names', () => {
  assert.deepEqual(settingsHref('git', 'Automatic pull'), {
    pathname: '/settings/[section]',
    params: { section: 'git', target: 'Automatic pull' },
  })
  assert.deepEqual(settingsHref('accounts'), { pathname: '/settings/[section]', params: { section: 'account' } })
  assert.equal(settingsHref('usage'), '/usage')
  assert.deepEqual(settingsHref('connectors'), { pathname: '/customize', params: { section: 'connectors' } })
  assert.deepEqual(settingsHref('skills'), { pathname: '/customize', params: { section: 'skills' } })
  assert.equal(settingsHref('editor'), '/settings')
})

test('request_action opens desktop section ids the phone keeps under another page, and the menu for the rest', () => {
  const where = {
    viewerHere: false,
    threadReachable: false,
    knownSection: (id) => settingsRouteFor(id).kind !== 'menu',
  }
  const open = (section) => actionPlaceStep({ kind: 'settings', section }, where)
  assert.deepEqual(open('accounts'), { kind: 'settings', section: 'accounts' })
  assert.deepEqual(open('skills'), { kind: 'settings', section: 'skills' })
  assert.deepEqual(open('notifications'), { kind: 'settings', section: 'notifications' })
  assert.deepEqual(open('shortcuts'), { kind: 'settings', section: null })
})

test('search finds a page by its name first, then its settings, in English or the phone’s language', () => {
  const git = searchSettings('git', null)
  assert.deepEqual(git[0], { section: 'git', title: 'Git', page: true })
  assert.ok(git.slice(1).some((hit) => hit.section === 'git' && !hit.page))
  const indonesian = (text) => (text === 'Automatic pull' ? 'Tarik otomatis' : text)
  assert.ok(searchSettings('tarik otomatis', null, indonesian).some((hit) => hit.title === 'Automatic pull'))
  // Every word must match, in any order.
  assert.ok(searchSettings('pull automatic', null).some((hit) => hit.title === 'Automatic pull'))
  assert.deepEqual(searchSettings('pull zzzz', null), [])
  // Customize left Settings, so search no longer leads there.
  assert.ok(!searchSettings('mcp', null).some((hit) => 'section' in hit && hit.section === 'connectors'))
})

test('the desktop’s thread and goal settings the phone gained show only when the host has them', () => {
  const paths = (section, settings) =>
    visibleGroups(section, settings).flatMap((group) => group.rows.map((row) => row.path))
  assert.deepEqual(paths('threads', [setting('threadsPerRequest', 8)]), ['threadsPerRequest'])
  assert.deepEqual(paths('threads', []), [])
  const goals = paths('goals', [setting('goals.native', true), setting('goals.providerOverrides.cursor', 'default')])
  assert.deepEqual(goals, ['goals.native', 'goals.providerOverrides.cursor'])
  const cursor = SETTINGS_ROWS.goals.flatMap((group) => group.rows).find((row) => row.path.endsWith('.cursor'))
  assert.equal(cursor.whenUnset, 'default')
  assert.equal(cursor.options[0].value, 'default')
  const turns = SETTINGS_ROWS.goals.flatMap((group) => group.rows).find((row) => row.path === 'goals.maxTurns')
  assert.deepEqual(turns.custom, { min: 1, max: 1000 })
})

test('a change shows at once, and a refused change rolls back only its own setting with an error', async () => {
  const shown = []
  const failures = []
  const saved = []
  let refuse = false
  let release
  const host = async (method, edits) => {
    if (method !== 'settings.app.patch') throw new Error('unexpected')
    if (refuse) {
      await new Promise((resolve) => (release = resolve))
      throw new Error('Setting changed elsewhere: autoPull. Reload before saving.')
    }
    return snapshot(...edits.map((edit) => setting(edit.path, edit.value)), setting('other', 'b'))
  }
  const saver = settingsSaver(() => host, {
    show: (next) => shown.push(next.settings.map((entry) => [entry.path, entry.value])),
    saved: (values, before, undoing) => saved.push({ values, before, undoing }),
    failed: (error) => failures.push(error.message),
  })
  saver.loaded(snapshot(setting('autoPull', true), setting('other', 'a')))
  assert.equal(shown.length, 1)

  refuse = true
  const refused = saver.save([['autoPull', false]])
  // Optimistic: the new value is on screen before the host answers.
  assert.equal(saver.read('autoPull'), false)
  // A snapshot arriving while the change is on its way does not overwrite it.
  saver.loaded(snapshot(setting('autoPull', true), setting('other', 'z')))
  assert.equal(saver.read('autoPull'), false)
  assert.equal(saver.read('other'), 'a')
  while (!release) await new Promise((resolve) => setImmediate(resolve))
  release()
  await refused
  assert.equal(saver.read('autoPull'), true, 'the refused change snaps back to what the host confirmed')
  assert.equal(saver.read('other'), 'a', 'settings the change did not touch stay as they were')
  assert.deepEqual(failures, ['Setting changed elsewhere: autoPull. Reload before saving.'])
  assert.deepEqual(saved, [])

  refuse = false
  await saver.save([['other', 'c']])
  assert.equal(saver.read('other'), 'c')
  assert.deepEqual(saved, [{ values: [['other', 'c']], before: [['other', 'a']], undoing: false }])
})

test('a change made after the page turned to another host is not saved against the old one', async () => {
  const failures = []
  let patched = false
  const saver = settingsSaver(
    () => async () => {
      patched = true
      return snapshot()
    },
    { show() {}, saved() {}, failed: (error) => failures.push(error.message) },
  )
  saver.loaded(snapshot(setting('autoPull', true)))
  const pending = saver.save([['autoPull', false]])
  saver.reset()
  await pending
  assert.equal(patched, false)
  assert.equal(failures.length, 1)
  // With nothing loaded, a save does nothing.
  await saver.save([['autoPull', true]])
  assert.equal(patched, false)
})

test('links follow sections folded into others and rows that moved pages', () => {
  // Account holds only the Ramu account; Providers holds each provider's logins with its on or off and version.
  assert.deepEqual(settingsRouteFor('providers'), { kind: 'section', section: 'providers' })
  assert.deepEqual(settingsRouteFor('account'), { kind: 'section', section: 'account' })
  // The old Accounts id opens Account, or Providers when the link names one of its rows.
  assert.deepEqual(settingsRouteFor('accounts'), { kind: 'section', section: 'account' })
  for (const target of ['Ramu account', 'Copy settings'])
    assert.deepEqual(settingsRouteFor('accounts', target), { kind: 'section', section: 'account' })
  for (const target of [
    'Provider logins',
    'Providers',
    'Provider binaries',
    'Check provider updates',
    'Provider update notifications',
  ])
    assert.deepEqual(settingsRouteFor('accounts', target), { kind: 'section', section: 'providers' })
  assert.deepEqual(settingsHref('accounts', 'Provider logins'), {
    pathname: '/settings/[section]',
    params: { section: 'providers', target: 'Provider logins' },
  })
  const menu = SETTINGS_SECTIONS.map((entry) => entry.id)
  assert.equal(menu.indexOf('providers'), menu.indexOf('account') + 1)
  assert.deepEqual(
    SETTINGS_SECTIONS.find((entry) => entry.id === 'providers'),
    { id: 'providers', group: 'You', scope: 'host', label: 'Providers' },
  )
  // A goal row a link still files under What Ramu can do opens Goals and advisor.
  assert.deepEqual(settingsRouteFor('workflows', 'Automatic goals'), { kind: 'section', section: 'goals' })
  assert.deepEqual(settingsRouteFor('workflows'), { kind: 'section', section: 'workflows' })
})

test('rows take the shared catalog’s wording, Automatic goals is a switch and quiet hours one range row', () => {
  const all = Object.values(SETTINGS_ROWS).flatMap((groups) => groups.flatMap((group) => group.rows))
  const row = (path) => all.find((entry) => entry.path === path)
  const mode = row('goals.mode')
  assert.equal(mode.kind, 'toggle')
  assert.deepEqual(mode.values, { on: 'auto', off: 'manual' })
  assert.equal(row('goals.maxTurns').title, 'Steps a goal can take on its own')
  assert.equal(row('busyMessageAction'), undefined, 'its own scoped row draws it')
  for (const gone of ['warmHelpers', 'modelCatalogLookups', 'titleModel']) assert.equal(row(gone), undefined, gone)
  assert.ok(row('intelligence.maintenanceModel').alsoSets.includes('titleModel'))
  assert.equal(row('notifications.quietHours.enabled').kind, 'range')
  assert.equal(row('notifications.quietHours.start'), undefined)
})

test('Chats on the phone turns chat in Ramu on or off, and Cleanup holds every limit in the desktop’s words', () => {
  const rows = SETTINGS_ROWS['chat-apps'].flatMap((group) => group.rows)
  assert.deepEqual(
    rows.map((row) => [row.path, row.kind, row.title]),
    [['inAppChat', 'toggle', 'Chat in Ramu']],
  )
  const cleanup = SETTINGS_ROWS.threads.find((group) => group.title === 'Cleanup').rows
  assert.deepEqual(
    cleanup.map((row) => row.title),
    [
      'Archive done threads after',
      'Delete archived threads after',
      'Clear tool details after',
      'Remove finished worktrees after',
      'Clear build caches after',
      'Delete merged branches',
      'Keep chat history for',
      'Delete old screenshots and recordings after',
      'Delete old app files after',
      'Empty Ramu’s trash after',
      'Archive unused memories after',
      'Archive unused skills after',
    ],
  )
  assert.deepEqual(
    cleanup[0].options.map((option) => option.label),
    ['3 days', '7 days', '14 days', '30 days', 'Never'],
  )
  assert.ok(cleanup.every((row) => !row.advanced))
  // A host from before chats in the app offers no switch, so the page shows none.
  assert.deepEqual(visibleGroups('chat-apps', [setting('autoTitles', true)]), [])
  assert.equal(visibleGroups('chat-apps', [setting('inAppChat', true)])[0].rows.length, 1)
})
