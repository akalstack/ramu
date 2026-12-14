import { beforeEach, expect, it } from 'vitest'
import type { AgentEvent, ChatGoal } from '@ramu/shared/types'
import { openDb, type Db } from '../src/db'
import {
  compactionsSinceFresh,
  continuationSummary,
  FRESH_SESSION_AFTER_COMPACTIONS,
} from '../src/agent/freshContinuation'

let db: Db

beforeEach(() => {
  db = openDb(':memory:')
  db.exec(`INSERT INTO projects (id, name, created_at) VALUES ('p', 'P', 0);
    INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES
      ('chat', 'p', 'Chat', 'current', 'idle', 0),
      ('open', 'p', 'Write the migration', 'worktree', 'running', 1),
      ('done', 'p', 'Old work', 'worktree', 'idle', 2),
      ('gone', 'p', 'Archived work', 'worktree', 'archived', 3);
    UPDATE tasks SET done_at = 5 WHERE id = 'done';
    INSERT INTO agent_sessions (id, task_id, provider, cwd, state, created_at) VALUES ('open-s', 'open', 'claude-code', '/r', 'running', 1);
    INSERT INTO thread_links (id, group_id, source_task_id, target_task_id, depth, created_at) VALUES
      ('l1', 'g', 'chat', 'open', 1, 1), ('l2', 'g', 'chat', 'done', 1, 2), ('l3', 'g', 'chat', 'gone', 1, 3);
    INSERT INTO chat_follow_ups (id, task_id, note, thread_ids, reported, created_at) VALUES
      ('f', 'chat', 'Deliver both, then tell the person', '["open","done"]', '["done"]', 4);`)
})

const goal: ChatGoal = {
  id: 'g',
  objective: 'Ship the billing rewrite',
  status: 'active',
  turns: 3,
  reason: 'Migration started',
  updatedAt: 0,
}
const person = (text: string): AgentEvent => ({ kind: 'user', text })

it('counts compactions since the session last started over with the whole conversation', () => {
  const compacted: AgentEvent = { kind: 'compaction', state: 'completed' }
  const fresh: AgentEvent = {
    kind: 'settings',
    settings: {} as never,
    reason: 'x',
    handoff: true,
    handoffInfo: { cause: 'continued', mode: 'full' },
  }
  expect(compactionsSinceFresh([compacted, compacted, { kind: 'compaction', state: 'failed' }])).toBe(2)
  expect(compactionsSinceFresh([compacted, compacted, compacted, fresh, compacted])).toBe(1)
  expect(FRESH_SESSION_AFTER_COMPACTIONS).toBeGreaterThan(1)
})

it('summarises the goal, open threads with ids and states, waiting follow-ups, the work and the person', () => {
  const summary = continuationSummary(db, {
    taskId: 'chat',
    goal,
    events: [
      person('Always run tests at low concurrency'),
      { kind: 'user', text: 'Report from a thread', from: { kind: 'ramu', title: 'x' } },
      { kind: 'compaction', state: 'completed', summary: [{ type: 'text', text: 'DECIDED: keep the old API' }] },
      person('Use worktrees for each part'),
    ],
  })
  expect(summary).toContain('active: Ship the billing rewrite')
  expect(summary).toContain('"Write the migration" (threadId open): running')
  expect(summary).not.toContain('Old work')
  expect(summary).not.toContain('Archived work')
  expect(summary).toContain('Waits on open: Deliver both, then tell the person')
  expect(summary).toContain('DECIDED: keep the old API')
  expect(summary).toContain('Always run tests at low concurrency')
  expect(summary).toContain('Use worktrees for each part')
  // Only the person's words count as their instructions.
  expect(summary).not.toContain('Report from a thread')
})

it('stays within its budget, keeping the person’s newest messages', () => {
  const events = Array.from({ length: 200 }, (_, index) => person(`MESSAGE-${index} ${'x'.repeat(1_000)}`))
  const summary = continuationSummary(db, { taskId: 'chat', goal, events, budget: 8_000 })
  expect(summary.length).toBeLessThanOrEqual(8_000)
  expect(summary).toContain('MESSAGE-199')
  expect(summary).not.toContain('MESSAGE-0 ')
})
