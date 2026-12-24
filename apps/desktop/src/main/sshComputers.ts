// Computers reached over SSH: provision `ramu` on the other side, keep an `ssh -L` tunnel to it, and pair through the tunnel.
// System `ssh` does the work, so aliases, keys, agents and ProxyJump from ~/.ssh/config behave as they do in a terminal.
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createConnection, createServer } from 'node:net'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parsePairInput, parseSshTarget } from '@ramu/contracts'
import { isSealKey } from '@ramu/shared/sealed'
import type { PairedIdentity, RemoteServers, SavedServer, SshRoute } from './remoteServers'

export const REMOTE_PORT = 7788
const OPTIONS = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15']
const TUNNEL_WAIT_MS = 15_000

/** Services an SSH config names for its git keys, on any of their addresses. They give no shell to run on. */
const GIT_SERVICES = [
  'github.com',
  'gitlab.com',
  'bitbucket.org',
  'codeberg.org',
  'git.sr.ht',
  'dev.azure.com',
  'vs-ssh.visualstudio.com',
  'source.developers.google.com',
  'hf.co',
]

const isGitService = (address: string) =>
  GIT_SERVICES.some((service) => address === service || address.endsWith(`.${service}`))

/**
 * Aliases from an ssh config. Wildcard and negated patterns are not hosts you can pick, and neither is a git service:
 * one named above, or one signed in to as `git`, as self-hosted ones are.
 */
export function parseSshConfigHosts(text: string): string[] {
  const hosts = new Map<string, { user?: string; hostName?: string }>()
  let block: { user?: string; hostName?: string }[] = []
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(Host|Match|HostName|User)(?:\s*=\s*|\s+)(.+?)\s*$/i.exec(line)
    if (!match) continue
    const keyword = match[1]!.toLowerCase()
    const value = match[2]!.replace(/\s+#.*$/, '')
    if (keyword === 'host')
      block = value
        .split(/\s+/)
        .filter((name) => !/[*?!]/.test(name) && /^[A-Za-z0-9._-]+$/.test(name))
        .map((name) => {
          const host = hosts.get(name) ?? {}
          hosts.set(name, host)
          return host
        })
    else if (keyword === 'match') block = []
    // As ssh does, the first value given wins.
    else for (const host of block) host[keyword === 'user' ? 'user' : 'hostName'] ??= value.toLowerCase()
  }
  return [...hosts]
    .filter(([name, host]) => host.user !== 'git' && !isGitService(host.hostName ?? name.toLowerCase()))
    .map(([name]) => name)
}

