import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HostFolders } from '../src/remote/hostFolders'
import { alternateCloneUrl, cloneServer, httpsAuthEnvironment, transportRefusal } from '../src/remote/cloneTransport'

/** The full suite runs on a busy host, where the clone's first steps can take longer than vi.waitFor's default second. */
const SLOW = { timeout: 10_000 }

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ramu-clone-'))
  process.env.RAMU_BROWSE_ROOTS = root
})
afterEach(() => {
  delete process.env.RAMU_BROWSE_ROOTS
  rmSync(root, { recursive: true, force: true })
  vi.useRealTimers()
})

/** A stand-in for `git clone`: tests drive its progress output and its exit. */
function fakeGit() {
  const child = Object.assign(new EventEmitter(), {
    stderr: new EventEmitter(),
    kill: vi.fn((_signal?: string) => {
      queueMicrotask(() => child.emit('close', null))
      return true
    }),
  })
  return { child, spawn: () => child as unknown as ChildProcess }
}

it('reports Git progress while cloning and returns the folder when it finishes', async () => {
  const git = fakeGit()
  const folders = new HostFolders(() => [], git.spawn)
  const done = folders.clone(root, 'repo', 'https://github.com/o/r.git', 'clone-0001')
  await vi.waitFor(() => expect(folders.cloneProgress('clone-0001')).not.toBeNull(), SLOW)
  git.child.stderr.emit('data', Buffer.from('Receiving objects:  45% (45/100)\rReceiving objects:  60% (60/100)\r'))
  expect(folders.cloneProgress('clone-0001')).toEqual({
    phase: 'Receiving objects',
    percent: 60,
    running: true,
    transport: 'https',
  })
  git.child.emit('close', 0)
  expect(await done).toBe(join(realpathSync(root), 'repo'))
  expect(folders.cloneProgress('clone-0001')).toBeNull()
})

it('cancels a running clone and removes the folder it was filling', async () => {
  const git = fakeGit()
  const folders = new HostFolders(() => [], git.spawn)
  const done = folders.clone(root, 'repo', 'https://github.com/o/r.git', 'clone-0002')
  const outcome = expect(done).rejects.toThrow('Clone cancelled')
  await vi.waitFor(() => expect(existsSync(join(root, 'repo'))).toBe(true), SLOW)
  expect(folders.cancelClone('clone-0002')).toBe(true)
  await outcome
  expect(existsSync(join(root, 'repo'))).toBe(false)
  expect(folders.cancelClone('clone-0002')).toBe(false)
})

it('keeps the folder of a clone that failed on its own, and refuses a reused id', async () => {
  const git = fakeGit()
  const folders = new HostFolders(() => [], git.spawn)
  const done = folders.clone(root, 'repo', 'https://github.com/o/r.git', 'clone-0003')
  const outcome = expect(done).rejects.toThrow('Clone failed')
  await vi.waitFor(() => expect(folders.cloneProgress('clone-0003')).not.toBeNull(), SLOW)
  await expect(folders.clone(root, 'other', 'https://github.com/o/r.git', 'clone-0003')).rejects.toThrow(
    'already running',
  )
  git.child.emit('close', 128)
  await outcome
  expect(existsSync(join(root, 'repo'))).toBe(true)
})

it('abandons a clone that stops reporting', async () => {
  const git = fakeGit()
  const folders = new HostFolders(() => [], git.spawn, 50)
  const outcome = expect(folders.clone(root, 'repo', 'https://github.com/o/r.git')).rejects.toThrow('Clone failed')
  await new Promise((resolve) => setTimeout(resolve, 120))
  await outcome
  expect(git.child.kill).toHaveBeenCalledWith('SIGTERM')
})

it('still refuses unsafe addresses before starting Git', async () => {
  const spawn = vi.fn()
  const folders = new HostFolders(() => [], spawn)
  await expect(folders.clone(root, 'r', 'file:///etc')).rejects.toThrow('HTTPS or SSH')
  await expect(folders.clone(root, 'r', 'https://u:p@github.com/o/r.git')).rejects.toThrow('credentials')
  expect(spawn).not.toHaveBeenCalled()
})

