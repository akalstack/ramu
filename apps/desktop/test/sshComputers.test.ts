import { afterEach, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import { execFileSync, type spawn } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  explainSshFailure,
  missingToolsMessage,
  REMOTE_SCRIPT,
  listSshHosts,
  parseRemoteReport,
  parseSshConfigHosts,
  parseWslList,
  remoteForward,
  shellCommand,
  tunnelArgs,
  wslDistro,
  wslHolderArgs,
  SshComputers,
} from '../src/main/sshComputers'
import { encodePairLink } from '@ramu/contracts'
import { RemoteServers } from '../src/main/remoteServers'

const dirs: string[] = []
afterEach(() => {
  dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true }))
  dirs.length = 0
})

it('lists concrete aliases from ssh config and skips patterns', async () => {
  expect(parseSshConfigHosts('Host build staging # note\n  HostName x\nHost *\nHost !bad *.corp\nhost prod')).toEqual([
    'build',
    'staging',
    'prod',
  ])
  const home = mkdtempSync(join(tmpdir(), 'ramu-ssh '))
  dirs.push(home)
  mkdirSync(join(home, '.ssh'))
  writeFileSync(join(home, '.ssh', 'config'), 'Include extra\nHost zed\n')
  writeFileSync(join(home, '.ssh', 'extra'), 'Host alpha\n')
  expect(listSshHosts(home)).toEqual(['alpha', 'zed'])
  expect(listSshHosts(join(home, 'nowhere'))).toEqual([])
})

it('leaves out git services, which nothing can run on', () => {
  const config = [
    'Host bitbucket.org',
    '  HostName ssh.bitbucket.org',
    'Host gitlab.com',
    '  IdentityFile ~/.ssh/work',
    'Host work-github',
    '  HostName = GitHub.com # second key',
    'Host forge',
    '  HostName git.example.com',
    '  User git',
    'Host build',
    '  User deploy',
    'Match user someone',
    '  HostName gitlab.com',
    'Host *',
    '  User git',
  ].join('\n')
  expect(parseSshConfigHosts(config)).toEqual(['build'])
})

it('reads the last JSON line and builds the forward address', async () => {
  expect(parseRemoteReport('Welcome!\n{"state":"ready","listening":"0.0.0.0:7788"}\n')).toMatchObject({
    state: 'ready',
    listening: '0.0.0.0:7788',
  })
  expect(() => parseRemoteReport('banner only')).toThrow()
  expect(remoteForward('0.0.0.0:7788')).toBe('127.0.0.1:7788')
  expect(remoteForward('100.64.0.7:9000')).toBe('100.64.0.7:9000')
  expect(remoteForward('[::1]:7788')).toBe('[::1]:7788')
  expect(() => remoteForward('nope')).toThrow()
})

it('never lets a target act as an ssh option', async () => {
  const args = tunnelArgs('build', 49200, '127.0.0.1:7788')
  expect(args.slice(-2)).toEqual(['--', 'build'])
  expect(args).toContain('127.0.0.1:49200:127.0.0.1:7788')
  expect(args).toContain('BatchMode=yes')
})

it('turns ssh errors into next steps', async () => {
  expect(explainSshFailure('build', 'Host key verification failed.')).toMatch(/ssh build/)
  expect(explainSshFailure('build', 'build: Permission denied (publickey).')).toMatch(/key-based/)
  expect(explainSshFailure('nope', 'ssh: Could not resolve hostname nope')).toMatch(/Cannot find nope/)
})

function ssh(reply: { stdout: string; stderr?: string; code?: number }) {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-ssh '))
  dirs.push(dir)
  const servers = new RemoteServers(join(dir, 's.json'), {
    available: async () => false,
    seal: async (t) => t,
    open: async (t) => t,
  })
  const calls: string[][] = []
  const tunnels = new SshComputers(servers, async (args) => {
    calls.push(args)
    return { stdout: reply.stdout, stderr: reply.stderr ?? '', code: reply.code ?? 0 }
  })
  return { tunnels, calls }
}

