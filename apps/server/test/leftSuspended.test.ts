import { spawn } from 'node:child_process'
import { expect, it } from 'vitest'
import { ownStopped, parseStopped, resumeLeftSuspended } from '../src/background/leftSuspended'

const ours = (owner: string) => owner === 'session-1'

it('reads only stopped processes, with the owner their environment names', () => {
  expect(
    parseStopped(
      [
        '  10     1 T    /bin/zsh -c pnpm test',
        '  11    10 TN   node vitest RAMU_OWNER=session-1 HOME=/Users/me',
        '  12     1 S    node server.js RAMU_OWNER=session-1',
        '',
      ].join('\n'),
    ),
  ).toEqual([
    { pid: 10, ppid: 1, owner: null },
    { pid: 11, ppid: 10, owner: 'session-1' },
  ])
})

it('takes a whole suspended command, children first, and leaves everyone else’s stopped work alone', () => {
  expect(
    ownStopped(
      [
        // The shell hides its environment; what runs below it names the session.
        { pid: 10, ppid: 1, owner: null },
        { pid: 11, ppid: 10, owner: 'session-1' },
        { pid: 12, ppid: 11, owner: null },
        // The person's own Ctrl-Z in a terminal, and another service's command.
        { pid: 20, ppid: 5, owner: null },
        { pid: 30, ppid: 1, owner: 'session-of-another-host' },
      ],
      ours,
    ),
  ).toEqual([12, 11, 10])
})

it('goes on when one of them ended meanwhile', async () => {
  const signalled: number[] = []
  await resumeLeftSuspended(
    ours,
    async () => [
      { pid: 10, ppid: 1, owner: 'session-1' },
      { pid: 11, ppid: 10, owner: 'session-1' },
    ],
    (pid) => {
      signalled.push(pid)
      if (pid === 11) throw new Error('ESRCH')
    },
  )
  expect(signalled).toEqual([11, 10])
})

it.skipIf(process.platform === 'win32')('resumes a real suspended process of a thread', async () => {
  const owner = `session-${process.pid}`
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    env: { ...process.env, RAMU_OWNER: owner },
    stdio: 'ignore',
  })
  try {
    await new Promise((done) => child.once('spawn', done))
    child.kill('SIGSTOP')
    await expect
      .poll(() => resumeLeftSuspended((name) => name === owner), { timeout: 10_000, interval: 200 })
      .toEqual([child.pid])
    expect(await resumeLeftSuspended((name) => name === owner)).toEqual([])
  } finally {
    child.kill('SIGKILL')
  }
})
