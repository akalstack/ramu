import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EVERYTHING, topicChips, topicSettingsChange, topicSettingsForm } from '../src/runtime/ramuTopics.ts'
import { transcript } from '../src/runtime/transcript.ts'

const topic = (over = {}) => ({
  id: 't1',
  title: 'Release',
  icon: undefined,
  channels: [],
  projects: [],
  instructions: undefined,
  model: undefined,
  ...over,
})

test('Everything leads the row and is never editable; topics follow in the host’s order with their marks', () => {
  const chips = topicChips(
    [
      topic({ id: 'a', title: 'Release', icon: ' 🚀 ' }),
      topic({
        id: 'b',
        title: 'Support',
        channels: [{ channelId: 'c', conversationId: 'x', thread: '', name: 'Help' }],
      }),
      topic({ id: 'c', title: 'Plain', icon: '  ' }),
    ],
    { main: 2, topics: { b: 1 } },
  )
  assert.deepEqual(
    chips.map((chip) => [chip.key, chip.label, chip.emoji ?? null, chip.channel, chip.badge, chip.editable]),
    [
      [EVERYTHING, 'Everything', null, false, 2, false],
      ['a', 'Release', '🚀', false, 0, true],
      ['b', 'Support', null, true, 1, true],
      ['c', 'Plain', null, false, 0, true],
    ],
  )
  // Only Everything's label is the app's own copy, so only it is translated.
  assert.deepEqual(
    chips.map((chip) => chip.copy),
    [true, false, false, false],
  )
})

test('with no topics the row still offers Everything alone', () => {
  assert.deepEqual(
    topicChips([], { main: 0, topics: {} }).map((chip) => chip.key),
    [EVERYTHING],
  )
})

test('settings save only what changed; the chosen default project leads this host’s projects', () => {
  const open = topic({
    projects: [
      { id: 'p1', name: 'One' },
      { id: 'far', name: 'Far', host: 'other' },
      { id: 'p2', name: 'Two' },
    ],
    instructions: 'Ship it',
    icon: '🚀',
    model: { provider: 'claude', model: 'opus' },
  })
  const form = topicSettingsForm(open)
  assert.equal(form.defaultProject, 'p1')
  assert.deepEqual(topicSettingsChange(open, form), {})
  assert.deepEqual(topicSettingsChange(open, { ...form, defaultProject: 'p2' }), { projectIds: ['p2', 'p1'] })
  assert.deepEqual(topicSettingsChange(open, { ...form, icon: ' ', model: null, title: '  ' }), {
    icon: null,
    model: null,
  })
  assert.deepEqual(topicSettingsChange(open, { ...form, title: ' Ship ', instructions: ' Ship it ' }), {
    title: 'Ship',
  })
})

test('a “Moved to the topic” line carries the topic it opens', () => {
  const items = transcript([{ kind: 'topic-moved', topicId: 't9', title: 'Release' }], [1])
  const note = items.find((item) => item.kind === 'note')
  assert.equal(note?.topicId, 't9')
})
