import { afterEach, beforeEach, expect, it, vi } from 'vitest'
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
  const fileChanged = (cwd: string, path: string) => send('fs:changed', { cwd, path })
  const count = () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0)
  return { on, announce, fileChanged, count }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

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

it('ignores file changes from a host that announces Git state', () => {
  const { on, announce, fileChanged } = host()
  const onChange = vi.fn()
  followGitState(on, () => true, ['status'], onChange)
  announce({ cwd: '/elsewhere', revision: 1, parts: ['branches'] })
  for (let i = 0; i < 5; i++) fileChanged('/repo', `file-${i}.txt`)
  vi.advanceTimersByTime(1000)
  expect(onChange).not.toHaveBeenCalled()
})

it('reads everything once per burst of file changes from a host that does not announce Git state', () => {
  const { on, fileChanged } = host()
  const onChange = vi.fn()
  followGitState(on, (cwd) => cwd === '/repo', ['status', 'branches'], onChange)
  for (let i = 0; i < 5; i++) fileChanged('/repo', `file-${i}.txt`)
  fileChanged('/other', 'a.txt')
  vi.advanceTimersByTime(1000)
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ cwd: '/repo', revision: 0, parts: ['status', 'branches'] })
})

it('stops following once released', () => {
  const { on, announce, fileChanged, count } = host()
  const onChange = vi.fn()
  const off = followGitState(on, () => true, ['branches'], onChange)
  fileChanged('/repo', 'a.txt')
  off()
  expect(count()).toBe(0)
  announce({ cwd: '/repo', revision: 1, parts: ['branches'] })
  vi.advanceTimersByTime(1000)
  expect(onChange).not.toHaveBeenCalled()
})
