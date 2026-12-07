import { test } from 'node:test'
import assert from 'node:assert/strict'
import { topicSettingsChange, topicSettingsForm, topicUndoChange } from '../src/runtime/ramuTopics.ts'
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

test('undoing a saved change puts back only what it replaced', () => {
  const open = topic({
    icon: '🚀',
    projects: [
      { id: 'p1', name: 'ramu' },
      { id: 'x', name: 'other', host: 'h2' },
    ],
    model: { provider: 'claude', model: 'opus' },
  })
  assert.deepEqual(topicUndoChange(open, { icon: '🐛' }), { icon: '🚀' })
  assert.deepEqual(topicUndoChange(open, { title: 'Bugs', model: null }), {
    title: 'Release',
    model: { provider: 'claude', model: 'opus' },
  })
  assert.deepEqual(topicUndoChange(open, { projectIds: ['p2', 'p1'] }), { projectIds: ['p1'] })
  assert.deepEqual(topicUndoChange(topic(), { icon: '🐛', instructions: 'x' }), { icon: null, instructions: '' })
})
