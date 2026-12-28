import { createDispatcher, type Services } from '../src/ipc'
import { configureProviderBinaries } from '../src/providers/providerBinaries'
import { expect, it } from 'vitest'
import { intelligenceSchema } from '../src/intelligence'

it('rejects out-of-range values, and ignores the review limit an older settings file still holds', () => {
  expect(() => intelligenceSchema.parse({ archiveSkillDays: 0 })).toThrow()
  const kept = intelligenceSchema.parse({ learning: 'review', dailyReviews: 0 })
  expect(kept).toMatchObject({ learning: 'review' })
  expect(kept).not.toHaveProperty('dailyReviews')
})

it('defaults recall on for existing profiles and keeps it independent of learning', () => {
  expect(intelligenceSchema.parse({ learning: 'off' })).toMatchObject({ crossThreadRecall: true })
  expect(intelligenceSchema.parse({ crossThreadRecall: false })).toMatchObject({ crossThreadRecall: false })
  expect(() => intelligenceSchema.parse({ crossThreadRecall: 'false' })).toThrow()
})

it('lists managed skills for a new-thread project context before a task exists', () => {
  const dispatcher = createDispatcher({ userData: '/tmp/ramu-style-test', send: () => {}, native: async () => null }, {
    workspace: {
      getAppState: (_key: string, fallback: unknown) => fallback,
      projectIdOf: (context: string) => {
        if (context !== 'project:alpha') throw new Error('Unexpected context')
        return 'alpha'
      },
      agentScope: () => ({ cwd: '/nonexistent-ramu-fixture', additionalDirs: [], covers: [] }),
      readScope: () => ({ cwd: '/nonexistent-ramu-fixture', additionalDirs: [], covers: [] }),
    },
    learning: {
      catalog: (projectId: string) => [
        { name: `managed-${projectId}`, description: 'Managed procedure', path: '/managed/SKILL.md' },
      ],
    },
  } as unknown as Services)
  try {
    expect(dispatcher.invoke('skills.list', ['project:alpha'])).toContainEqual({
      name: 'managed-alpha',
      description: 'Managed procedure',
      path: '/managed/SKILL.md',
    })
  } finally {
    dispatcher.close()
    configureProviderBinaries({})
  }
})