it('lists visible folders, marking Git repositories, and says whether the folder itself is one', async () => {
  const { mkdirSync, writeFileSync } = await import('node:fs')
  mkdirSync(join(root, 'app', '.git'), { recursive: true })
  mkdirSync(join(root, 'linked'))
  writeFileSync(join(root, 'linked', '.git'), 'gitdir: ../app/.git/worktrees/linked')
  mkdirSync(join(root, 'notes'))
  mkdirSync(join(root, '.cache'))
  const folders = new HostFolders(() => [])
  const listing = await folders.list(root)
  expect(listing.repo).toBe(false)
  expect(listing.folders.map(({ name, repo }) => ({ name, repo }))).toEqual([
    { name: 'app', repo: true },
    { name: 'linked', repo: true },
    { name: 'notes', repo: false },
  ])
  expect((await folders.list(join(root, 'app'))).repo).toBe(true)
})

describe('falling back between SSH and HTTPS', () => {
  const memory = (initial: Record<string, 'ssh' | 'https'> = {}) => {
    const saved = { ...initial }
    return {
      saved,
      transports: {
        httpsCredentials: vi.fn(async () => ({ GIT_CONFIG_COUNT: '1' })),
        remembered: (server: string) => saved[server],
        remember: (server: string, transport: 'ssh' | 'https') => void (saved[server] = transport),
      },
    }
  }
  /** Each spawn answers with the next scripted exit and stderr. */
  const scripted = (...runs: { code: number; stderr?: string }[]) => {
    const calls: { args: string[]; env?: Record<string, string> }[] = []
    const spawn = (args: string[], env?: Record<string, string>) => {
      calls.push({ args, ...(env ? { env } : {}) })
      const run = runs[calls.length - 1] ?? { code: 1 }
      const child = Object.assign(new EventEmitter(), { stderr: new EventEmitter(), kill: vi.fn(() => true) })
      setTimeout(() => {
        if (run.stderr) child.stderr.emit('data', Buffer.from(run.stderr))
        child.emit('close', run.code)
      }, 5)
      return child as unknown as ChildProcess
    }
    return { calls, spawn }
  }

  it('retries a refused SSH clone once over HTTPS with the signed-in credentials, and remembers it', async () => {
    const git = scripted({ code: 128, stderr: 'git@github.com: Permission denied (publickey).\n' }, { code: 0 })
    const hosts = memory()
    const folders = new HostFolders(() => [], git.spawn, 5000, undefined, hosts.transports)
    expect(await folders.clone(root, 'repo', 'git@github.com:o/r.git', 'clone-0010')).toBe(
      join(realpathSync(root), 'repo'),
    )
    expect(git.calls.map((call) => call.args.at(-2))).toEqual(['git@github.com:o/r.git', 'https://github.com/o/r.git'])
    expect(git.calls[1]!.env).toEqual({ GIT_CONFIG_COUNT: '1' })
    expect(folders.cloneProgress('clone-0010')).toMatchObject({
      phase: 'Cloned over HTTPS',
      transport: 'https',
      fellBack: true,
    })
    expect(hosts.saved).toEqual({ 'github.com': 'https' })
  })

  it('starts with the transport that worked last time for that server', async () => {
    const git = scripted({ code: 0 })
    const folders = new HostFolders(() => [], git.spawn, 5000, undefined, memory({ 'github.com': 'https' }).transports)
    await folders.clone(root, 'repo', 'git@github.com:o/r.git', 'clone-0011')
    expect(git.calls.map((call) => call.args.at(-2))).toEqual(['https://github.com/o/r.git'])
    // No fallback happened, so nothing is kept to report.
    expect(folders.cloneProgress('clone-0011')).toBeNull()
  })

  it('goes from HTTPS to SSH when the host-key or credentials are refused, and stops after one fallback', async () => {
    const git = scripted(
      { code: 128, stderr: "fatal: could not read Username for 'https://gitlab.com': terminal prompts disabled\n" },
      { code: 128, stderr: 'Host key verification failed.\n' },
    )
    const hosts = memory()
    const folders = new HostFolders(() => [], git.spawn, 5000, undefined, hosts.transports)
    await expect(folders.clone(root, 'repo', 'https://gitlab.com/g/p.git')).rejects.toThrow('Clone failed')
    expect(git.calls.map((call) => call.args.at(-2))).toEqual(['https://gitlab.com/g/p.git', 'git@gitlab.com:g/p.git'])
    expect(hosts.saved).toEqual({})
  })

  it('does not retry a failure the other transport would share', async () => {
    const git = scripted({
      code: 128,
      stderr: 'ERROR: Repository not found.\nfatal: Could not read from remote repository.\n',
    })
    const folders = new HostFolders(() => [], git.spawn, 5000, undefined, memory().transports)
    await expect(folders.clone(root, 'repo', 'git@github.com:o/missing.git')).rejects.toThrow('Clone failed')
    expect(git.calls).toHaveLength(1)
  })

  it('clones a real repository over HTTPS after SSH is refused', async () => {
    const source = join(root, 'source')
    const run = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'ignore' })
    mkdirSync(source)
    run(source, 'init', '-q', '-b', 'main')
    writeFileSync(join(source, 'README.md'), 'hello\n')
    run(source, 'add', '-A')
    run(source, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'first')
    const bare = join(root, 'served.git')
    run(root, 'clone', '-q', '--bare', source, bare)
    // SSH is refused as a host without keys would; HTTPS is served from the local bare repository.
    const spawnGit = (args: string[]) =>
      args.some((arg) => arg.startsWith('git@'))
        ? spawn('sh', ['-c', 'echo "git@example.test: Permission denied (publickey)." >&2; exit 128'], {
            stdio: ['ignore', 'ignore', 'pipe'],
          })
        : spawn('git', ['-c', `url.${bare}.insteadOf=https://example.test/o/r.git`, ...args], {
            stdio: ['ignore', 'ignore', 'pipe'],
          })
    const hosts = memory()
    const folders = new HostFolders(() => [], spawnGit, 30_000, undefined, hosts.transports)
    const path = await folders.clone(root, 'cloned', 'git@example.test:o/r.git', 'clone-0012')
    expect(readFileSync(join(path, 'README.md'), 'utf8')).toBe('hello\n')
    expect(folders.cloneProgress('clone-0012')).toMatchObject({ phase: 'Cloned over HTTPS' })
    expect(hosts.saved).toEqual({ 'example.test': 'https' })
  }, 30_000)
})

