import { describe, expect, it } from 'vitest'
import { restartAndWait, workingThreadTitles } from '../src/hostRestart'
import { serviceBehindInstalledApp } from '../src/updates'

describe('workingThreadTitles', () => {
  it('names the threads working now, not their sub-agents or idle ones', () => {
    expect(
      workingThreadTitles(
        [
          { state: 'running', title: 'Fix login', parentId: null },
          { state: 'starting', title: '  ', parentId: null },
          { state: 'running', title: 'Sub-agent', parentId: 'a' },
          { state: 'idle', title: 'Done', parentId: null },
          { state: 'needs-input', title: 'Waiting', parentId: null },
        ],
        'Untitled thread',
      ),
    ).toEqual(['Fix login', 'Untitled thread'])
  })
})

describe('restartAndWait', () => {
  it('asks once, then resolves with the first answer from a new process', async () => {
    const answers = [{ pid: 1 }, Promise.reject(new Error('away')), { pid: 1 }, { pid: 2, version: '2.0.0-alpha.8' }]
    let restarts = 0
    const next = await restartAndWait(
      {
        status: async () => await answers.shift()!,
        restart: async () => void restarts++,
        wait: async () => {},
      },
      'gone',
    )
    expect(next).toEqual({ pid: 2, version: '2.0.0-alpha.8' })
    expect(restarts).toBe(1)
  })

  it('gives up once the host stays away', async () => {
    await expect(
      restartAndWait(
        { status: () => Promise.reject(new Error('away')), restart: async () => {}, wait: async () => {}, tries: 3 },
        'The host has not answered since it restarted.',
      ),
    ).rejects.toThrow('has not answered')
  })

  it('does not ask again when the request itself fails', async () => {
    await expect(
      restartAndWait(
        {
          status: async () => ({ pid: 1 }),
          restart: () => Promise.reject(new Error('older Ramu')),
          wait: async () => {},
        },
        'gone',
      ),
    ).rejects.toThrow('older Ramu')
  })
})

describe('serviceBehindInstalledApp', () => {
  it('is true only when the installed app is newer than what the service runs', () => {
    expect(serviceBehindInstalledApp({ version: '2.0.0-alpha.7', installedVersion: '2.0.0-alpha.8' })).toBe(true)
    expect(serviceBehindInstalledApp({ version: '2.0.0-alpha.8', installedVersion: '2.0.0-alpha.8' })).toBe(false)
    expect(serviceBehindInstalledApp({ version: '2.0.0-alpha.8', installedVersion: '2.0.0-alpha.7' })).toBe(false)
    expect(serviceBehindInstalledApp({ version: '2.0.0-alpha.7' })).toBe(false)
    expect(serviceBehindInstalledApp(null)).toBe(false)
  })
})
