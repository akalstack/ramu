import { test } from 'node:test'
import assert from 'node:assert/strict'
import { approvalCommand, pendingApproval } from '../src/runtime/approvals.ts'
import { transcript } from '../src/runtime/transcript.ts'
import { foldTurns } from '../src/runtime/turns.ts'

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

test('resolved approvals belonging to a tool call fold into the tool group, while unmatched ones stay standalone', () => {
  const items = transcript([
    { kind: 'user', text: 'Check and edit', at: 1 },
    { kind: 'tool-use', toolUseId: 'tu-1', name: 'Read', summary: '/etc/hosts', input: '{"file_path":"/etc/hosts"}' },
    // Older host event without toolUseId: matched by adjacency + toolName + input.
    {
      kind: 'permission-request',
      requestId: 'req-read',
      toolName: 'Read',
      title: 'Allow Read?',
      detail: 'Outside workspace\n/etc/hosts',
    },
    { kind: 'request-resolved', requestId: 'req-read', outcome: 'allowed' },
    { kind: 'tool-result', toolUseId: 'tu-1', isError: false, summary: '127.0.0.1 localhost' },
    { kind: 'tool-use', toolUseId: 'tu-2', name: 'Bash', summary: 'pnpm test' },
    // Newer host event with toolUseId and saved pattern.
    {
      kind: 'permission-request',
      requestId: 'req-bash',
      toolUseId: 'tu-2',
      toolName: 'Bash',
      title: 'Allow Bash?',
      detail: 'Runs tests\npnpm test',
      approvalCommand: 'pnpm test',
    },
    { kind: 'request-resolved', requestId: 'req-bash', outcome: 'allowed-project', pattern: 'Bash(pnpm test:*)' },
    { kind: 'tool-result', toolUseId: 'tu-2', isError: false, summary: 'pass' },
    // Denied before any tool call ran: stays standalone.
    {
      kind: 'permission-request',
      requestId: 'req-denied',
      toolName: 'Bash',
      title: 'Allow Bash?',
      detail: 'rm -rf /tmp/demo',
      approvalCommand: 'rm -rf /tmp/demo',
    },
    { kind: 'request-resolved', requestId: 'req-denied', outcome: 'denied' },
    { kind: 'text', text: 'Done.' },
    { kind: 'result', isError: false, text: 'ok', costUsd: null, at: 5000 },
  ])

  const tools = items.filter((item) => item.kind === 'tool')
  assert.equal(tools.length, 2)
  assert.equal(tools[0].approval?.id, 'req-read')
  assert.equal(tools[0].approval?.outcome, 'allowed')
  assert.equal(tools[1].approval?.id, 'req-bash')
  assert.equal(tools[1].approval?.pattern, 'Bash(pnpm test:*)')
  assert.equal(tools[1].approval?.saved, 'project')

  const standalonePermissions = items.filter((item) => item.kind === 'permission')
  assert.equal(standalonePermissions.length, 1)
  assert.equal(standalonePermissions[0].id, 'req-denied')
  assert.equal(standalonePermissions[0].outcome, 'denied')
  assert.equal(standalonePermissions[0].toolName, 'Bash')

  // Folded turn keeps both tools together in one 'tools' group inside the summary, while the denied approval stays visible.
  const folded = foldTurns(items, false, false)
  const summary = folded.find((item) => item.kind === 'summary')
  assert.ok(summary)
  const groups = summary.items.filter((item) => item.kind === 'tools')
  assert.equal(groups.length, 1)
  assert.deepEqual(
    groups[0].tools.map((t) => t.id),
    ['tu-1', 'tu-2'],
  )
  assert.ok(folded.some((item) => item.kind === 'permission' && item.id === 'req-denied'))
})

test('a tool with a folded denied approval stays visible outside the folded summary on mobile', () => {
  const items = transcript([
    { kind: 'user', text: 'Push it', at: 1 },
    { kind: 'tool-use', toolUseId: 'tu-push', name: 'Bash', summary: 'git push' },
    {
      kind: 'permission-request',
      requestId: 'req-push',
      toolUseId: 'tu-push',
      toolName: 'Bash',
      title: 'Allow Bash?',
      detail: 'git push',
      approvalCommand: 'git push',
    },
    { kind: 'request-resolved', requestId: 'req-push', outcome: 'denied' },
    { kind: 'tool-result', toolUseId: 'tu-push', isError: false, summary: '' },
    { kind: 'text', text: 'Stopped.' },
    { kind: 'result', isError: false, text: 'ok', costUsd: null, at: 3000 },
  ])
  const folded = foldTurns(items, false, false)
  assert.ok(folded.some((item) => item.kind === 'tool' && item.id === 'tu-push'))
})
