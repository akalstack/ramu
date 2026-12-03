import { expect, it } from 'vitest'
import { profileInUse, releaseProfileLock, type ProfileLockSystem } from '../src/browser/profileLock'

const directory = '/data/host-browser/profiles/default'
const system = (lock: string | null, alive: Set<number>, command = ''): ProfileLockSystem & { removed: string[] } => {
  const removed: string[] = []
  return {
    removed,
    lockTarget: () => lock,
    alive: (pid) => alive.has(pid),
    command: async () => command,
    stop: (pid) => void alive.delete(pid),
    remove: (path) => void removed.push(path),
    hostName: () => 'mini',
    wait: async () => {},
  }
}

it('recognises the refusal Chromium gives for a profile in use', () => {
  expect(profileInUse(new Error('Failed to create a ProcessSingleton for your profile directory'))).toBe(true)
  expect(profileInUse(new Error('net::ERR_NAME_NOT_RESOLVED'))).toBe(false)
})

it.skipIf(process.platform === 'win32')('removes a lock whose browser is gone', async () => {
  const gone = system('mini-4242', new Set())
  expect(await releaseProfileLock(directory, gone)).toBe('cleared')
  expect(gone.removed).toContain(`${directory}/SingletonLock`)
})

it.skipIf(process.platform === 'win32')('closes only the browser Ramu left on this very profile', async () => {
  const ours = system(
    'mini-77',
    new Set([77]),
    `Chrome --headless --user-data-dir=${directory} --remote-debugging-pipe`,
  )
  expect(await releaseProfileLock(directory, ours)).toBe('closed')
  const other = system('mini-88', new Set([88]), 'Chrome --user-data-dir=/Users/me/Chrome')
  expect(await releaseProfileLock(directory, other)).toBe('busy')
  expect(other.removed).toEqual([])
  // A lock written on another computer sharing the folder is never touched.
  const remote = system('laptop-90', new Set())
  expect(await releaseProfileLock(directory, remote)).toBe('busy')
  expect(await releaseProfileLock(directory, system(null, new Set()))).toBe('none')
})