export function listSshHosts(home = homedir()): string[] {
  const read = (path: string) => {
    try {
      return existsSync(path) ? readFileSync(path, 'utf8') : ''
    } catch {
      return ''
    }
  }
  const config = read(join(home, '.ssh', 'config'))
  const included = [...config.matchAll(/^\s*Include\s+(\S+)\s*$/gim)]
    .map((match) => match[1]!)
    .filter((path) => !/[*?]/.test(path))
    .map((path) => read(path.startsWith('/') ? path : join(home, '.ssh', path.replace(/^~\//, ''))))
  return parseSshConfigHosts([config, ...included].join('\n')).sort((a, b) => a.localeCompare(b))
}

/**
 * A WSL distribution is added like an SSH host, written `wsl:Ubuntu`. The Linux service runs inside the distribution
 * with its own files, tools and agents, and Windows reaches it over localhost, which WSL forwards by itself.
 */
export const wslDistro = (target: string): string | null =>
  /^wsl:[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(target) ? target.slice('wsl:'.length) : null

/** The distributions `wsl.exe --list --quiet` names. It prints UTF-16, which read as UTF-8 leaves a NUL after each letter. */
export function parseWslList(output: Buffer): string[] {
  const text = output.includes(0) ? output.toString('utf16le') : output.toString('utf8')
  return (
    text
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      // Docker Desktop keeps its own engine in distributions nobody works in.
      .filter((name) => !!wslDistro(`wsl:${name}`) && !/^docker-desktop/.test(name))
  )
}

const listWslDistros = () =>
  new Promise<string[]>((resolve) => {
    if (process.platform !== 'win32') return resolve([])
    execFile(
      'wsl.exe',
      ['--list', '--quiet'],
      { timeout: 10_000, encoding: 'buffer', windowsHide: true },
      (error, stdout) => resolve(error ? [] : parseWslList(stdout)),
    )
  })

/** How the script reaches the other side: over SSH, or straight into a WSL distribution. */
export function shellCommand(target: string, mode: string, port: number): { file: string; args: string[] } {
  const distro = wslDistro(target)
  const script = ['sh', '-l', '-s', '--', mode, String(port)]
  return distro
    ? { file: 'wsl.exe', args: ['--distribution', distro, '--', ...script] }
    : { file: 'ssh', args: [...OPTIONS, '-T', '--', target, ...script] }
}

/**
 * What stands in for the tunnel on WSL: a process that only waits. WSL shuts a distribution down a little after its
 * last session ends, taking the service with it, so one session is held for as long as the host is in use.
 */
export const wslHolderArgs = (distro: string): string[] => ['--distribution', distro, '--exec', 'sleep', 'infinity']

/** Runs on the other computer through `sh -l -s -- <mode> <port> [url]` with no installs: it only finds, starts and asks ramu. */
export const REMOTE_SCRIPT = `
mode="$1"; port="$2"
missing=""
for tool in git ramu; do command -v "$tool" >/dev/null 2>&1 || missing="$missing,\\"$tool\\""; done
if [ -n "$missing" ]; then
  command -v ramu >/dev/null 2>&1 || command -v node >/dev/null 2>&1 || missing="$missing,\\"node\\""
  pm=""; for p in apt-get dnf yum pacman apk zypper brew; do command -v "$p" >/dev/null 2>&1 && { pm="$p"; break; }; done
  printf '{"state":"missing","missing":[%s],"packages":"%s"}\\n' "\${missing#,}" "$pm"; exit 0
fi
if ! ramu status >/dev/null 2>&1; then
  nohup ramu serve --listen "127.0.0.1:$port" >/dev/null 2>&1 </dev/null &
  i=0; while [ "$i" -lt 40 ]; do ramu status >/dev/null 2>&1 && break; i=$((i+1)); sleep 0.5; done
fi
status=$(ramu status 2>/dev/null) || { echo '{"state":"failed"}'; exit 0; }
listening=$(printf '%s' "$status" | sed -n 's/.*listening \\([^ ]*\\).*/\\1/p')
[ -n "$listening" ] || { echo '{"state":"not-listening"}'; exit 0; }
if [ "$mode" = "ensure" ]; then
  key=$(ramu status --json 2>/dev/null | sed -n 's/.*"sealKey":"\\([0-9a-f]*\\)".*/\\1/p')
  printf '{"state":"ready","listening":"%s","sealKey":"%s"}\\n' "$listening" "$key"; exit 0
fi
addr=$(printf '%s' "$listening" | sed 's/^0\\.0\\.0\\.0:/127.0.0.1:/; s/^\\[::\\]:/127.0.0.1:/')
ramu pair --json --url "http://$addr" 2>/dev/null || echo '{"state":"failed"}'
`

export interface RemoteReport {
  state: 'ready' | 'missing' | 'failed' | 'not-listening'
  /** What the other computer lacks to run threads: `git`, `ramu`, and `node` when Ramu would need it to install. */
  missing?: string[]
  /** Its package manager, to name the command that installs Git there. */
  packages?: string
  listening?: string
  code?: string
  urls?: string[]
  /** Pairing links for `urls`; each carries the host's sealing key unless Ramu there is older than it. */
  links?: string[]
  /** That key, told over SSH for a computer saved before it was kept. */
  sealKey?: string
}

/** The last JSON line, since login shells may print banners first. */
export function parseRemoteReport(output: string): RemoteReport {
  const line = output
    .split(/\r?\n/)
    .map((entry) => entry.trim())
    .filter((entry) => entry.startsWith('{'))
    .pop()
  if (!line) throw new Error('The other host did not answer as expected')
  const report = JSON.parse(line) as RemoteReport & { urls?: string[] }
  return { ...report, state: report.state ?? 'ready' }
}

/** Where the tunnel leads on the other computer: its listen address, with a wildcard bind reached through loopback. */
export function remoteForward(listening: string): string {
  const index = listening.lastIndexOf(':'),
    port = Number(listening.slice(index + 1))
  let host = listening.slice(0, index).replace(/^\[|\]$/g, '')
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('The other host reported an unusable address')
  if (host === '0.0.0.0' || host === '::' || host === '') host = '127.0.0.1'
  return host.includes(':') ? `[${host}]:${port}` : `${host}:${port}`
}

export function tunnelArgs(target: string, localPort: number, remote: string): string[] {
  return [
    '-N',
    '-T',
    ...OPTIONS,
    '-o',
    'ExitOnForwardFailure=yes',
    '-o',
    'ServerAliveInterval=15',
    '-o',
    'ServerAliveCountMax=3',
    '-L',
    `127.0.0.1:${localPort}:${remote}`,
    '--',
    target,
  ]
}

const GIT_INSTALL: Record<string, string> = {
  'apt-get': 'sudo apt-get install -y git',
  dnf: 'sudo dnf install -y git',
  yum: 'sudo yum install -y git',
  pacman: 'sudo pacman -S --noconfirm git',
  apk: 'sudo apk add git',
  zypper: 'sudo zypper install -y git',
  brew: 'brew install git',
}
const BUILD_TOOLS: Record<string, string> = {
  'apt-get': 'sudo apt-get install -y python3 make g++',
  dnf: 'sudo dnf install -y python3 make gcc-c++',
  yum: 'sudo yum install -y python3 make gcc-c++',
  pacman: 'sudo pacman -S --noconfirm python make gcc',
  apk: 'sudo apk add python3 make g++',
  zypper: 'sudo zypper install -y python3 make gcc-c++',
}
export const RAMU_INSTALL = 'npm install --global --allow-scripts=node-pty,esbuild @akalstack/ramu'

/** Names each tool the other computer lacks and the commands that add it there, in the order to run them. */
export function missingToolsMessage(target: string, report: Pick<RemoteReport, 'missing' | 'packages'>): string {
  const missing = new Set(report.missing ?? ['ramu'])
  const names = [
    ...(missing.has('git') ? ['Git'] : []),
    ...(missing.has('node') ? ['Node.js 26'] : []),
    ...(missing.has('ramu') ? ['Ramu'] : []),
  ]
  const packages = report.packages ?? ''
  const steps = [
    ...(missing.has('git') ? [GIT_INSTALL[packages] ?? 'Install Git with its package manager'] : []),
    ...(missing.has('node') ? ['Install Node.js 26 from https://nodejs.org/en/download'] : []),
    ...(missing.has('ramu') && BUILD_TOOLS[packages] ? [BUILD_TOOLS[packages]!] : []),
    ...(missing.has('ramu') ? [RAMU_INSTALL] : []),
  ]
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]
  const path = missing.has('ramu') ? ' If Ramu is installed, put it on the PATH of a non-interactive SSH login.' : ''
  return `${target} is missing ${list}. Run there:\n${steps.map((step) => `  ${step}`).join('\n')}\nthen try again.${path}`
}

/** Turns ssh's complaints into something a person can act on. */
export function explainSshFailure(target: string, stderr: string): string {
  const text = stderr.trim()
  if (/host key verification failed|remote host identification/i.test(text))
    return `${target} is not a trusted host yet. Run "ssh ${target}" once in a terminal, accept its key, then try again.`
  if (/permission denied|no more authentication methods/i.test(text))
    return `${target} needs key-based login. Add your key to ssh-agent or the host's IdentityFile; Ramu cannot answer password prompts.`
  if (/could not resolve|name or service not known|nodename nor servname/i.test(text))
    return `Cannot find ${target}. Check the name or the alias in ~/.ssh/config.`
  if (/connection (timed out|refused)|no route|network is unreachable/i.test(text))
    return `Cannot reach ${target}. Check that it is on and that SSH is allowed.`
  return text.split(/\r?\n/).filter(Boolean).pop() || `Cannot connect to ${target} over SSH`
}

type Run = (args: string[], input?: string, file?: string) => Promise<{ stdout: string; stderr: string; code: number }>
const runSsh: Run = (args, input, file = 'ssh') =>
  new Promise((resolve) => {
    const options = { timeout: 90_000, maxBuffer: 1_000_000, windowsHide: true }
    const child = execFile(file, args, options, (error, stdout, stderr) =>
      resolve({ stdout, stderr, code: error ? (typeof error.code === 'number' ? error.code : 255) : 0 }),
    )
    if (input !== undefined) child.stdin?.end(input)
  })

const freePort = (preferred?: number) =>
  new Promise<number>((resolve, reject) => {
    const attempt = (port: number) => {
      const probe = createServer()
      probe.once('error', () => (port ? attempt(0) : reject(new Error('No free local port for the tunnel'))))
      probe.listen(port, '127.0.0.1', () => {
        const bound = (probe.address() as { port: number }).port
        probe.close(() => resolve(bound))
      })
    }
    attempt(preferred ?? 0)
  })

const accepts = (port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = createConnection({ host: '127.0.0.1', port })
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('error', () => resolve(false))
  })

interface Tunnel {
  child: ChildProcess | null
  port: number
  stopped: boolean
  timer?: NodeJS.Timeout
  failures: number
}

export class SshComputers {
  private readonly tunnels = new Map<string, Tunnel>()
  constructor(
    private readonly servers: RemoteServers,
    private readonly run: Run = runSsh,
    private readonly launch: typeof spawn = spawn,
  ) {}

  /** Names that connect without an address: aliases from the SSH config, and on Windows the WSL distributions. */
  async hosts() {
    return [...(await listWslDistros()).map((name) => `wsl:${name}`), ...listSshHosts()]
  }

  /** Starts ramu on the other computer if needed and returns what it reported. */
  async provision(target: string, mode: 'pair' | 'ensure'): Promise<RemoteReport> {
    const safe = parseSshTarget(target)
    const command = shellCommand(safe, mode, REMOTE_PORT)
    const { stdout, stderr, code } = await this.run(command.args, REMOTE_SCRIPT, command.file)
    if (code !== 0 && !stdout.includes('{'))
      throw new Error(
        wslDistro(safe)
          ? `Cannot start ${safe}. Check that the distribution is installed and opens with "wsl -d ${wslDistro(safe)}".`
          : explainSshFailure(safe, stderr),
      )
    const report = parseRemoteReport(stdout)
    if (report.state === 'missing')
      throw new Error(
        wslDistro(safe)
          ? `Ramu is not installed in ${safe}. Open that distribution, install Ramu for Linux there, and try again.`
          : missingToolsMessage(safe, report),
      )
    if (report.state === 'failed')
      throw new Error(
        `Ramu could not start on ${safe}. Run "ramu serve --listen 127.0.0.1:${REMOTE_PORT}" there to see why.`,
      )
    if (report.state === 'not-listening')
      throw new Error(
        `Ramu is running on ${safe} without network access. Restart it there with --listen 127.0.0.1:${REMOTE_PORT}.`,
      )
    if (report.urls?.some((url) => url.startsWith('https:')))
      throw new Error(`${safe} serves HTTPS, which does not fit through an SSH tunnel. Add it by address instead.`)
    return report
  }

  /** Opens the tunnel and resolves with its local port once it accepts connections. */
  async open(id: string, target: string, remote: string, preferredPort?: number): Promise<number> {
    this.close(id)
    // WSL forwards the distribution's own port to Windows under the same number, so there is no local port to choose.
    const port = wslDistro(target) ? Number(remote.slice(remote.lastIndexOf(':') + 1)) : await freePort(preferredPort)
    const tunnel: Tunnel = { child: null, port, stopped: false, failures: 0 }
    this.tunnels.set(id, tunnel)
    try {
      await this.spawnTunnel(tunnel, target, remote)
    } catch (error) {
      this.close(id)
      throw error
    }
    return tunnel.port
  }

  /** First connection: start ramu over there, open a tunnel and trade a fresh code for a token through it. */
  async connect(
    target: string,
    deviceName: string,
    pair: (
      url: string,
      code: string,
      deviceName: string,
      sealKey?: string,
    ) => Promise<{ token: string; deviceId?: string; sealKey?: string }>,
  ): Promise<{
    token: string
    identity: PairedIdentity
    url: string
    route: SshRoute
    release: (id: string) => void
    discard: () => void
  }> {
    const safe = parseSshTarget(target)
    const report = await this.provision(safe, 'pair')
    if (!report.code || !report.listening) throw new Error(`${safe} did not create a pairing code`)
    const remote = remoteForward(report.listening),
      pending = `pending:${safe}`
    const port = await this.open(pending, safe, remote)
    const url = `http://127.0.0.1:${port}`
    try {
      // SSH already proved this computer, so the key it names is the host's own.
      const key = report.links?.[0] ? parsePairInput(report.links[0]).key : undefined
      const { token, deviceId, sealKey } = await pair(url, report.code, deviceName, ...(key ? [key] : []))
      return {
        token,
        identity: { ...(deviceId ? { deviceId } : {}), ...(sealKey ? { sealKey } : {}) },
        url,
        route: { target: safe, remote },
        release: (id) => this.rename(pending, id),
        discard: () => this.close(pending),
      }
    } catch (error) {
      this.close(pending)
      throw error
    }
  }

  private rename(from: string, to: string) {
    const tunnel = this.tunnels.get(from)
    if (tunnel) {
      this.tunnels.delete(from)
      this.tunnels.set(to, tunnel)
    }
  }

  /** For a saved computer: make sure ramu is running over there, then the tunnel is up. The URL follows the tunnel's port. */
  async ensure(id: string, saved: SavedServer): Promise<void> {
    if (!saved.ssh) return
    const live = this.tunnels.get(id)
    if (live && !live.stopped && live.child?.exitCode === null && (await accepts(live.port))) return
    const report = await this.provision(saved.ssh.target, 'ensure')
    if (isSealKey(report.sealKey)) this.servers.learnSealKey(id, report.sealKey)
    const port = await this.open(
      id,
      saved.ssh.target,
      remoteForward(report.listening!),
      Number(new URL(saved.url).port) || undefined,
    )
    if (new URL(saved.url).port !== String(port)) this.servers.setUrl(id, `http://127.0.0.1:${port}`)
  }

  /** Spawns ssh and waits for the forward; later drops restart it on the same local port. */
  private spawnTunnel(tunnel: Tunnel, target: string, remote: string): Promise<void> {
    return new Promise((resolve, reject) => {
      let stderr = '',
        ready = false
      const distro = wslDistro(target)
      const child = distro
        ? this.launch('wsl.exe', wslHolderArgs(distro), { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
        : this.launch('ssh', tunnelArgs(target, tunnel.port, remote), { stdio: ['ignore', 'ignore', 'pipe'] })
      tunnel.child = child
      child.stderr?.on('data', (chunk: Buffer) => {
        stderr = (stderr + chunk.toString()).slice(-2000)
      })
      const deadline = Date.now() + TUNNEL_WAIT_MS
      const poll = async () => {
        while (!ready && !tunnel.stopped && child.exitCode === null && Date.now() < deadline) {
          if (await accepts(tunnel.port)) {
            ready = true
            tunnel.failures = 0
            resolve()
            return
          }
          await new Promise((wake) => setTimeout(wake, 150))
        }
        if (!ready) {
          child.kill()
          reject(
            new Error(
              distro
                ? `${target} is running, but Windows cannot reach it on port ${tunnel.port}. Check that localhost forwarding is on in .wslconfig and that nothing else on Windows uses that port.`
                : explainSshFailure(target, stderr) || `The SSH tunnel to ${target} did not open`,
            ),
          )
        }
      }
      void poll()
      child.once('exit', () => {
        if (tunnel.stopped) return
        if (!ready) return
        tunnel.failures += 1
        const delay = Math.min(30_000, 1000 * 2 ** Math.min(tunnel.failures, 5))
        tunnel.timer = setTimeout(() => {
          if (!tunnel.stopped) void this.spawnTunnel(tunnel, target, remote).catch(() => {})
        }, delay)
      })
    })
  }

  close(id: string) {
    const tunnel = this.tunnels.get(id)
    if (!tunnel) return
    tunnel.stopped = true
    clearTimeout(tunnel.timer)
    tunnel.child?.kill()
    this.tunnels.delete(id)
  }

  closeAll() {
    for (const id of [...this.tunnels.keys()]) this.close(id)
  }
}
