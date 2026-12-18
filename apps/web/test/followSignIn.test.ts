import { expect, it, vi } from 'vitest'
import type { ProviderSignIn } from '@ramu/shared/providers/providers'
import { followSignIn } from '../src/settings/followSignIn'

const run = (answers: (ProviderSignIn | undefined | Error)[], needsIdentity = true) => {
  let index = 0
  const apply = vi.fn()
  const sleeps: number[] = []
  const read = async () => {
    const answer = answers[Math.min(index++, answers.length - 1)]
    if (answer instanceof Error) throw answer
    return answer
  }
  return {
    apply,
    sleeps,
    done: followSignIn(
      read,
      apply,
      [0, 10, 20],
      async (ms) => void sleeps.push(ms),
      () => false,
      needsIdentity,
    ),
  }
}

it('stops once the login names itself', async () => {
  const { apply, done, sleeps } = run([{ signedIn: true }, { signedIn: true, email: 'me@example.com' }])
  expect(await done).toBe(true)
  expect(apply).toHaveBeenCalledTimes(2)
  expect(sleeps).toEqual([10])
})

it('reports a login that never names itself, after the last read', async () => {
  const { apply, done } = run([{ signedIn: true }])
  expect(await done).toBe(false)
  expect(apply).toHaveBeenCalledTimes(3)
})

it('does not wait for a name from a provider that has none', async () => {
  const { apply, done } = run([{ signedIn: true, detail: 'oauth' }], false)
  expect(await done).toBe(true)
  expect(apply).toHaveBeenCalledOnce()
})

it('survives a failed read and keeps trying', async () => {
  const { done } = run([new Error('busy'), { signedIn: true, email: 'me@example.com' }])
  expect(await done).toBe(true)
})
