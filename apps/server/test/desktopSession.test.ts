import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { desktopJob, inDesktopSession, outsideDesktopSession } from '../src/computer/desktopSession'

it('moves the helper only when a desktop session exists and this process is outside it', async () => {
  const run = (manager: string, signedIn: boolean) =>
    vi.fn(async (_file: string, args: string[]) => {
      if (args[0] === 'managername') return `${manager}\n`
      if (!signedIn) throw new Error('Could not find domain')
      return ''
    })
  await expect(outsideDesktopSession(run('Aqua', true), 501)).resolves.toBe(false)
  await expect(outsideDesktopSession(run('Background', true), 501)).resolves.toBe(true)
  await expect(outsideDesktopSession(run('Background', false), 501)).resolves.toBe(false)
})

it('keeps paths and arguments as they are, whatever characters they hold', () => {
  const job = desktopJob('app.test', '/tmp/a b', { command: '/A & "B"/<ocu>', args: ['$(x)'], env: { PATH: '/x&y' } })
  expect(job).toContain('<string>/A &amp; "B"/&lt;ocu&gt;</string><string>$(x)</string>')
  expect(job).toContain('<key>PATH</key><string>/x&amp;y</string>')
})

it.skipIf(process.platform !== 'darwin')(
  'writes a private, valid job with none of the service’s own secrets',
  async () => {
    const launch = await inDesktopSession(
      { command: '/bin/cat', args: ['mcp'], env: { PATH: '/bin', GITHUB_TOKEN: 'secret', OPEN_COMPUTER_USE_X: '1' } },
      501,
    )
    const dir = launch.args[3]!
    try {
      const file = join(dir, 'job.plist')
      expect(readFileSync(file, 'utf8')).not.toContain('secret')
      expect(statSync(dir).mode & 0o777).toBe(0o700)
      expect(statSync(file).mode & 0o777).toBe(0o600)
      const job = JSON.parse(
        execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', file], { encoding: 'utf8' }),
      )
      expect(job.EnvironmentVariables).toEqual({ PATH: '/bin', OPEN_COMPUTER_USE_X: '1' })
      expect(job.ProgramArguments.slice(-2)).toEqual(['/bin/cat', 'mcp'])
      // A session that cannot take the job ends the start with an error and leaves nothing behind.
      writeFileSync(file, 'not a job')
      expect(() => execFileSync(launch.command, launch.args, { stdio: ['pipe', 'pipe', 'ignore'] })).toThrow()
      expect(existsSync(dir)).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)
