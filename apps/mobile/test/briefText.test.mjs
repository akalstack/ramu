import { test } from 'node:test'
import assert from 'node:assert/strict'
import { briefItemMeta } from '../src/runtime/briefText.ts'

const english = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key]))
const item = (extra = {}) => ({ taskId: 't', title: 'T', project: 'shop', at: 0, kind: 'finished', ...extra })

test('a finished row says its outcome and where its work went instead of a bare "Finished"', () => {
  assert.equal(
    briefItemMeta(item({ outcome: 'All four fixes landed.', delivered: { via: 'pull-request', number: 12 } }), english),
    'shop · PR #12 open · All four fixes landed.',
  )
  assert.equal(
    briefItemMeta(item({ delivered: { via: 'merged', branch: 'main', commit: 'abcdef1234' } }), english),
    'shop · Landed on main as abcdef1',
  )
  assert.equal(briefItemMeta(item({ project: null }), english), 'Finished')
})

test('a row names its host only when given one, and says what a waiting thread needs', () => {
  assert.equal(
    briefItemMeta(item({ kind: 'waiting', blocker: 'approval' }), english, 'mini'),
    'shop · mini · Needs approval',
  )
  assert.equal(briefItemMeta(item({ kind: 'failed' }), english), 'shop · Failed')
})
