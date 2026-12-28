import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'
import {
  boxSnapshot,
  encodeRouteChoice,
  opensOnComposer,
  readRouteChoice,
  readRoutingSelection,
  routingSelectionKey,
  routingSnapshot,
} from '../src/runtime/routingDraft.ts'

const { draftForNewThread } = appModule('runtime/newThreadDraft')

test('keeps explicit project and Auto choices scoped to their host without falling back from a removed project', () => {
  const drafts = { [routingSelectionKey('a')]: JSON.stringify({ version: 1, auto: false, projectId: 'a:p' }) }
  assert.deepEqual(readRoutingSelection(drafts, 'a', ['a:p']), {
    auto: false,
    projectId: 'a:p',
  })
  assert.deepEqual(readRoutingSelection(drafts, 'b', ['b:p']), { auto: true, projectId: null })
  assert.deepEqual(readRoutingSelection(drafts, 'a', []), { auto: false, projectId: null })
  drafts[routingSelectionKey('a')] = JSON.stringify({ version: 1, auto: true, projectId: null })
  assert.equal(readRoutingSelection(drafts, 'a', []).auto, true)
})
test('opens a draft saved as Start something new, by an older version, as a thread with no project', () => {
  const saved = JSON.stringify({ version: 1, auto: false, projectId: 'no-project', startsNew: true })
  assert.deepEqual(readRoutingSelection({ [routingSelectionKey('a')]: saved }, 'a', ['a:p']), {
    auto: false,
    projectId: 'no-project',
  })
})
test('restores candidates only for the intact draft and current catalog, including attachments and file context', () => {
  const key = 'a:new:none'
  const drafts = { [key]: 'Fix login', [`${key}:attachments`]: '["image"]', [`${key}:context`]: '[]' }
  const snapshot = routingSnapshot(drafts, key)
  const encoded = encodeRouteChoice({
    draft: snapshot,
    text: 'Fix login',
    attachments: ['image'],
    context: [],
    candidates: [
      { projectId: 'p', reason: 'Login' },
      { projectId: 'removed', reason: 'Old' },
    ],
  })
  assert.deepEqual(readRouteChoice(encoded, snapshot, ['p']).candidates, [{ projectId: 'p', reason: 'Login' }])
  assert.equal(readRouteChoice(encoded, routingSnapshot({ ...drafts, [key]: 'Other request' }, key), ['p']), null)
  assert.equal(readRouteChoice(encoded, routingSnapshot({ ...drafts, [`${key}:attachments`]: '[]' }, key), ['p']), null)
  assert.equal(readRouteChoice(encoded, snapshot, ['other']), null)
  assert.equal(readRouteChoice('{broken', snapshot, ['p']), null)
})
test('bounds persistent routing payloads and never restores a malformed candidate', () => {
  const base = {
    draft: 'draft',
    text: 'request',
    attachments: [],
    context: [],
    candidates: [{ projectId: 'p', reason: '' }],
  }
  assert.equal(encodeRouteChoice({ ...base, text: 'x'.repeat(100_001) }), '')
  assert.equal(readRouteChoice(JSON.stringify({ ...base, version: 1, attachments: [42] }), 'draft', ['p']), null)
  assert.equal(
    readRouteChoice(JSON.stringify({ ...base, version: 1, candidates: [{ projectId: 'p', reason: {} }] }), 'draft', [
      'p',
    ]),
    null,
  )
})
test('opens on the composer with Auto, and on the project picker when Auto cannot route', () => {
  assert.equal(opensOnComposer({ auto: true, offline: false, projects: 2 }), true)
  assert.equal(opensOnComposer({ project: 'a:p', auto: false, offline: true, projects: 0 }), true)
  assert.equal(opensOnComposer({ auto: false, offline: false, projects: 2 }), false)
  // Away, the host chooses the project once it is back, whatever this phone has read of it.
  assert.equal(opensOnComposer({ auto: true, offline: true, projects: 2 }), true)
  assert.equal(opensOnComposer({ auto: true, offline: true, projects: 0 }), true)
  assert.equal(opensOnComposer({ auto: true, offline: false, projects: 0 }), false)
})

test('shows the choices again once the message is back in the box as it was', () => {
  const key = 'a:new:none'
  const box = { text: 'Fix login\n', attachments: [{ id: 'image' }], context: [], mentions: [{ token: '@login' }] }
  const back = {
    [key]: box.text,
    [`${key}:attachments`]: JSON.stringify(box.attachments),
    [`${key}:context`]: '[]',
    [`${key}:mentions`]: JSON.stringify(box.mentions),
  }
  assert.equal(boxSnapshot(box), routingSnapshot(back, key))
})
test('brings a project back to New thread with its files, the repositories to choose and what goes along unseen', () => {
  const key = 'a:new:none'
  const read = (drafts) => readRouteChoice(drafts[`${key}:routing-choice`], routingSnapshot(drafts, key), ['r', 'c'])
  const message = {
    typed: 'Sign in',
    whole: 'Sign in\n\n<ramu-context>\nIssue #4\n</ramu-context>',
    attachments: [{ id: 'photo', name: 'crash.png', size: 5, mimeType: 'image/png', path: '' }],
    candidates: [
      { projectId: 'r', reason: 'Needed' },
      { projectId: 'c', reason: 'Needed' },
    ],
  }
  const bring = (drafts) => {
    draftForNewThread({ drafts: { ...drafts }, setDraft: (name, text) => (drafts[name] = text) }, 'a', message)
    return drafts
  }
  const empty = bring({})
  assert.equal(empty[key], 'Sign in')
  assert.deepEqual(readRoutingSelection(empty, 'a', []), { auto: true, projectId: null })
  assert.deepEqual(
    { text: read(empty).text, attachments: read(empty).attachments, count: read(empty).candidates.length },
    { text: message.whole, attachments: ['photo'], count: 2 },
  )
  // Words that waited there stay, so the message sent is what the box shows.
  const waiting = bring({ [key]: 'Half a thought' })
  assert.match(waiting[key], /Half a thought/)
  assert.equal(read(waiting).text, waiting[key])
})
