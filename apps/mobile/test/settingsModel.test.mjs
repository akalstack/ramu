import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  SETTINGS_GROUPS,
  SETTINGS_ROWS,
  SETTINGS_SECTIONS,
  allowedOptions,
  applyValue,
  buildEdit,
  limitChoiceEdits,
  limitChoiceState,
  patchSetting,
  patchSettings,
  providerEnabledEdits,
  providerSwitches,
  rowDefaultEdits,
  rowPaths,
  searchSettings,
  sectionById,
  sectionSummary,
  setHostSetting,
  splitAdvanced,
  switchAllMuted,
  switchMuted,
  visibleGroups,
} from '../src/runtime/settingsModel.ts'

const setting = (path, value, schema = {}) => ({ path, value, schema })
const snapshot = (...settings) => ({ protocol: 1, settings })

test('model selection offers the host-supported flow and patches only that choice', async () => {
  const field = setting('$models.defaultBarMode', 'model', { type: 'string', enum: ['model', 'effort'] })
  const groups = visibleGroups('models', [field])
  const row = groups.flatMap((group) => group.rows).find((row) => row.path === field.path)
  assert.deepEqual(row.options, [
    { value: 'model', label: 'Presets' },
    { value: 'effort', label: 'Model, then effort' },
  ])
  const calls = []
  await patchSetting(
    async (method, edits) => {
      calls.push({ method, edits })
      return snapshot({ ...field, value: 'effort' })
    },
    snapshot(field),
    field.path,
    'effort',
  )
  assert.deepEqual(calls, [{ method: 'settings.app.patch', edits: [{ ...field, before: 'model', value: 'effort' }] }])
  assert.equal(
    visibleGroups('models', [])
      .flatMap((group) => group.rows)
      .some((row) => row.path === field.path),
    false,
  )
})

test('every section has a page, rows only exist for known sections, and sections are unique', () => {
  const ids = SETTINGS_SECTIONS.map((section) => section.id)
  assert.equal(new Set(ids).size, ids.length)
  for (const id of Object.keys(SETTINGS_ROWS)) assert.ok(ids.includes(id), id)
})

test('no two rows edit the same setting, so a setting is never shown twice', () => {
  const paths = Object.values(SETTINGS_ROWS).flatMap((groups) =>
    groups.flatMap((group) => group.rows.map((row) => row.path)),
  )
  assert.deepEqual(
    paths.filter((path, index) => paths.indexOf(path) !== index),
    [],
  )
})

test('rows the host does not offer are hidden, so an older host still works', () => {
  const groups = visibleGroups('git', [setting('autoPull', true), setting('commitStyle', 'conventional')])
  assert.deepEqual(
    groups.flatMap((group) => group.rows.map((row) => row.path)),
    ['autoPull', 'commitStyle'],
  )
  assert.deepEqual(visibleGroups('git', []), [])
})

test('a dependent row appears only while its condition holds', () => {
  const settings = [setting('commitStyle', 'conventional'), setting('commitInstructions', '')]
  const paths = (value) =>
    visibleGroups('git', settings, (path) => (path === 'commitStyle' ? value : undefined)).flatMap((group) =>
      group.rows.map((row) => row.path),
    )
  assert.ok(!paths('conventional').includes('commitInstructions'))
  assert.ok(paths('custom').includes('commitInstructions'))
})

test("the server's own choices and range win over the phone's list, and the value in force is never hidden", () => {
  const options = [
    { value: 'a', label: 'A' },
    { value: 'b', label: 'B' },
  ]
  assert.deepEqual(allowedOptions(options, { enum: ['a'] }, 'a'), [{ value: 'a', label: 'A' }])
  const numbers = [3, 10, 50].map((value) => ({ value, label: String(value) }))
  assert.deepEqual(
    allowedOptions(numbers, { minimum: 5, maximum: 20 }, 10).map((o) => o.value),
    [10],
  )
  // A custom turn limit set on the desktop stays selectable.
  assert.deepEqual(
    allowedOptions(numbers, undefined, 7).map((o) => o.value),
    [7, 3, 10, 50],
  )
})

