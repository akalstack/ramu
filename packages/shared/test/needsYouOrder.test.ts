import { describe, expect, it } from 'vitest'
import type { BriefRow, NeedsYouChat } from '../src/needsYou'
import { briefRows, isHostRow } from '../src/needsYou'
import { NEEDS_YOU_ORDER, needsYouCount, placeOfRow, rowsByPlace } from '../src/needsYouOrder'

const chat = (taskId: string, fields: Partial<NeedsYouChat> = {}): NeedsYouChat => ({
  id: taskId,
  taskId,
  computerId: 'mac',
  status: 'needs-input',
  lastActiveAt: 1,
  sessionId: 's',
  ...fields,
})
const asks = (kind: 'question' | 'approval', taskId: string, at = 1) =>
  chat(taskId, {
    lastActiveAt: at,
    inputSummary: { count: 1, approvals: kind === 'approval' ? 1 : 0, connectors: 0, requests: [] },
  })

describe('Needs you order', () => {
  it('lists questions before approvals, then failures and pull requests', () => {
    const rows = briefRows({
      waiting: [asks('approval', 'allow', 3), asks('question', 'ask', 1)],
      failed: [chat('broke', { status: 'failed', lastActiveAt: 9 })],
      pullRequests: [],
      lowMemory: [],
    })
    expect(rows.map((row) => (isHostRow(row) ? '' : row.chat.taskId))).toEqual(['ask', 'allow', 'broke'])
    expect(rows.map(placeOfRow)).toEqual(['questions', 'approvals', 'failed'])
  })

  it('groups rows in the drawn order', () => {
    const rows: BriefRow[] = [
      { kind: 'failure', chat: chat('f', { status: 'failed' }) },
      { kind: 'low-memory', memory: { computerId: 'mac', low: {} as never } },
      { kind: 'blocker', chat: chat('stuck'), blocker: { kind: 'goal-blocked' } },
      { kind: 'blocker', chat: chat('spent'), blocker: { kind: 'turn-limit' } },
    ]
    const groups = rowsByPlace(rows)
    expect(Object.keys(groups)).toEqual([...NEEDS_YOU_ORDER])
    expect(groups.failed).toHaveLength(1)
    expect(groups.other).toHaveLength(1)
    // A stopped goal is named as one, not filed under Other.
    expect(groups.goals).toHaveLength(2)
  })

  it('counts every urgent item once, whatever its kind', () => {
    expect(
      needsYouCount({ questions: 1, approvals: 2, held: 1, stranded: 1, incidents: 1, reminders: 2, quiet: 1 }),
    ).toBe(9)
    expect(needsYouCount({})).toBe(0)
  })
})
