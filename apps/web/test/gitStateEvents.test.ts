import { expect, it, vi } from 'vitest'
import type { GitStateChange } from '@ramu/shared/types'
import { followGitState } from '../src/git/gitStateEvents'

function host() {
  const listeners = new Map<string, Set<(payload: never) => void>>()
  const on = ((channel: string, listener: (payload: never) => void) => {
    const set = listeners.get(channel) ?? new Set()
    set.add(listener)
    listeners.set(channel, set)
    return () => set.delete(listener)
  }) as Parameters<typeof followGitState>[0]
  const send = (channel: string, payload: unknown) =>
    listeners.get(channel)?.forEach((listener) => listener(payload as never))
  const announce = (change: GitStateChange) => send('git:state', change)
  const count = () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0)
  return { on, announce, count }
}

it('reads again only for the followed checkout and the parts it shows', () => {
  const { on, announce } = host()
  const onChange = vi.fn()
  followGitState(on, (cwd) => cwd === '/repo', ['history'], onChange)
  announce({ cwd: '/repo', revision: 1, parts: ['status', 'lineStats'] })
  announce({ cwd: '/other', revision: 1, parts: ['history'] })
  expect(onChange).not.toHaveBeenCalled()
  announce({ cwd: '/repo', revision: 2, parts: ['branches', 'history'] })
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ cwd: '/repo', revision: 2, parts: ['branches', 'history'] })
})

it('stops following once released', () => {
  const { on, announce, count } = host()
  const onChange = vi.fn()
  const off = followGitState(on, () => true, ['branches'], onChange)
  off()
  expect(count()).toBe(0)
  announce({ cwd: '/repo', revision: 1, parts: ['branches'] })
  expect(onChange).not.toHaveBeenCalled()
})