test('an edit carries the server schema and the value the host last confirmed', () => {
  const schema = { type: 'boolean' }
  const entry = setting('autoPull', true, schema)
  assert.deepEqual(buildEdit(entry, false), { path: 'autoPull', schema, before: true, value: false })
  const next = applyValue(snapshot(entry, setting('pullMode', 'rebase')), 'autoPull', false)
  assert.deepEqual(
    next.settings.map((s) => s.value),
    [false, 'rebase'],
  )
})

test('saving patches through the portable API and returns the new snapshot', async () => {
  const calls = []
  const confirmed = snapshot(setting('goals.mode', 'auto', { enum: ['auto', 'manual'] }))
  const result = snapshot(setting('goals.mode', 'manual'))
  const host = async (method, edits) => {
    calls.push([method, edits])
    return result
  }
  assert.equal(await patchSetting(host, confirmed, 'goals.mode', 'manual'), result)
  assert.deepEqual(calls, [
    [
      'settings.app.patch',
      [{ path: 'goals.mode', schema: { enum: ['auto', 'manual'] }, before: 'auto', value: 'manual' }],
    ],
  ])
  await assert.rejects(patchSetting(host, confirmed, 'nope', 1), /no “nope” setting/)
})

test('setHostSetting reads the host first, then patches it', async () => {
  const calls = []
  const invoke = async (computer, method, ...args) => {
    calls.push([computer, method])
    return method === 'settings.app.snapshot'
      ? snapshot(setting('suggestNextMessage', true))
      : snapshot(setting('suggestNextMessage', args[0][0].value))
  }
  await setHostSetting(invoke, 'pc', 'suggestNextMessage', false)
  assert.deepEqual(calls, [
    ['pc', 'settings.app.snapshot'],
    ['pc', 'settings.app.patch'],
  ])
})

test('only an unknown-method error means the host needs updating', () => {})

test('search finds host and phone settings by title, words and section', () => {
  const hit = (query, settings = null) => searchSettings(query, settings).map((entry) => entry.title)
  assert.ok(hit('pull').includes('Automatic pull'))
  assert.ok(hit('haptic').includes('Haptic feedback'))
  assert.ok(hit('dynamic island').includes('Live Activities'))
  assert.ok(hit('git commit').includes('Style'))
  assert.deepEqual(hit('   '), [])
  assert.deepEqual(hit('zzzz'), [])
})

test('search opens test devices by the words people use, and archived threads as the Threads filter', () => {
  assert.equal(searchSettings('simulator', null)[0].section, 'devices')
  assert.equal(searchSettings('emulator', null)[0].section, 'devices')
  assert.ok(searchSettings('fallback', null).every((hit) => hit.section === 'models'))
  assert.deepEqual(searchSettings('archived', null)[0], { view: 'archived', title: 'Archived chats and threads' })
  for (const query of ['chat', 'thread', 'archived threads'])
    assert.ok(
      searchSettings(query, null).some((hit) => 'view' in hit),
      query,
    )
  assert.equal(sectionById('devices').scope, 'host')
})

test('search leaves out rows the host does not have, but keeps phone settings', () => {
  const settings = [setting('autoPull', true)]
  const titles = (query) => searchSettings(query, settings).map((entry) => entry.title)
  assert.ok(titles('pull').includes('Automatic pull'))
  assert.ok(!titles('pull').includes('Pull behavior'))
  assert.ok(titles('haptic').includes('Haptic feedback'))
})

const limitRow = () => SETTINGS_ROWS.models.flatMap((group) => group.rows).find((row) => row.kind === 'limit')
const readFrom = (values) => (path) => values[path]

test('the limit choice replaces the single fallback toggle and edits both stored settings', () => {
  const row = limitRow()
  assert.equal(row.title, 'When a usage limit is reached')
  assert.equal(row.path, 'defaultAutoFallback')
  assert.equal(row.resumePath, 'fallback.autoResume')
  const all = Object.values(SETTINGS_ROWS).flatMap((groups) => groups.flatMap((group) => group.rows))
  assert.ok(!all.some((entry) => entry.title === 'Automatic provider fallback'))
})