it('asks the other host to start ramu and reports why it cannot', async () => {
  const ok = ssh({
    stdout: '{"state":"ready","listening":"127.0.0.1:7788","code":"K7QM2-X9RTD","urls":["http://127.0.0.1:7788"]}',
  })
  expect((await ok.tunnels.provision('build', 'pair')).code).toBe('K7QM2-X9RTD')
  expect(ok.calls[0]).toEqual(expect.arrayContaining(['--', 'build', 'sh', '-l', '-s', 'pair']))
  await expect(ssh({ stdout: '{"state":"missing"}' }).tunnels.provision('build', 'pair')).rejects.toThrow(
    /build is missing Ramu/,
  )
  await expect(ssh({ stdout: '{"state":"not-listening"}' }).tunnels.provision('build', 'ensure')).rejects.toThrow(
    /without network access/,
  )
  await expect(
    ssh({
      stdout: '{"state":"ready","listening":"127.0.0.1:7788","code":"A","urls":["https://x:7788"]}',
    }).tunnels.provision('build', 'pair'),
  ).rejects.toThrow(/HTTPS/)
  await expect(
    ssh({ stdout: '', stderr: 'Host key verification failed.', code: 255 }).tunnels.provision('build', 'pair'),
  ).rejects.toThrow(/not a trusted host/)
  await expect(ssh({ stdout: '' }).tunnels.provision('-oProxyCommand=x', 'pair')).rejects.toThrow(/user@host/)
})

it('reads the distributions WSL lists, which it prints as UTF-16, and leaves Docker’s own out', async () => {
  expect(
    parseWslList(Buffer.from('\uFEFFUbuntu\r\nDebian-12\r\ndocker-desktop\r\ndocker-desktop-data\r\n\r\n', 'utf16le')),
  ).toEqual(['Ubuntu', 'Debian-12'])
  expect(parseWslList(Buffer.from('Ubuntu\n', 'utf8'))).toEqual(['Ubuntu'])
})

it('reaches a WSL distribution through wsl.exe and holds one session open in place of a tunnel', async () => {
  expect(wslDistro('wsl:Ubuntu-24.04')).toBe('Ubuntu-24.04')
  expect(wslDistro('build')).toBeNull()
  // A name that could read as an option to wsl.exe is not a distribution.
  expect(wslDistro('wsl:--exec')).toBeNull()
  expect(shellCommand('wsl:Ubuntu', 'pair', 7788)).toEqual({
    file: 'wsl.exe',
    args: ['--distribution', 'Ubuntu', '--', 'sh', '-l', '-s', '--', 'pair', '7788'],
  })
  expect(shellCommand('build', 'ensure', 7788).file).toBe('ssh')
  expect(wslHolderArgs('Ubuntu')).toEqual(['--distribution', 'Ubuntu', '--exec', 'sleep', 'infinity'])
})

it('says what to do when Ramu is missing inside a WSL distribution', async () => {
  const wsl = ssh({ stdout: '{"state":"missing"}' })
  await expect(wsl.tunnels.provision('wsl:Ubuntu', 'pair')).rejects.toThrow(/not installed in wsl:Ubuntu/)
  expect(wsl.calls[0]).toEqual(expect.arrayContaining(['--distribution', 'Ubuntu']))
})

/** Runs the provisioning script as the other computer would, with only `tools` on its PATH. */
function runScript(tools: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-remote-'))
  dirs.push(dir)
  for (const tool of tools) {
    writeFileSync(join(dir, tool), '#!/bin/sh\nexit 1\n')
    chmodSync(join(dir, tool), 0o755)
  }
  return parseRemoteReport(
    execFileSync('/bin/sh', ['-s', '--', 'pair', '7788'], { input: REMOTE_SCRIPT, env: { PATH: dir } }).toString(),
  )
}

it('checks the other computer for Git, Ramu and Node.js before starting anything there', () => {
  expect(runScript([])).toEqual({ state: 'missing', missing: ['git', 'ramu', 'node'], packages: '' })
  expect(runScript(['git', 'node', 'apt-get'])).toEqual({ state: 'missing', missing: ['ramu'], packages: 'apt-get' })
  // Ramu is there and only Git is missing: Node.js does not matter then.
  expect(runScript(['ramu', 'dnf'])).toEqual({ state: 'missing', missing: ['git'], packages: 'dnf' })
})

it('names every missing tool with the command that installs it there', async () => {
  const message = missingToolsMessage('build', { missing: ['git', 'ramu', 'node'], packages: 'apt-get' })
  expect(message).toContain('build is missing Git, Node.js 26 and Ramu')
  expect(message).toContain('sudo apt-get install -y git')
  expect(message).toContain('https://nodejs.org')
  expect(message).toContain('npm install --global --allow-scripts=node-pty,esbuild @akalstack/ramu')
  expect(missingToolsMessage('mac', { missing: ['git'], packages: 'brew' })).toBe(
    'mac is missing Git. Run there:\n  brew install git\nthen try again.',
  )
  await expect(
    ssh({ stdout: '{"state":"missing","missing":["git"],"packages":"pacman"}' }).tunnels.provision('vm', 'ensure'),
  ).rejects.toThrow('sudo pacman -S --noconfirm git')
})

