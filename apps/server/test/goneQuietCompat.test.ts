import { expect, it } from 'vitest'
import { registerGoneQuietHandlers } from '../src/ipc/handlers/goneQuiet'

it('keeps legacy Gone quiet and Later RPCs returning empty/no-op results for older phone builds', () => {
  const handlers = registerGoneQuietHandlers({} as never)
  expect(handlers['threads.quiet']!.run()).toEqual({
    items: [],
    rules: [],
    later: [],
    checkedAt: null,
    mail: false,
  })
  const later = handlers['threads.later']!.run({
    key: 'thread:t1:failure',
    title: 'Failed thread',
    until: Date.now() + 86_400_000,
    fingerprint: '123',
  }) as { entry: { id: string; key: string }; rule: null }
  expect(later.entry.key).toBe('thread:t1:failure')
  expect(later.rule).toBeNull()
  expect(handlers['threads.bringBack']!.run('entry-1')).toBeUndefined()
  expect(handlers['threads.forgetRule']!.run('rule-1')).toBeUndefined()
})
