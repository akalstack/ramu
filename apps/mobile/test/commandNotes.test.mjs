import { test } from 'node:test'
import assert from 'node:assert/strict'
import { transcript } from '../src/runtime/transcript.ts'

test('a background command note keeps the whole command to open, and the id its output is read by', () => {
  const script = 'pnpm -s lapor > /tmp/out.json; python3 -c "\nimport json\nprint(1)\n"'
  const rows = transcript([
    { kind: 'background-command-end', commandId: 'b1', command: script, failed: false },
    { kind: 'background-command-end', commandId: 'b2', command: 'make', failed: true },
    { kind: 'background-terminal-stop', command: 'pnpm dev' },
  ])
  const notes = rows.filter((item) => item.kind === 'note' && item.command)
  assert.deepEqual(
    notes.map((note) => note.command),
    [
      { text: script, state: 'finished', id: 'b1' },
      { text: 'make', state: 'failed', id: 'b2' },
      { text: 'pnpm dev', state: 'stop' },
    ],
  )
  // Search and previews still read one line.
  assert.equal(notes[0].title, 'Command finished: pnpm -s lapor > /tmp/out.json; python3 -c " …')
})

test('only a command that ran in the background says it finished, in threads an older host recorded too', () => {
  const ran = (agentId, background) => ({
    kind: 'agent',
    agentId,
    name: agentId,
    taskType: 'local_bash',
    status: 'completed',
    ...(background === undefined ? {} : { background }),
  })
  const ended = (commandId, failed = false) => ({
    kind: 'background-command-end',
    commandId,
    command: commandId,
    failed,
  })
  const rows = transcript([
    ran('foreground', false),
    ended('foreground'),
    ran('foreground failed', false),
    ended('foreground failed', true),
    ran('background', true),
    ended('background'),
    // Moved to the background while it ran.
    ran('moved', false),
    ran('moved', true),
    ended('moved'),
    // Nothing says where these ran.
    ran('unsaid', undefined),
    ended('unsaid'),
    ended('unknown', true),
  ])
  assert.deepEqual(
    rows.flatMap((row) => (row.kind === 'note' && row.command ? [[row.command.text, row.command.state]] : [])),
    [
      ['background', 'finished'],
      ['moved', 'finished'],
      ['unsaid', 'finished'],
      ['unknown', 'failed'],
    ],
  )
})

test('a turn that failed shows its reason once, as an error card, not as a reply too', () => {
  const reason = "Claude Code can't use your Claude subscription, usually because a payment is past due"
  const rows = transcript([
    { kind: 'user', text: 'Go' },
    { kind: 'text', text: reason },
    { kind: 'result', isError: true, text: reason, costUsd: null },
  ])
  assert.deepEqual(
    rows.map((row) => row.kind),
    ['user', 'error', 'end'],
  )
  assert.equal(rows[1].message, reason)
})