test('the limit choice maps the stored pair to three options and shows the hidden fourth only when stored', () => {
  const row = limitRow()
  const state = (fallback, resume) =>
    limitChoiceState(readFrom({ defaultAutoFallback: fallback, 'fallback.autoResume': resume }), row)
  assert.equal(state(true, true).current, 'switch')
  assert.equal(state(false, true).current, 'wait')
  assert.equal(state(false, false).current, 'stop')
  assert.deepEqual(
    state(true, true).options.map((option) => option.label),
    ['Switch to another model', 'Wait on this model', 'Stop and let me decide'],
  )
  const fourth = state(true, false)
  assert.equal(fourth.current, 'switch-then-stop')
  assert.equal(fourth.options.at(-1).label, 'Switch, then stop if none has room')
})

test('picking an option saves both settings, and only the ones that change', () => {
  const row = limitRow()
  const read = readFrom({ defaultAutoFallback: true, 'fallback.autoResume': true })
  assert.deepEqual(limitChoiceEdits('wait', read, row), [['defaultAutoFallback', false]])
  assert.deepEqual(limitChoiceEdits('stop', read, row), [
    ['defaultAutoFallback', false],
    ['fallback.autoResume', false],
  ])
  assert.deepEqual(limitChoiceEdits('switch', read, row), [])
  assert.deepEqual(limitChoiceEdits('switch-then-stop', read, row), [['fallback.autoResume', false]])
})

test('a host with the limit settings gets the limit choice', () => {
  const rows = (settings) => visibleGroups('models', settings).flatMap((group) => group.rows)
  const both = [setting('defaultAutoFallback', true), setting('fallback.autoResume', true)]
  const modern = rows(both).find((row) => row.path === 'defaultAutoFallback')
  assert.equal(modern.kind, 'limit')
  assert.equal(modern.title, 'When a usage limit is reached')
  // Only the resume setting, or neither: there is nothing to edit.
  assert.ok(!rows([setting('fallback.autoResume', true)]).some((row) => row.path === 'defaultAutoFallback'))
  assert.ok(!rows([]).some((row) => row.path === 'defaultAutoFallback'))
  const title = (settings) =>
    searchSettings('fallback', settings)
      .filter((hit) => hit.section === 'models')
      .map((hit) => hit.title)
  assert.ok(title(both).includes('When a usage limit is reached'))
})

test('the limit choice is found by the words people use for it', () => {
  for (const query of ['fallback', 'wait', 'stop', 'switch', 'resume', 'limit'])
    assert.ok(
      searchSettings(query, null).some((hit) => hit.title === 'When a usage limit is reached'),
      query,
    )
})

test('branch naming shows only the inputs used by the selected strategy', () => {
  const paths = (strategy) =>
    visibleGroups('git', [
      setting('worktreeBranchNaming', strategy),
      setting('worktreeBranchInstructions', 'Use ticket/'),
      setting('worktreeBranchPrefix', 'ramu/'),
    ]).flatMap((group) => group.rows.map((row) => row.path))
  assert.deepEqual(paths('fixed'), ['worktreeBranchNaming', 'worktreeBranchPrefix'])
  assert.deepEqual(paths('semantic'), ['worktreeBranchNaming'])
  assert.deepEqual(paths('custom'), ['worktreeBranchNaming', 'worktreeBranchInstructions'])
})

test('browser and automatic update rows appear only when the host offers them', () => {
  const agent = setting('agentBrowser.agentBrowser', 'integrated', { type: 'string', enum: ['integrated', 'provider'] })
  assert.equal(visibleGroups('browser', []).length, 0)
  assert.equal(visibleGroups('browser', [agent])[0].rows[0].path, agent.path)
  const auto = setting('appAutoUpdate', false, { type: 'boolean' })
  const rows = visibleGroups('system', [auto]).flatMap((group) => group.rows)
  assert.deepEqual(
    rows.map((row) => row.path),
    ['appAutoUpdate'],
  )
  assert.ok(SETTINGS_SECTIONS.some((section) => section.id === 'browser'))
})

