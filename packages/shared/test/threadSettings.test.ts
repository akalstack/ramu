import { describe, expect, it } from 'vitest'
import { chosenLogin, loginDecided, threadSettings } from '../src/chat/threadSettings'
import { cardAgent } from '../src/chat/threadCard'
import type { AgentSettings } from '../src/types'

const settings = (rest: Partial<AgentSettings> = {}): AgentSettings => ({
  provider: 'claude-code',
  model: '',
  effort: null,
  access: 'full',
  autoFallback: true,
  ...rest,
})

describe('what a thread runs on', () => {
  it('reads its agent first, then its parked start, the pending start and the list, and nothing as unknown', () => {
    const session = settings({ provider: 'codex' })
    const parked = settings({ provider: 'antigravity', model: 'claude-sonnet-5-5' })
    const listed = settings({ provider: 'cursor' })
    expect(threadSettings({ session, parked, listed })).toBe(session)
    expect(threadSettings({ parked, listed })).toBe(parked)
    expect(threadSettings({ pending: listed })).toBe(listed)
    expect(threadSettings({ listed })).toBe(listed)
    expect(threadSettings({})).toBeNull()
  })

  it('leaves the login of a thread that has not started undecided, and marks only its provider', () => {
    const waiting = settings({ provider: 'antigravity' })
    expect(loginDecided(waiting, false)).toBe(false)
    expect(chosenLogin(waiting, false)).toEqual({ provider: 'antigravity', accountId: null })
    // A login it names is its own, started or not.
    expect(chosenLogin({ ...waiting, accountId: 'work' }, false)).toEqual({
      provider: 'antigravity',
      accountId: 'work',
    })
    // Started on the provider's default login: the login in use is its own.
    expect(chosenLogin(waiting, true)).toEqual({ provider: 'antigravity' })
  })
})

describe('a started thread’s card', () => {
  it('names what a waiting thread starts on now, not what its card recorded', () => {
    const now = settings({ provider: 'antigravity', model: 'claude-sonnet-5-5', effort: 'high' })
    expect(cardAgent({ providers: ['antigravity'], startSettings: now }, { provider: 'codex', model: 'gpt' })).toEqual({
      provider: 'antigravity',
      model: 'claude-sonnet-5-5',
      effort: 'high',
    })
  })

  it('never puts one provider’s mark beside another provider’s model', () => {
    expect(cardAgent({ providers: ['codex'] }, { provider: 'claude-code', model: 'claude-opus-5-5' })).toEqual({
      provider: 'codex',
    })
    expect(cardAgent(undefined, { provider: 'cursor', model: 'auto', effort: null })).toEqual({
      provider: 'cursor',
      model: 'auto',
      effort: null,
    })
  })
})
