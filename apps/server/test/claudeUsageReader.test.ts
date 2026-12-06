// A running Claude thread refreshes its login's plan usage at most every five minutes; each login has its own quota.
import { expect, it } from 'vitest'
import type { Query } from '@anthropic-ai/claude-agent-sdk'
import type { UsageReading } from '@ramu/shared/types'
import { ClaudeUsageReader } from '../src/agent/usageReader'

it('throttles each login on its own, so one login read never holds back another', async () => {
  const updates: UsageReading[][] = []
  const reader = new ClaudeUsageReader({
    usage: () => ({ update: (readings: UsageReading[]) => void updates.push(readings) }),
    shutdown: () => false,
    providerQuery: () => {
      throw new Error('not used')
    },
    providerBinaries: () => ({}),
  })
  let reads = 0
  const query = {
    usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET: async () => {
      reads++
      return { rate_limits: { seven_day: { utilization: 40, resets_at: null } } }
    },
  } as unknown as Query
  reader.refresh(query, 'default')
  reader.refresh(query, 'default')
  reader.refresh(query, 'work')
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(reads).toBe(2)
  expect(updates.map((readings) => readings[0]!.accountId)).toEqual([undefined, 'work'])
})
