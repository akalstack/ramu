import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chatRowState } from '../src/runtime/chatRowState.ts'
import { approvalCommand, pendingApproval } from '../src/runtime/approvals.ts'

const status = (kind, short, values) => ({ kind, short, full: short, ...(values ? { values } : {}) })

test('a chat row says what it waits on, what it runs, or its latest reply, each with its glyph', () => {
  assert.deepEqual(
    chatRowState({
      status: status('approval', 'Approval'),
      glyph: 'needs-you',
      request: { kind: 'approval', title: 'Allow command?' },
      reply: 'older reply',
    }),
    { glyph: 'needs-you', word: 'Approval', tone: 'need', reason: 'Allow command?' },
  )
  assert.deepEqual(
    chatRowState({
      status: status('input', 'Needs input'),
      glyph: 'needs-you',
      request: { kind: 'question', title: 'One Astro app per repo, or shared?' },
      reply: '',
    }),
    { glyph: 'needs-you', word: 'Asks', tone: 'need', reason: 'One Astro app per repo, or shared?' },
  )
  assert.deepEqual(
    chatRowState({
      status: status('working', 'Working'),
      glyph: 'running',
      step: { label: 'Ran', detail: 'pnpm test' },
      reply: '',
    }),
    { glyph: 'running', word: 'Running', tone: 'run', reason: 'pnpm test' },
  )
  // Between steps a running chat still says it works, in the run colour.
  assert.deepEqual(chatRowState({ status: status('goal', 'Goal'), glyph: 'running', step: null, reply: 'x' }), {
    glyph: 'running',
    word: 'Goal',
    tone: 'run',
    reason: '',
  })
  assert.deepEqual(chatRowState({ status: status('failed', 'Failed'), glyph: 'failed', reply: 'quota reached' }), {
    glyph: 'failed',
    word: 'Failed',
    tone: 'bad',
    reason: 'quota reached',
  })
  // Nothing to say: the latest reply, quiet, with no state word.
  assert.deepEqual(chatRowState({ status: null, glyph: 'idle', reply: 'Draft for v0.42 is ready to read.' }), {
    glyph: 'idle',
    reason: 'Draft for v0.42 is ready to read.',
  })
  // Waiting its turn keeps its values for the translated word, and no colour.
  const waiting = chatRowState({
    status: status('waiting', 'Waiting for room · {2}', { 2: '2nd' }),
    glyph: 'idle',
    reply: '',
  })
  assert.equal(waiting.glyph, 'idle')
  assert.equal(waiting.tone, undefined)
  assert.deepEqual(waiting.values, { 2: '2nd' })
})

test('the approval sheet shows the first approval still waiting, and its exact command', () => {
  const view = (summary, details = null) => ({
    icon: 'command',
    question: { text: 'Run a command?' },
    subject: 'Bash',
    facts: [],
    summary,
    details,
    reason: null,
    label: 'x',
  })
  const answered = { kind: 'permission', id: 'a', title: '', command: '', view: view(null), decision: 'allow' }
  const waiting = { kind: 'permission', id: 'b', title: '', command: 'pnpm db:migrate', view: view(null) }
  const question = { kind: 'question', id: 'q', questions: [] }
  assert.equal(pendingApproval({ items: [answered, question, waiting] })?.id, 'b')
  assert.equal(pendingApproval({ items: [answered] }), null)
  assert.equal(approvalCommand(waiting), 'pnpm db:migrate')
  assert.equal(
    approvalCommand({ ...waiting, view: view({ kind: 'code', text: 'pnpm --filter server db:migrate' }) }),
    'pnpm --filter server db:migrate',
  )
  assert.equal(approvalCommand({ ...waiting, view: view({ kind: 'file', path: 'src/a.ts' }) }), 'src/a.ts')
  assert.equal(approvalCommand({ ...waiting, command: ' ', view: view(null) }), 'Bash')
})
