// The server behind an SSH remote whose address is a name from the person's SSH configuration (`git@work:team/app`).
// Only the configuration files are read: `ssh -G` would also run their `Match exec` commands, which may connect.
import { readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isIP } from 'node:net'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { forgeKind, publicServiceHost } from '@ramu/shared/forgeHosts'

type Directive = { key: string; args: string[] } | { included: Directive[] }

const MAX_BYTES = 256 * 1024
const MAX_FILES = 64
const MAX_DEPTH = 5
/** How long the files are trusted. Each checkout's remote is kept longer, so most calls never get here. */
const TTL = 60_000

/** `*` and `?` as SSH and file names use them, compared without case. */
const glob = (pattern: string) =>
  new RegExp(
    `^${pattern
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*+/g, '.*')
      .replace(/\?/g, '.')}$`,
    'i',
  )

function parseLine(line: string): { key: string; args: string[] } | null {
  const match = /^\s*([A-Za-z]+)(?:\s*=\s*|\s+)(.*)$/.exec(line)
  if (!match) return null
  const args = [...match[2]!.matchAll(/"([^"]*)"|(\S+)/g)].map((part) => part[1] ?? part[2]!)
  const comment = args.findIndex((arg) => arg.startsWith('#'))
  return { key: match[1]!.toLowerCase(), args: comment < 0 ? args : args.slice(0, comment) }
}

/** The files an `Include` names; wildcards are followed in the file name only. */
async function includedFiles(pattern: string, folder: string): Promise<string[]> {
  const home = pattern.replace(/^~(?=\/|\\|$)/, homedir())
  const path = isAbsolute(home) ? home : join(folder, home)
  if (!/[*?]/.test(basename(path))) return [path]
  const matches = glob(basename(path))
  const names = await readdir(dirname(path)).catch(() => [] as string[])
  return names
    .filter((name) => !name.startsWith('.') && matches.test(name))
    .sort()
    .map((name) => join(dirname(path), name))
}

async function readConfig(path: string, folder: string, left: { files: number }, depth = 0): Promise<Directive[]> {
  if (depth > MAX_DEPTH || left.files-- <= 0) return []
  const text = await stat(path)
    .then((found) => (found.isFile() && found.size <= MAX_BYTES ? readFile(path, 'utf8') : ''))
    .catch(() => '')
  const directives: Directive[] = []
  for (const line of text.split(/\r?\n/)) {
    const directive = parseLine(line)
    if (directive?.key !== 'include') {
      if (directive) directives.push(directive)
      continue
    }
    for (const pattern of directive.args)
      for (const file of await includedFiles(pattern, folder))
        directives.push({ included: await readConfig(file, folder, left, depth + 1) })
  }
  return directives
}

/** Whether a `Host` or `Match` line covers this name. A `Match` that asks anything but the name is not followed. */
function covers(key: string, args: readonly string[], name: string): boolean {
  let patterns = args
  if (key === 'match') {
    if (args.length === 1 && args[0]!.toLowerCase() === 'all') return true
    if (args.length !== 2 || !/^(?:original)?host$/i.test(args[0]!)) return false
    patterns = args[1]!.split(',')
  }
  if (patterns.some((pattern) => pattern.startsWith('!') && glob(pattern.slice(1)).test(name))) return false
  return patterns.some((pattern) => !pattern.startsWith('!') && glob(pattern).test(name))
}

/** The first `HostName` that applies to a name, as SSH takes the first value it meets. */
function hostNameIn(directives: readonly Directive[], name: string): string | null {
  let applies = true
  for (const directive of directives) {
    if ('included' in directive) {
      const found = applies ? hostNameIn(directive.included, name) : null
      if (found) return found
    } else if (directive.key === 'host' || directive.key === 'match')
      applies = covers(directive.key, directive.args, name)
    else if (applies && directive.key === 'hostname' && directive.args[0])
      return directive.args[0].replace(/%([%h])/g, (_all, token: string) => (token === 'h' ? name : '%')).toLowerCase()
  }
  return null
}

let config: { at: number; home: string; directives: Promise<Directive[]> } | null = null

function sshConfig(): Promise<Directive[]> {
  const home = homedir()
  if (config && config.home === home && Date.now() - config.at < TTL) return config.directives
  const left = { files: MAX_FILES }
  const directives = (async () => {
    const own = await readConfig(join(home, '.ssh', 'config'), join(home, '.ssh'), left)
    const system = process.platform === 'win32' ? [] : await readConfig('/etc/ssh/ssh_config', '/etc/ssh', left)
    // Each file starts outside any `Host` block.
    return [{ included: own }, { included: system }]
  })()
  config = { at: Date.now(), home, directives }
  return directives
}

/** A name no server on the internet can have, so only the SSH configuration gives it a meaning. */
const onlyAnAlias = (host: string) => !isIP(host) && !/\.(?:[a-z]{2,63}|xn--[a-z0-9-]+)$/.test(host)

/** The server an SSH remote's host name means; the name itself when nothing says otherwise. */
async function serverOf(written: string): Promise<string> {
  const host = written.toLowerCase()
  const known = publicServiceHost(host)
  if (known) return known
  const real = hostNameIn(await sshConfig(), host)
  if (real) {
    const service = publicServiceHost(real) ?? (forgeKind(real) === 'github' ? null : real)
    if (service) return service
    // A server's own name stays: its `HostName` may be an address or a door for SSH alone, where its API is not.
    if (onlyAnAlias(host) && real.includes('.') && !isIP(real)) return real
    return host
  }
  // `bitbucket.org-work`, the usual way to name a second account, where the configuration could not be followed.
  return /^(github\.com|gitlab\.com|bitbucket\.org)[-_][^.]*$/.exec(host)?.[1] ?? host
}

/** A remote's address with the server it really is on, for an SSH one that names it by an alias. No network. */
export async function withRealServer(url: string): Promise<string> {
  const match =
    /^(ssh:\/\/(?:[^@/\s]+@)?)([A-Za-z0-9._-]+)((?::\d+)?\/.*)$/i.exec(url) ??
    (/^[A-Za-z][A-Za-z0-9+.-]*:\/\/|^[A-Za-z]:[\\/]/.test(url)
      ? null
      : /^((?:[^@/\s:]+@)?)([A-Za-z0-9._-]+)(:.+)$/.exec(url))
  return match ? `${match[1]}${await serverOf(match[2]!)}${match[3]}` : url
}
