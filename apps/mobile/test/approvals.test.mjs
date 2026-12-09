import { test } from 'node:test'
import assert from 'node:assert/strict'
import { approvalCommand, pendingApproval } from '../src/runtime/approvals.ts'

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
