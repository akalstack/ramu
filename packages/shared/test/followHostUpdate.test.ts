import { expect, it, vi } from 'vitest'
import { followHostUpdate, type AppUpdateStatus } from '../src/updates'
import { followedUpdateText } from '../src/updateView'

type Answer = Pick<AppUpdateStatus, 'currentVersion' | 'lastInstall'> | Error
const follow = (...answers: Answer[]) => {
  const status = vi.fn(async () => {
    const next = answers.length > 1 ? answers.shift()! : answers[0]!
    if (next instanceof Error) throw next
    return next
  })
  return followHostUpdate({ status, version: '1.2.0', wait: async () => {}, tries: 5 })
}

it('waits through the restart until the host runs the release', async () => {
  const end = await follow({ currentVersion: '1.1.0' }, new Error('offline'), { currentVersion: '1.2.0' })
  expect(end).toEqual({ installed: true, message: null })
  expect(followedUpdateText(end, 'Studio', '1.2.0').text).toBe('{0} runs Ramu {1} now.')
})
it('passes on why an install did not take, and ignores an older failure', async () => {
  const old = { version: '1.1.5', message: 'old' }
  const end = await follow(
    { currentVersion: '1.1.0', lastInstall: old },
    { currentVersion: '1.1.0', lastInstall: { version: '1.2.0', message: 'Disk full' } },
  )
  expect(end).toEqual({ installed: false, message: 'Disk full' })
  expect(followedUpdateText(end, 'Studio', '1.2.0').text).toBe('Disk full')
})
it('says that a host did not come back rather than going quiet', async () => {
  const end = await follow(new Error('offline'))
  expect(end).toEqual({ installed: false, message: null })
  expect(followedUpdateText(end, 'Studio', '1.2.0').text).toContain('has not come back')
})