describe('clone addresses', () => {
  it('turns an address into the same repository over the other transport', () => {
    expect(alternateCloneUrl('git@github.com:o/r.git')).toBe('https://github.com/o/r.git')
    expect(alternateCloneUrl('ssh://git@gitlab.example.com:2222/g/sub/p.git')).toBe(
      'https://gitlab.example.com/g/sub/p.git',
    )
    expect(alternateCloneUrl('https://bitbucket.org/w/r.git')).toBe('git@bitbucket.org:w/r.git')
    expect(alternateCloneUrl('https://host.example')).toBeNull()
    expect(cloneServer('git@GitHub.com:o/r.git')).toBe('github.com')
    expect(cloneServer('https://github.com/o/r.git')).toBe('github.com')
  })
  it('tells a refused transport from failures either transport would share', () => {
    expect(transportRefusal('git@github.com: Permission denied (publickey).')).toBe('auth')
    expect(transportRefusal('Host key verification failed.')).toBe('host-key')
    expect(transportRefusal('remote: HTTP Basic: Access denied')).toBe('auth')
    expect(transportRefusal('The requested URL returned error: 403')).toBe('auth')
    expect(transportRefusal('fatal: repository not found')).toBeNull()
    expect(transportRefusal('Could not resolve host: github.com')).toBeNull()
  })
  it('carries HTTPS credentials in the environment, never in the address', () => {
    const env = httpsAuthEnvironment('https://github.com/o/r.git', 'x-access-token', 'secret')
    expect(env.GIT_CONFIG_KEY_0).toBe('http.https://github.com/.extraHeader')
    expect(env.GIT_CONFIG_VALUE_0).toBe(
      `Authorization: Basic ${Buffer.from('x-access-token:secret').toString('base64')}`,
    )
  })
})
