import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { trayChip } from '../../../packages/shared/src/chat/trayChip.ts'
import { commandStatus } from '../../../packages/shared/src/chat/backgroundCommands.ts'

const source = (name) => readFileSync(new URL(`../src/components/${name}`, import.meta.url), 'utf8')

test('a chip shows its count, the green dot alone for live work, or the amber badge alone when it needs the person', () => {
  assert.deepEqual(trayChip({ count: 3 }), { count: 3, mark: null })
  assert.deepEqual(trayChip({ count: 6, live: true }), { count: null, mark: 'live' })
  // Needs-you wins over live work and never adds a second count.
  assert.deepEqual(trayChip({ count: 2, live: true, needsYou: true }), { count: null, mark: 'needs-you' })
  assert.deepEqual(trayChip({}), { count: null, mark: null })
})

test('the phone pills pass a fixed name and leave the count to the chip rule', () => {
  for (const name of ['ThreadServers.tsx', 'BackgroundTerminals.tsx', 'RamuFollowUps.tsx', 'BrowserNotice.tsx']) {
    const text = source(name)
    assert.doesNotMatch(text, /label=\{`\$\{[^}]+\} · \$\{/, `${name} builds "Name · N" itself`)
  }
  // The questions pill carries the badge, not "2 questions".
  assert.doesNotMatch(source('ThreadActivity.tsx'), /'\{0\} questions'/)
})

test('tray sheet rows keep Stop and Cancel in view, since a phone has no hover to reveal them', () => {
  for (const [name, action] of [
    ['BackgroundTerminals.tsx', "title={t('Stop')}"],
    ['ThreadServers.tsx', "say('Stop')"],
  ]) {
    const text = source(name)
    assert.match(text, /<ActivityItem/, `${name} draws its rows with ActivityItem`)
    const row = text.slice(text.indexOf('<ActivityItem'))
    const actions = row.slice(row.indexOf('actions='), row.indexOf('</View>'))
    assert.ok(actions.includes(action), `${name} shows its action on the row`)
  } // Follow-ups are compact rows of their own, so about six fit a screen; the cancel sits on each, beside its label.
  const followUps = source('RamuFollowUps.tsx')
  const row = followUps.slice(followUps.indexOf('{sheet.open.map('))
  assert.match(
    row.slice(0, row.indexOf("accessibilityLabel={say('Waits on')}")),
    /<IconButton[^>]*label=\{say\('Cancel follow-up'\)\}/s,
  )
})

test("a command's lead glyph says whether it runs, ended or is only last known", () => {
  const terminal = (state, extra = {}) => ({
    kind: 'terminal',
    id: 't',
    name: 'pnpm dev',
    terminal: { state, capabilities: { stop: true }, ...extra },
  })
  assert.equal(commandStatus(terminal('running'), false), 'running')
  assert.equal(commandStatus(terminal('running'), true), 'idle')
  assert.equal(commandStatus(terminal('exited'), false), 'done')
  assert.equal(commandStatus(terminal('exited', { stoppedBy: 'user' }), false), 'idle')
  assert.equal(commandStatus(terminal('failed'), false), 'failed')
  const provider = (status) => ({
    kind: 'provider',
    id: 'p',
    name: 'Build',
    task: { agentId: 'p', name: 'Build', status },
  })
  assert.equal(commandStatus(provider('completed'), false), 'done')
  assert.equal(commandStatus(provider('stopped'), false), 'idle')
})