/** An `ssh -L` stand-in: listens on the forwarded local port until it is killed or the test drops it. */
function fakeSsh() {
  const children: (EventEmitter & { port: number; exitCode: number | null; kill: () => void; drop: () => void })[] = []
  const launch = ((_file: string, args: string[]) => {
    const port = Number(/^127\.0\.0\.1:(\d+):/.exec(args[args.indexOf('-L') + 1]!)![1])
    const child = Object.assign(new EventEmitter(), {
      port,
      exitCode: null as number | null,
      stderr: new EventEmitter(),
      server: createServer((socket) => socket.end()).listen(port, '127.0.0.1') as Server,
      kill: () => child.drop(),
      drop: () => {
        if (child.exitCode !== null) return
        child.exitCode = 255
        child.server.close(() => child.emit('exit', 255))
      },
    })
    children.push(child)
    return child
  }) as unknown as typeof spawn
  return { launch, children }
}

it('reopens a dropped SSH tunnel on the same local port, so the host reconnects at the same address', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-ssh '))
  dirs.push(dir)
  const servers = new RemoteServers(join(dir, 's.json'), {
    available: async () => false,
    seal: async (t) => t,
    open: async (t) => t,
  })
  const fake = fakeSsh()
  const tunnels = new SshComputers(servers, async () => ({ stdout: '', stderr: '', code: 0 }), fake.launch)
  const port = await tunnels.open('vm', 'me@vm', '127.0.0.1:7788')
  expect(fake.children).toHaveLength(1)
  vi.useFakeTimers({ toFake: ['setTimeout'] })
  try {
    fake.children[0]!.drop()
    await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1))
    vi.advanceTimersByTime(2000)
  } finally {
    vi.useRealTimers()
  }
  await vi.waitFor(() => expect(fake.children).toHaveLength(2))
  expect(fake.children[1]!.port).toBe(port)
  expect(fake.children[1]!.exitCode).toBeNull()
  tunnels.closeAll()
  await vi.waitFor(() => expect(fake.children[1]!.exitCode).toBe(255))
})

it('takes the host’s key over SSH: from its pairing link, and later from its status', async () => {
  const key = 'c'.repeat(64)
  const dir = mkdtempSync(join(tmpdir(), 'ramu-remote-'))
  dirs.push(dir)
  const tool = (name: string, body: string) => {
    writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`)
    chmodSync(join(dir, name), 0o755)
  }
  tool('git', 'exit 0')
  tool(
    'ramu',
    `[ "$2" = "--json" ] && echo '{"running":true,"pid":7,"listening":"127.0.0.1:7788","sealKey":"${key}"}' || echo 'running  pid 7  listening 127.0.0.1:7788'`,
  )
  const report = parseRemoteReport(
    execFileSync('/bin/sh', ['-s', '--', 'ensure', '7788'], {
      input: REMOTE_SCRIPT,
      env: { PATH: `${dir}:/usr/bin:/bin` },
    }).toString(),
  )
  expect(report).toMatchObject({ state: 'ready', listening: '127.0.0.1:7788', sealKey: key })

  const servers = new RemoteServers(join(dir, 's.json'), {
    available: async () => false,
    seal: async (t) => t,
    open: async (t) => t,
  })
  const link = encodePairLink({ url: 'http://127.0.0.1:7788', code: 'K7QM2-X9RTD', key })
  const answers: Record<string, string> = {
    pair: JSON.stringify({ listening: '127.0.0.1:7788', code: 'K7QM2-X9RTD', links: [link] }),
    ensure: JSON.stringify(report),
  }
  const tunnels = new SshComputers(
    servers,
    async (args) => ({ stdout: answers[args.at(-2)!]!, stderr: '', code: 0 }),
    fakeSsh().launch,
  )
  const pair = vi.fn(async (_url: string, _code: string, _name: string, sealKey?: string) => ({
    token: 'tok',
    deviceId: 'dev1',
    ...(sealKey ? { sealKey } : {}),
  }))
  const opened = await tunnels.connect('me@vm', 'My Mac', pair)
  expect(pair).toHaveBeenCalledWith(opened.url, 'K7QM2-X9RTD', 'My Mac', key)
  expect(opened.identity).toEqual({ deviceId: 'dev1', sealKey: key })
  opened.discard()

  // Saved by an earlier Ramu, with no key.
  const saved = await servers.add('http://127.0.0.1:49300', 'VM', 'tok', 1, {
    target: 'me@vm',
    remote: '127.0.0.1:7788',
  })
  await tunnels.ensure(saved.id, saved)
  expect(servers.endpoint(saved.id)?.sealKey).toBe(key)
  tunnels.closeAll()
})