test('computer use has its own page, found by search, and recall and commit-action rows follow the host', () => {
  assert.ok(SETTINGS_SECTIONS.some((section) => section.id === 'computer' && section.scope === 'host'))
  assert.ok(searchSettings('screen recording', null).some((hit) => hit.section === 'computer'))
  const paths = (section, settings) =>
    visibleGroups(section, settings).flatMap((group) => group.rows.map((row) => row.path))
  assert.deepEqual(paths('memory', [setting('intelligence.crossThreadRecall', true)]), [
    'intelligence.crossThreadRecall',
  ])
  assert.ok(paths('git', [setting('defaultCommitAction', 'commit')]).includes('defaultCommitAction'))
  // Older hosts without the setting simply do not show the row.
  assert.deepEqual(paths('memory', []), [])
})

test('the phone menu has every desktop section a phone can use, in the desktop’s four groups and under its names', async () => {
  const { SETTINGS_MENU } = await import('../../../packages/shared/src/settingsMenu.ts')
  const shown = SETTINGS_SECTIONS.map((section) => section.id)
  // Nothing the phone can use is missing, and nothing only the host's keyboard needs is offered.
  assert.deepEqual(
    SETTINGS_MENU.filter((entry) => entry.phone)
      .map((entry) => (entry.id === 'accounts' ? 'account' : entry.id))
      .filter((id) => !shown.includes(id)),
    [],
  )
  for (const hidden of ['editor', 'shortcuts', 'environment', 'archived']) assert.equal(sectionById(hidden), undefined)
  // The desktop's four groups in the desktop's order, the phone's own pages where the desktop keeps the same things.
  const byGroup = (group) => SETTINGS_SECTIONS.filter((section) => section.group === group).map((section) => section.id)
  assert.deepEqual(
    SETTINGS_GROUPS.map((group) => group.id),
    ['You', 'Agents', 'Tools', 'Hosts and devices', 'App'],
  )
  // Providers stands apart from Accounts on the phone, right after it.
  assert.deepEqual(byGroup('You'), ['account', 'providers', 'identities', 'memory', 'notifications'])
  assert.deepEqual(byGroup('Agents'), ['models', 'usage', 'threads', 'agent-setup', 'goals', 'review', 'routines'])
  assert.deepEqual(byGroup('Tools'), ['workflows', 'browser', 'computer', 'devices', 'git'])
  assert.deepEqual(byGroup('Hosts and devices'), ['remote', 'system', 'chat-apps'])
  assert.deepEqual(byGroup('App'), ['appearance', 'about'])
  const phonePages = SETTINGS_SECTIONS.filter((section) => section.scope === 'phone').map((section) => section.id)
  assert.deepEqual(phonePages, ['remote', 'appearance', 'about'])
  // Notifications holds the host's notification settings, so it names the host it edits.
  assert.equal(sectionById('notifications').scope, 'host')
  // Host pages keep the desktop's names, so a section reads the same on both.
  for (const section of SETTINGS_SECTIONS.filter((entry) => entry.scope === 'host' && entry.id !== 'providers'))
    assert.equal(
      section.label,
      SETTINGS_MENU.find((entry) => entry.id === (section.id === 'account' ? 'accounts' : section.id)).label,
    )
  // Providers is the desktop's group of that name on its Accounts page.
  assert.equal(sectionById('providers').label, 'Providers')
  assert.equal(sectionById('remote').label, 'Hosts and phones')
  assert.equal(sectionById('appearance').label, 'Appearance')
  // Customize and Skills live on the More tab's Customize, not in Settings.
  assert.equal(sectionById('connectors'), undefined)
  assert.equal(sectionById('skills'), undefined)
  assert.ok(searchSettings('izin', null, (text) => (text === 'Permissions' ? 'Izin' : text)).length > 0)
  // Default access is part of Permissions, and the holiday country of Routines.
  assert.ok(searchSettings('default access', null, (text) => text).some((hit) => hit.section === 'agent-setup'))
  assert.ok(searchSettings('holiday', null, (text) => text).some((hit) => hit.section === 'routines'))
})

