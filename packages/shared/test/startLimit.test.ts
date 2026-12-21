import { describe, expect, it } from 'vitest'
import { translate } from '../src/i18n'
import {
  loginMoveLabel,
  loginMoves,
  startLimitLine,
  startMoveLine,
  type StartLimit,
  type StartLine,
} from '../src/chat/startLimit'
import type { Task } from '../src/types'

const limit = (accountId: string, moveTo?: string, model = 'opus'): StartLimit => ({
  on: { provider: 'claude-code', model, effort: null, accountId },
  until: 1,
  ...(moveTo ? { moveTo } : {}),
})
const waiting = (id: string, starter: string | null, startLimit: StartLimit) =>
  ({ id, startLimit, startedFrom: starter ? { taskId: starter, groupId: 'g', title: null } : null }) as unknown as Task
const words = (line: StartLine, language: 'en' | 'id' = 'en') => translate(language, line.text, line.values)

describe('loginMoves', () => {
  it('moves every thread of the same chat that waits on that login, each on its own model', () => {
    const all = [
      waiting('a', 'chat', limit('default', 'work')),
      waiting('b', 'chat', limit('default', 'team', 'sonnet')),
      waiting('other-login', 'chat', limit('team', 'work')),
      waiting('other-chat', 'elsewhere', limit('default', 'work')),
      waiting('no-room', 'chat', limit('default')),
    ]
    const moves = loginMoves([all[0]!], all)
    expect(moves).toHaveLength(1)
    expect(moves[0]).toMatchObject({ provider: 'claude-code', accountId: 'work' })
    expect(moves[0]!.items.map(({ taskId, choice }) => [taskId, choice.model, choice.accountId])).toEqual([
      ['a', 'opus', 'work'],
      ['b', 'sonnet', 'work'],
    ])
    expect(loginMoves(all.slice(0, 3), all)).toHaveLength(2)
  })

  it('moves a thread nobody started alone, and offers nothing without a login with room', () => {
    const mine = [waiting('a', null, limit('default', 'work')), waiting('b', null, limit('default', 'work'))]
    expect(loginMoves([mine[0]!], mine)[0]!.items).toHaveLength(1)
    expect(loginMoves([waiting('c', 'chat', limit('default'))], [])).toEqual([])
  })
})

describe('the words of a limited start', () => {
  it('say until when, or which limit when no login can take it', () => {
    expect(words(startLimitLine(limit('default', 'work'), '5-hour', '15:30'))).toBe('At its limit until 15:30')
    expect(words(startLimitLine(limit('default', 'work'), '5-hour', null))).toBe('At its usage limit')
    expect(words(startLimitLine(limit('default'), 'weekly', 'Wed 09:00'))).toBe(
      'Claude weekly limit reached, resets Wed 09:00',
    )
    expect(words(startLimitLine(limit('default'), null, null))).toBe('Claude usage limit reached')
    expect(words(startLimitLine(limit('default', 'work'), '5 jam', '15:30'), 'id')).toBe('Mencapai batas hingga 15:30')
  })

  it('name where it moved, by provider or by login where names show', () => {
    const at = (provider: 'claude-code' | 'codex', accountId = 'default') => ({ provider, accountId })
    const same = { from: at('claude-code'), to: at('claude-code', 'work') }
    expect(words(startMoveLine({ from: at('claude-code'), to: at('codex') }, '5-hour', 'Team'))).toBe(
      'Moved to Codex: Claude 5-hour limit reached',
    )
    expect(words(startMoveLine(same, null, 'Work'))).toBe('Moved to Work: Claude usage limit reached')
    expect(words(startMoveLine(same, '5-hour', null))).toBe('Moved to another login: Claude 5-hour limit reached')
    expect(words(loginMoveLabel(1, 'Work'))).toBe('Move to Work')
    expect(words(loginMoveLabel(3, null), 'id')).toBe('Pindahkan 3 thread ke login lain')
  })
})
