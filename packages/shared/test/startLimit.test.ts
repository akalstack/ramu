import { describe, expect, it } from 'vitest'
import { translate } from '../src/i18n'
import {
  chatMoveLabel,
  limitMoveLabel,
  limitMoves,
  moveName,
  startLimitLine,
  startMoveLine,
  waitingThreadsLine,
  type StartLimit,
  type StartLine,
} from '../src/chat/startLimit'
import type { Task } from '../src/types'

const on = (accountId: string, model = 'opus') => ({
  provider: 'claude-code' as const,
  model,
  effort: null,
  accountId,
})
const codex = { provider: 'codex' as const, model: 'gpt', effort: null, accountId: 'default' }
const limit = (accountId: string, moveTo?: string, model = 'opus'): StartLimit => ({
  on: on(accountId, model),
  until: 1,
  ...(moveTo ? { moveTo: on(moveTo, model) } : {}),
})
const waiting = (id: string, starter: string | null, startLimit: StartLimit) =>
  ({ id, startLimit, startedFrom: starter ? { taskId: starter, groupId: 'g', title: null } : null }) as unknown as Task
const words = (line: StartLine, language: 'en' | 'id' = 'en') => translate(language, line.text, line.values)

describe('limitMoves', () => {
  it('moves every thread of the same chat that waits on that login, each on its own model', () => {
    const all = [
      waiting('a', 'chat', limit('default', 'work')),
      waiting('b', 'chat', limit('default', 'team', 'sonnet')),
      waiting('other-login', 'chat', limit('team', 'work')),
      waiting('other-chat', 'elsewhere', limit('default', 'work')),
      waiting('no-room', 'chat', limit('default')),
    ]
    const moves = limitMoves([all[0]!], all)
    expect(moves).toHaveLength(1)
    expect(moves[0]).toMatchObject({ to: { provider: 'claude-code', accountId: 'work' } })
    expect(moves[0]!.items.map(({ taskId, choice }) => [taskId, choice.model, choice.accountId])).toEqual([
      ['a', 'opus', 'work'],
      ['b', 'sonnet', 'work'],
    ])
    expect(limitMoves(all.slice(0, 3), all)).toHaveLength(2)
  })

  it('moves a thread nobody started alone, and offers nothing without a login with room', () => {
    const mine = [waiting('a', null, limit('default', 'work')), waiting('b', null, limit('default', 'work'))]
    expect(limitMoves([mine[0]!], mine)[0]!.items).toHaveLength(1)
    expect(limitMoves([waiting('c', 'chat', limit('default'))], [])).toEqual([])
  })
})

describe('a move to another model', () => {
  it('takes only the threads offered that model, apart from those going to another login', () => {
    const all = [
      waiting('a', 'chat', { ...limit('default'), moveTo: codex }),
      waiting('b', 'chat', { ...limit('default', undefined, 'sonnet'), moveTo: codex }),
      waiting('c', 'chat', limit('default', 'work')),
    ]
    const moves = limitMoves(all, all)
    expect(moves.map((move) => move.items.map((item) => item.taskId))).toEqual([['a', 'b'], ['c']])
    expect(moves[0]!.items.every((item) => item.choice === codex)).toBe(true)
  })

  it('is called by the model, and one to another login by the login', () => {
    expect(moveName({ on: on('default'), to: codex }, 'GPT', null)).toBe('GPT')
    expect(moveName({ on: on('default'), to: codex }, 'GPT', 'Team')).toBe('GPT · Team')
    expect(moveName({ on: on('default'), to: on('work') }, 'Opus', 'Work')).toBe('Work')
    expect(words(chatMoveLabel('Work'))).toBe('Switch to Work')
    expect(words(chatMoveLabel(moveName({ on: on('default'), to: on('work') }, 'Opus', null)), 'id')).toBe(
      'Beralih ke login lain',
    )
  })
})

describe('the words of a limited start', () => {
  it('say which limit and when it resets', () => {
    // The same whether or not a login has room: the button for that is beside the message box.
    expect(words(startLimitLine(limit('default', 'work'), '5-hour', '15:30'))).toBe(
      'Claude 5-hour limit reached, resets 15:30',
    )
    expect(words(startLimitLine(limit('default'), 'weekly', 'Wed 09:00'))).toBe(
      'Claude weekly limit reached, resets Wed 09:00',
    )
    expect(words(startLimitLine(limit('default'), null, null))).toBe('Claude usage limit reached')
  })

  it('name where it moved, by provider or by login where names show', () => {
    const at = (provider: 'claude-code' | 'codex', accountId = 'default') => ({ provider, accountId })
    const same = { from: at('claude-code'), to: at('claude-code', 'work') }
    expect(words(startMoveLine({ from: at('claude-code'), to: at('codex') }, '5-hour', 'Team'))).toBe(
      'Moved to Codex: Claude 5-hour limit reached',
    )
    expect(words(startMoveLine(same, null, 'Work'))).toBe('Moved to Work: Claude usage limit reached')
    expect(words(startMoveLine(same, '5-hour', null))).toBe('Moved to another login: Claude 5-hour limit reached')
    expect(words(limitMoveLabel(1, 'Work'))).toBe('Move to Work')
    expect(words(limitMoveLabel(3, null), 'id')).toBe('Pindahkan 3 thread ke login lain')
  })
})

describe('the one line for threads waiting at a limit', () => {
  const time = (at: number) => `${at}:30`
  it('counts them and says until when', () => {
    expect(words(waitingThreadsLine(3, [15, 15, 15], time))).toBe('3 threads are waiting at a limit until 15:30')
    expect(words(waitingThreadsLine(2, [17, 15], time))).toBe('2 threads are waiting at a limit, the last until 17:30')
    expect(words(waitingThreadsLine(1, [15], time))).toBe('1 thread is waiting at a limit until 15:30')
    expect(words(waitingThreadsLine(3, [15, 15, 15], time), 'id')).toBe('3 thread menunggu di batas hingga 15:30')
  })

  it('gives no time while one is unknown', () => {
    expect(words(waitingThreadsLine(2, [15, null], time))).toBe('2 threads are waiting at a limit')
    expect(words(waitingThreadsLine(1, [null], time))).toBe('1 thread is waiting at a limit')
  })
})