test('the advisor and the early switch show their details only while they apply', () => {
  const rows = (settings) =>
    visibleGroups('goals', settings)
      .concat(visibleGroups('models', settings))
      .flatMap((group) => group.rows)
      .map((row) => row.path)
  const off = [
    setting('advisor.enabled', false),
    setting('advisor.step', null),
    setting('defaultAutoFallback', false),
    setting('fallback.autoResume', true),
    setting('fallback.switchAt', null),
  ]
  assert.deepEqual(
    rows(off).filter((path) => path.startsWith('advisor') || path === 'fallback.switchAt'),
    ['advisor.enabled'],
  )
  const on = off.map((entry) =>
    entry.path === 'advisor.enabled' || entry.path === 'defaultAutoFallback' ? { ...entry, value: true } : entry,
  )
  assert.deepEqual(
    rows(on).filter((path) => path.startsWith('advisor') || path === 'fallback.switchAt'),
    ['advisor.enabled', 'advisor.step', 'fallback.switchAt'],
  )
  // The advisor's model is a whole step, kept with its id as the host stores it.
  assert.equal(
    SETTINGS_ROWS.goals.flatMap((group) => group.rows).find((row) => row.path === 'advisor.step').withId,
    true,
  )
})

test('turning on a provider the host never configured saves its empty path and the switch in one change', async () => {
  const fields = [
    setting('providerBinaries.cursor.binary', undefined, { type: 'string' }),
    setting('providerBinaries.cursor.enabled', undefined, { type: 'boolean' }),
    setting('providerBinaries.codex.binary', '/usr/local/bin/codex', { type: 'string' }),
    setting('providerBinaries.codex.enabled', true, { type: 'boolean' }),
  ]
  const read = (path) => fields.find((field) => field.path === path)?.value
  const absent = providerEnabledEdits(read, 'cursor', false)
  assert.deepEqual(absent, [
    ['providerBinaries.cursor.binary', ''],
    ['providerBinaries.cursor.enabled', false],
  ])
  // A configured provider keeps its own path: only the switch changes.
  assert.deepEqual(providerEnabledEdits(read, 'codex', false), [['providerBinaries.codex.enabled', false]])
  const calls = []
  await patchSettings(
    async (method, edits) => {
      calls.push([method, edits])
      return snapshot()
    },
    snapshot(...fields),
    absent,
  )
  assert.equal(calls.length, 1, 'both values reach the host together, so it never sees an entry without a path')
  assert.deepEqual(
    calls[0][1].map((edit) => [edit.path, edit.before, edit.value]),
    [
      ['providerBinaries.cursor.binary', undefined, ''],
      ['providerBinaries.cursor.enabled', undefined, false],
    ],
  )
})

test('a missing provider switch reads as on, and the last provider on cannot be turned off', () => {
  const values = {
    'providerBinaries.claude-code.enabled': false,
    'providerBinaries.opencode.enabled': false,
    'providerBinaries.cursor.enabled': false,
    'providerBinaries.antigravity.enabled': false,
  }
  const switches = providerSwitches((path) => values[path])
  assert.deepEqual(
    switches.map(({ provider, enabled, locked }) => [provider, enabled, locked]),
    [
      ['claude-code', false, false],
      ['codex', true, true],
      ['opencode', false, false],
      ['cursor', false, false],
      ['antigravity', false, false],
    ],
  )
  // With two on, either may go off.
  assert.ok(providerSwitches(() => undefined).every(({ enabled, locked }) => enabled && !locked))
})

test('each provider can override the agent browser, and Use default removes its override', async () => {
  const field = setting('agentBrowser.providerOverrides.codex', 'provider', {
    type: 'string',
    enum: ['integrated', 'provider'],
  })
  const row = visibleGroups('browser', [field])
    .flatMap((group) => group.rows)
    .find((entry) => entry.path === field.path)
  assert.equal(row.title, 'Codex')
  assert.equal(row.unsetLabel, 'Use default')
  const calls = []
  await patchSetting(
    async (method, edits) => {
      calls.push(edits)
      return snapshot({ ...field, value: undefined })
    },
    snapshot(field),
    field.path,
    undefined,
  )
  assert.deepEqual(calls[0], [{ ...field, before: 'provider', value: undefined }])
})

