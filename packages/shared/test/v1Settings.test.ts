import { expect, it } from 'vitest'
import { settingsExportSchema } from '../src/settingsTransfer'
import { preferenceLayerFromV1, preferencesFromV1 } from '../src/v1Settings'

it('drops the settings 2.0 removed and keeps the rest', () => {
  expect(
    preferencesFromV1({
      accent: 'teal',
      autoProjectSelection: false,
      recentChats: 5,
      recentChatMode: true,
      threadRowBranches: true,
      warnModelChange: false,
      showUsageLimits: false,
      autoWatchPullRequests: false,
      followPushChecks: false,
      keepAwake: true,
      keepAwakeWhen: 'always',
      intelligence: { summaryInterval: 'weekly', summaryMemory: true, summarySkills: true, autoTitles: false },
      subagents: { model: 'auto', customAgentRuns: 'ask' },
      advisor: { enabled: true, wait: true },
    }),
  ).toEqual({
    accent: 'teal',
    keepAwake: true,
    intelligence: { autoTitles: false },
    subagents: { model: 'auto' },
    advisor: { enabled: true },
  })
})

it('moves Let agents start threads to its 2.0 name without overwriting a value already there', () => {
  expect(preferencesFromV1({ agentThreads: false })).toEqual({ threadsStartThreads: false })
  expect(preferencesFromV1({ agentThreads: false, threadsStartThreads: true })).toEqual({ threadsStartThreads: true })
})

it('mutes the agent notices for someone who had turned them off, keeping what they already muted', () => {
  expect(
    preferencesFromV1({ notifyAgentDone: false, notifications: { secondTry: false, muted: ['review', 'done'] } }),
  ).toEqual({ notifications: { secondTry: false, muted: ['review', 'done', 'failed', 'input'] } })
  expect(preferencesFromV1({ notifyAgentDone: true })).toEqual({})
})

it('converts twice to the same result', () => {
  const once = preferencesFromV1({ notifyAgentDone: false, agentThreads: true, recentChats: 3 })
  expect(preferencesFromV1(once)).toEqual(once)
})

it('drops a removed setting from a saved phone layer', () => {
  const at = { at: 1, by: 'phone' }
  expect(
    preferenceLayerFromV1({
      v: 1,
      fields: {
        recentChatMode: { value: true, ...at },
        modelChangeWarning: { value: false, ...at },
        accent: { value: 'teal', ...at },
      },
    }),
  ).toEqual({ v: 1, fields: { accent: { value: 'teal', ...at } } })
  expect(preferenceLayerFromV1(null)).toBeNull()
})

it('reads a 1.x settings export as a 2.0 one', () => {
  const file = settingsExportSchema.parse({
    format: 'ramu-settings',
    version: 2,
    exportedAt: 1,
    host: 'laptop',
    groups: ['agents', 'notifications'],
    preferences: { agentThreads: false, autoProjectSelection: true, notifyAgentDone: false },
  })
  expect(file.version).toBe(3)
  expect(file.preferences).toEqual({
    threadsStartThreads: false,
    notifications: { muted: ['done', 'failed', 'input'] },
  })
  const current = settingsExportSchema.parse({ ...file, preferences: { agentThreads: true } })
  // A 2.0 export is read as written: only a version 2 file uses 1.x names.
  expect(current.preferences).toEqual({ agentThreads: true })
})
