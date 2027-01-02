import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

let home: string
vi.mock('node:os', async (load) => ({ ...(await load<typeof import('node:os')>()), homedir: () => home }))
import { withRealServer } from '../src/workspace/forge/sshHosts'

// A new home each time, so nothing kept from the last one answers.
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'ramu-ssh-hosts-'))
  mkdirSync(join(home, '.ssh', 'conf.d'), { recursive: true })
})
afterEach(() => rmSync(home, { recursive: true, force: true }))
const config = (text: string, name = 'config') => writeFileSync(join(home, '.ssh', name), text)

it('finds the service behind an alias, in an included file too, and keeps the rest of the address', async () => {
  config('Include conf.d/*.conf\nHost *\n  ServerAliveInterval 30\n')
  config(
    'Host bitbucket.org-acme team-?\n  HostName bitbucket.org\nHost lab\n  HostName=altssh.gitlab.com\n  Port 443\n',
    'conf.d/work.conf',
  )
  expect(await withRealServer('git@bitbucket.org-acme:acme/app.git')).toBe('git@bitbucket.org:acme/app.git')
  expect(await withRealServer('team-a:acme/app.git')).toBe('bitbucket.org:acme/app.git')
  expect(await withRealServer('ssh://git@lab:443/acme/app.git')).toBe('ssh://git@gitlab.com:443/acme/app.git')
})

it('takes the first name that applies and leaves out a block its pattern excludes', async () => {
  config(
    'Host work !work\n  HostName gitlab.com\nMatch host work\n  HostName github.com\nHost work\n  HostName bitbucket.org\n',
  )
  expect(await withRealServer('git@work:acme/app.git')).toBe('git@github.com:acme/app.git')
})

it('never runs a command the configuration names', async () => {
  const ran = join(home, 'ran')
  config(`Match host work exec "touch ${ran}"\n  HostName gitlab.com\nHost work\n  HostName bitbucket.org\n`)
  expect(await withRealServer('git@work:acme/app.git')).toBe('git@bitbucket.org:acme/app.git')
  const { existsSync } = await import('node:fs')
  expect(existsSync(ran)).toBe(false)
})

it('keeps a server’s own name when SSH reaches it through another one', async () => {
  config(
    'Host github.com\n  HostName ssh.github.com\nHost ghe.example.com\n  HostName ssh.ghe.example.com\nHost code\n  HostName code.example.com\nHost box\n  HostName 10.0.0.5\n',
  )
  expect(await withRealServer('git@github.com:acme/app.git')).toBe('git@github.com:acme/app.git')
  expect(await withRealServer('git@ghe.example.com:acme/app.git')).toBe('git@ghe.example.com:acme/app.git')
  expect(await withRealServer('git@code:acme/app.git')).toBe('git@code.example.com:acme/app.git')
  expect(await withRealServer('git@box:acme/app.git')).toBe('git@box:acme/app.git')
})

it('reads the usual second-account name without a configuration, and leaves every other address alone', async () => {
  expect(await withRealServer('git@bitbucket.org-work:acme/app.git')).toBe('git@bitbucket.org:acme/app.git')
  for (const url of [
    'git@bitbucket.org-work.example.com:acme/app.git',
    'https://bitbucket.org-work/acme/app.git',
    '/srv/git/app.git',
    'C:\\git\\app',
    '',
  ])
    expect(await withRealServer(url)).toBe(url)
})