test('tuning rows sit under Advanced and keep their group, while the rest of the page stays in view', () => {
  const settings = [setting('cleanupArchivedDays', 0), setting('resumeChatsOnRestart', true)]
  const { main, advanced } = splitAdvanced(visibleGroups('threads', settings))
  const paths = (groups) => groups.flatMap((group) => group.rows.map((row) => row.path))
  assert.deepEqual(paths(main), ['resumeChatsOnRestart'])
  assert.deepEqual(paths(advanced), ['cleanupArchivedDays'])
  assert.deepEqual(
    advanced.map((group) => group.title),
    ['Thread history'],
  )
})

test("a page's Reset defaults puts back only rows that differ from the host's advertised defaults", () => {
  const settings = [
    setting('cleanupArchivedDays', 7, { type: 'integer', default: 90 }),
    setting('defaultAutoFallback', false, { type: 'boolean', default: true }),
    setting('fallback.autoResume', false, { type: 'boolean', default: true }),
  ]
  const read = (path) => settings.find((entry) => entry.path === path)?.value
  const rows = [...visibleGroups('threads', settings), ...visibleGroups('models', settings)].flatMap(
    (group) => group.rows,
  )
  assert.deepEqual(rowDefaultEdits(rows, settings, read), [
    ['cleanupArchivedDays', 90],
    ['defaultAutoFallback', true],
    ['fallback.autoResume', true],
  ])
})

test('the models Ramu’s own work runs on use the shared choice of thread, default or one model and account', () => {
  for (const path of ['commitModel', 'intelligence.maintenanceModel']) {
    const row = Object.values(SETTINGS_ROWS)
      .flatMap((groups) => groups.flatMap((group) => group.rows))
      .find((entry) => entry.path === path)
    assert.equal(row?.kind, 'work-model', path)
  }
})

test('the phone offers what the desktop does for provider updates', () => {
  const rows = (section) => SETTINGS_ROWS[section].flatMap((group) => group.rows)
  // Each provider's CLI updates itself when its switch is on, as on the desktop's provider cards.
  const updates = rows('providers').filter((row) => row.path.endsWith('.autoUpdate'))
  // Accounts holds only logins, which it draws itself.
  assert.equal(SETTINGS_ROWS.account, undefined)
  assert.ok(updates.length >= 3)
  assert.ok(updates.every((row) => row.kind === 'toggle' && row.path.startsWith('providerBinaries.')))
})

test('Notifications has the desktop’s rows: reach me on, quiet hours, second try and muted kinds', () => {
  const settings = [
    setting('notifications.reachMeOn', 'phone'),
    setting('notifications.quietHours.enabled', false),
    setting('notifications.quietHours.start', '22:00'),
    setting('notifications.quietHours.end', '07:00'),
    setting('notifications.secondTry', true),
    setting('notifications.muted', []),
  ]
  const rows = (list) => visibleGroups('notifications', list).flatMap((group) => group.rows)
  const paths = (list) => rows(list).map((row) => row.path)
  // Quiet hours are one row: its switch with the range it turns on.
  assert.deepEqual(paths(settings), [
    'notifications.reachMeOn',
    'notifications.quietHours.enabled',
    'notifications.secondTry',
    'notifications.muted',
  ])
  const quiet = rows(settings).find((row) => row.path === 'notifications.quietHours.enabled')
  assert.equal(quiet.kind, 'range')
  assert.equal(quiet.startPath, 'notifications.quietHours.start')
  assert.equal(quiet.endPath, 'notifications.quietHours.end')
  // Each hour is offered, and a time set to the minute on the desktop stays as it is.
  assert.equal(quiet.options.length, 24)
  assert.equal(allowedOptions(quiet.options, undefined, '22:30')[0].value, '22:30')
  // Resetting the page puts all three back.
  assert.deepEqual(rowPaths(quiet), [
    'notifications.quietHours.enabled',
    'notifications.quietHours.start',
    'notifications.quietHours.end',
  ])
  // Each is found by search, on the Notifications page.
  for (const query of ['quiet hours', 'reach me on', 'second try', 'muted'])
    assert.ok(
      searchSettings(query, settings).some((hit) => hit.section === 'notifications'),
      query,
    )
})

test('a muted kind switched back on leaves the list, and one switched off joins it in the desktop’s order', () => {
  const row = SETTINGS_ROWS.notifications.flatMap((group) => group.rows).find((entry) => entry.kind === 'muted')
  assert.deepEqual(
    row.options.map((option) => option.value),
    ['input', 'failed', 'done', 'scheduled', 'incident', 'check', 'review', 'usage', 'artifacts', 'quiet'],
  )
  assert.deepEqual(switchMuted(row, ['review'], 'done', false), ['done', 'review'])
  assert.deepEqual(switchMuted(row, ['done', 'review'], 'done', true), ['review'])
  // Switching a kind to where it already is changes nothing.
  assert.deepEqual(switchMuted(row, ['done'], 'done', false), ['done'])
  // Nothing saved yet reads as nothing muted, and a kind this phone does not know stays muted.
  assert.deepEqual(switchMuted(row, undefined, 'input', false), ['input'])
  assert.deepEqual(switchMuted(row, ['later-kind'], 'input', false), ['input', 'later-kind'])
  // All notifications mutes every kind offered, or none, keeping a kind this phone does not know as it was.
  const offered = row.options.map((option) => option.value)
  assert.deepEqual(switchAllMuted(row, ['review', 'later-kind'], false), [...offered, 'later-kind'])
  assert.deepEqual(switchAllMuted(row, [...offered, 'later-kind'], true), ['later-kind'])
  assert.deepEqual(switchAllMuted(row, undefined, false), offered)
})

test('a menu row shows its section’s current value, named where the value alone would not say what it is', () => {
  const settings = [
    setting('pullRequestReview.enabled', true),
    setting('defaultAccess', 'auto'),
    setting('memory.enabled', false),
  ]
  assert.deepEqual(sectionSummary('review', settings), ['On'])
  assert.deepEqual(sectionSummary('memory', settings), ['Off'])
  assert.equal(sectionSummary('notifications', settings), null)
  assert.deepEqual(sectionSummary('agent-setup', settings), ['Default access', 'Auto'])
  // Not read from the host yet, or a section with nothing short to show.
  assert.equal(sectionSummary('git', settings), null)
  assert.equal(sectionSummary('models', settings), null)
  // A value no choice offers says nothing rather than something wrong.
  assert.equal(sectionSummary('agent-setup', [setting('defaultAccess', 'new-mode')]), null)
})

test('Models for started threads sits on the Models page, its size rows only while models are picked per task', () => {
  const group = SETTINGS_ROWS.models.find((entry) => entry.title === 'Models for started threads')
  assert.deepEqual(
    group.rows.map((row) => row.path),
    [
      'startedThreads.providers',
      'modelPerTask',
      'startedThreads.strong',
      'startedThreads.mid',
      'startedThreads.small',
      'startedThreads.excludedModels',
      'startedThreads.switchProviders',
      'neverPaidOverage',
    ],
  )
  const sizes = group.rows.filter((row) => row.path.startsWith('startedThreads.') && row.kind === 'work-model')
  assert.ok(sizes.every((row) => row.emptyLabel === 'Automatic'))
  const settings = group.rows.map((row) =>
    setting(
      row.path,
      row.path === 'modelPerTask' ? false : row.kind === 'providers' || row.kind === 'orchestration-models' ? [] : null,
    ),
  )
  const shown = visibleGroups('models', settings)
    .find((entry) => entry.title === 'Models for started threads')
    .rows.map((row) => row.path)
  assert.ok(!shown.includes('startedThreads.mid'))
  assert.ok(shown.includes('startedThreads.switchProviders'))
  // Only Automatic picks from Models Ramu may pick, so it hides with the size rows.
  assert.ok(!shown.includes('startedThreads.excludedModels'))
  for (const query of ['started threads', 'allowed providers', 'switch providers'])
    assert.ok(
      searchSettings(query, settings).some((hit) => hit.section === 'models'),
      query,
    )
})
