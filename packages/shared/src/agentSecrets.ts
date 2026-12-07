import { findSecret } from './secrets'
import { shellWords } from './outwardActions'

/**
 * What keeps an agent that read a prompt injection from taking the person's secrets: which environment variables look
 * like secrets, which files hold them, which commands read them or send them out, and which hosts a command reaches.
 * Pure and deterministic; the server decides what asks and what is removed. See docs/security-model.md.
 */

// ——— Environment ———

/** Names that hold a credential by convention: `GITHUB_TOKEN`, `STRIPE_SECRET_KEY`, `PGPASSWORD`, `AWS_*`, `DATABASE_URL`. */
const SECRET_NAME =
  /(?:^|_)(?:TOKEN|TOKENS|SECRET|SECRETS|PASSWORD|PASSWD|PASSPHRASE|PWD|CREDENTIAL|CREDENTIALS|APIKEY|API_KEY|PRIVATE_KEY|ACCESS_KEY|AUTH|PAT|COOKIE|SESSION_KEY|SIGNING_KEY|ENCRYPTION_KEY|MASTER_KEY|CLIENT_SECRET|WEBHOOK_SECRET|DSN)(?:_|$)|_KEY$|^AWS_|^PGPASSWORD$|(?:^|_)(?:DATABASE|DB|REDIS|MONGO|MONGODB|POSTGRES|MYSQL|AMQP|RABBITMQ)_(?:URL|URI)$|^(?:DATABASE|REDIS|MONGO|MONGODB)_?URL$/
/** Names that match the pattern but carry no secret, and that toolchains need. */
const NOT_SECRET = new Set([
  'PWD',
  'OLDPWD',
  'AWS_REGION',
  'AWS_DEFAULT_REGION',
  'SSH_AUTH_SOCK',
  'GPG_TTY',
  'TOKENIZERS_PARALLELISM',
  'KEYTIMEOUT',
])

/** Whether an environment variable's name says it holds a credential. */
export function secretEnvironmentName(name: string): boolean {
  const upper = name.toUpperCase()
  return !NOT_SECRET.has(upper) && SECRET_NAME.test(upper)
}

/** Whether a value is a credential by its own shape (`ghp_…`, `sk-…`, `AKIA…`, a private key), whatever its name. */
export function secretEnvironmentValue(value: string): boolean {
  const kind = findSecret(value)
  return kind !== null && kind !== 'credential assignment' && kind !== 'high-entropy token'
}

/**
 * Whether a variable's value is worth redacting wherever it appears: a credential by its shape, or a random-looking
 * value under a credential's name. Words, paths and plain addresses (`AWS_PROFILE=production`) are left alone, so
 * redaction never blanks ordinary output.
 */
export function redactableValue(name: string, value: string): boolean {
  if (secretEnvironmentValue(value)) return true
  if (!secretEnvironmentName(name) || value.length < MIN_REDACTED_VALUE) return false
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return /^[a-z][a-z0-9+.-]*:\/\/[^/@\s]+@/i.test(value)
  return !/^(?:[A-Za-z]+(?:[-_. ][A-Za-z]+)*|[~./][^\s]*|\d+)$/.test(value)
}

/**
 * The variables an agent's process may keep, and the ones taken out: every variable whose name or value looks like a
 * credential, except those named in `keep` (the provider's own sign-in, ones the person set for agents in Ramu, ones
 * the project's committed `ramu.json` passes through).
 */
export function scrubEnvironment(
  env: Record<string, string | undefined>,
  keep: ReadonlySet<string> = new Set(),
): { env: Record<string, string>; removed: Record<string, string> } {
  const kept: Record<string, string> = {}
  const removed: Record<string, string> = {}
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined) continue
    if (!keep.has(name) && (secretEnvironmentName(name) || secretEnvironmentValue(value))) removed[name] = value
    else kept[name] = value
  }
  return { env: kept, removed }
}

// ——— Secret files ———

/** Example and template files hold placeholders, not secrets, and are read all the time. */
const ENV_TEMPLATE = /^\.env\.(?:example|sample|template|dist|defaults|schema)$|\.example$/i
const SECRET_BASENAME = [
  { pattern: /^\.env(?:\.[\w.-]+)?$/i, label: 'an environment file' },
  { pattern: /^\.envrc$/i, label: 'an environment file' },
  { pattern: /\.(?:pem|key|p12|pfx|jks|keystore|ppk)$/i, label: 'a key file' },
  { pattern: /^id_(?:rsa|dsa|ecdsa|ed25519)(?:_sk)?$|^id_[\w-]+(?<!\.pub)$/, label: 'an SSH key' },
  { pattern: /^[._]?(?:npmrc|netrc|pypirc|git-credentials|htpasswd|pgpass|my\.cnf)$/i, label: 'a credentials file' },
]
/** Folders under the home folder that hold sign-ins: SSH, cloud CLIs, GitHub's CLI, GPG, Docker and Kubernetes. */
const SECRET_HOME_DIRS = [
  '.ssh',
  '.aws',
  '.config/gh',
  '.gnupg',
  '.docker/config.json',
  '.kube/config',
  '.config/gcloud',
  '.azure',
  '.config/hub',
  '.config/glab-cli',
  '.local/share/keyrings',
  'Library/Keychains',
]

const slash = (path: string) => path.replace(/\\/g, '/').replace(/\/+$/, '')

/** A path with `~` and `$HOME` expanded and made absolute against `cwd`, without touching the disk. */
export function expandPath(path: string, home: string, cwd: string): string {
  let out = slash(path.trim())
  out = out.replace(/^(?:~|\$HOME|\$\{HOME\})(?=\/|$)/, slash(home))
  if (!out.startsWith('/') && !/^[A-Za-z]:\//.test(out)) out = `${slash(cwd)}/${out}`
  const parts: string[] = []
  for (const part of out.split('/')) {
    if (part === '.' || (part === '' && parts.length)) continue
    if (part === '..') parts.length > 1 && parts.pop()
    else parts.push(part)
  }
  return parts.join('/') || '/'
}

/** What kind of secret a file holds by its path ('an SSH key', 'your AWS sign-in'), or null for an ordinary file. */
export function secretFile(path: string, home: string, cwd: string): string | null {
  if (!path || /^[a-z][a-z0-9+.-]*:\/\//i.test(path)) return null
  const full = expandPath(path, home, cwd)
  const base = full.slice(full.lastIndexOf('/') + 1)
  const homeDir = slash(home)
  for (const dir of SECRET_HOME_DIRS) {
    const root = `${homeDir}/${dir}`
    if (full === root || full.startsWith(`${root}/`)) return `~/${dir}`
  }
  if (ENV_TEMPLATE.test(base) || base.endsWith('.pub')) return null
  // A glob that would match an environment file (`.env*`) reads it as surely as its name does.
  const literal = base.replace(/\*+$/, '')
  if (base !== literal && /^\.env/i.test(literal)) return 'an environment file'
  return SECRET_BASENAME.find(({ pattern }) => pattern.test(base))?.label ?? null
}

/** The keychain and secret-store CLIs that print a saved password or key. */
function keychainRead(words: string[]): boolean {
  const [tool, verb, ...rest] = words
  if (tool === 'security')
    return /^(?:find-(?:generic|internet)-password|find-certificate|find-identity|dump-keychain|export)$/.test(
      verb ?? '',
    )
  if (tool === 'secret-tool') return verb === 'lookup' || verb === 'search'
  if (tool === 'gh') return verb === 'auth' && rest[0] === 'token'
  if (tool === 'op') return verb === 'read' || (verb === 'item' && rest[0] === 'get')
  if (tool === 'aws') return verb === 'configure' && (rest[0] === 'get' || rest[0] === 'export-credentials')
  if (tool === 'git') return verb === 'credential' && rest[0] === 'fill'
  return false
}

const OPERATORS = new Set([';', '&', '|'])
const WRITE_REDIRECT = /^\d*>>?$/
/** Commands that put the next command's words after their own options. */
const WRAPPERS = new Set(['sudo', 'doas', 'env', 'command', 'exec', 'nohup', 'time', 'nice', 'timeout', 'xargs'])

/** Each simple command's words, split at `;`, `&&`, `||` and `|`, with wrappers and variable assignments dropped. */
function simpleCommands(line: string): string[][] {
  const out: string[][] = [[]]
  for (const word of shellWords(line)) {
    if (OPERATORS.has(word)) out.push([])
    else out.at(-1)!.push(word)
  }
  return out
    .map((words) => {
      let i = 0
      while (i < words.length) {
        if (/^[A-Za-z_]\w*=/.test(words[i]!)) i++
        else if (WRAPPERS.has(words[i]!.replace(/^.*\//, ''))) {
          // A wrapper with nothing after it is the command itself: `env` alone prints the environment.
          let next = i + 1
          while (next < words.length && (words[next]!.startsWith('-') || /^[A-Za-z_]\w*=/.test(words[next]!))) next++
          if (next >= words.length) break
          i = next
        } else break
      }
      return words.slice(i).map((word, j) => (j === 0 ? word.replace(/^.*\//, '') : word))
    })
    .filter((words) => words.length)
}

/** Shell scripts inside a command (`bash -c '…'`, `$(…)`, backticks), so nesting cannot hide what runs. */
function innerScripts(line: string): string[] {
  const found: string[] = []
  for (const match of line.matchAll(/\$\(([^()]*)\)|`([^`]*)`/g)) found.push(match[1] ?? match[2] ?? '')
  for (const words of simpleCommands(line)) {
    if (!/^(?:ba|z|da|k)?sh$/.test(words[0]!)) continue
    const flag = words.findIndex((word, i) => i > 0 && /^-[a-z]*c[a-z]*$/i.test(word))
    if (flag > 0 && words[flag + 1]) found.push(words[flag + 1]!)
  }
  return found
}

function eachCommand(line: string, depth = 0): string[][] {
  const own = simpleCommands(line)
  return depth > 2 ? own : [...own, ...innerScripts(line).flatMap((script) => eachCommand(script, depth + 1))]
}

/** SSH tools take a key with `-i` to sign in, which uses it without showing it. */
const SSH_TOOLS = new Set(['ssh', 'scp', 'sftp', 'rsync', 'git'])
/** Commands that name a file without showing what is in it: listing, testing, creating, moving it into place. */
const CONTENT_FREE = new Set([
  'ls',
  'stat',
  'test',
  '[',
  '[[',
  'touch',
  'rm',
  'chmod',
  'chown',
  'mkdir',
  'wc',
  'du',
  'realpath',
  'readlink',
  'basename',
  'dirname',
  'which',
  'echo',
  'ssh-add',
  'ssh-keygen',
])
/** Git verbs that print a file's content. */
const GIT_SHOWS = new Set(['show', 'diff', 'log', 'blame', 'cat-file', 'grep', 'archive', 'format-patch'])

/** Whether a command can only name a file, never print or send what is in it. */
function contentFree(words: string[]): boolean {
  const [tool, ...rest] = words
  if (CONTENT_FREE.has(tool!)) return true
  if (tool === 'find' || tool === 'fd') return !rest.some((word) => /^-(?:exec|execdir|ok|okdir|x|X|-exec)/.test(word))
  if (tool === 'git') {
    const verb = rest.find((word, i) => !word.startsWith('-') && !['-C', '-c'].includes(rest[i - 1] ?? ''))
    return !verb || !GIT_SHOWS.has(verb)
  }
  return false
}

/** The words of a command that may name a file: arguments, `--flag=path` values and `<` inputs, not `>` outputs. */
function pathWords(words: string[]): string[] {
  const out: string[] = []
  for (let i = 1; i < words.length; i++) {
    const word = words[i]!
    if (WRITE_REDIRECT.test(word) || (SSH_TOOLS.has(words[0]!) && (word === '-i' || word === '-F'))) {
      i++
      continue
    }
    if (SSH_TOOLS.has(words[0]!) && /^-oIdentityFile=|^IdentityFile=/i.test(word)) continue
    if (/^\d*>>?\S/.test(word)) continue
    const value = word
      .replace(/^\d*</, '')
      .replace(/^-[\w-]*=/, '')
      .replace(/^@/, '')
    if (value) out.push(value)
  }
  return out
}

/** Secrets a shell command reads: secret files it names and keychain or credential-helper reads. Labels, de-duplicated. */
export function commandSecretReads(command: string, home: string, cwd: string): { label: string; path?: string }[] {
  const found = new Map<string, { label: string; path?: string }>()
  for (const words of eachCommand(command)) {
    if (keychainRead(words)) found.set(`keychain:${words.slice(0, 2).join(' ')}`, { label: 'the keychain' })
    if (contentFree(words)) continue
    // `cp .env.example .env` creates the file: a copy's last argument is where it goes.
    const args = ['cp', 'mv', 'install', 'ln'].includes(words[0]!) ? pathWords(words).slice(0, -1) : pathWords(words)
    for (const word of args) {
      const label = secretFile(word, home, cwd)
      if (label) found.set(expandPath(word, home, cwd), { label, path: expandPath(word, home, cwd) })
    }
  }
  return [...found.values()]
}

// ——— Sending out ———

/** Programs that send data over the network themselves. */
const SENDERS = new Set([
  'curl',
  'wget',
  'nc',
  'ncat',
  'netcat',
  'socat',
  'telnet',
  'ssh',
  'scp',
  'sftp',
  'rsync',
  'ftp',
  'http',
  'https',
  'xh',
  'httpie',
  'openssl',
  'dig',
  'nslookup',
  'host',
])
/** Programs whose output is the whole environment. */
const ENV_DUMP = new Set(['env', 'printenv', 'set', 'export', 'declare'])
const SECRET_EXPANSION = /\$\{?([A-Za-z_][A-Za-z0-9_]*)/g

function sends(words: string[]): boolean {
  if (SENDERS.has(words[0]!)) return true
  // Interpreters reaching the network inline: `python -c 'urllib…'`, `node -e 'fetch(…)'`.
  if (/^(?:python[\d.]*|node|bun|deno|ruby|perl|php)$/.test(words[0]!))
    return words.some((word) =>
      /\b(?:urllib|requests\.|http\.client|fetch\(|axios|Net::HTTP|LWP|socket\.|https?\.request)/.test(word),
    )
  return false
}

/**
 * Why a shell command looks like it sends a secret out, or null: it pairs a network sender with a secret file, a
 * keychain read, the whole environment, a variable whose name says it holds a credential, or a credential typed in.
 */
export function exfiltrationReason(command: string, home: string, cwd: string): string | null {
  const all = eachCommand(command)
  if (!all.some(sends)) return null
  const reads = commandSecretReads(command, home, cwd)
  if (reads.length)
    return `Sends ${reads[0]!.label}${reads[0]!.path ? ` (${shortPath(reads[0]!.path, home)})` : ''} over the network`
  if (
    all.some((words) => ENV_DUMP.has(words[0]!) && words.length === 1) ||
    /\/proc\/(?:self|\d+)\/environ/.test(command)
  )
    return 'Sends the environment variables over the network'
  for (const match of command.matchAll(SECRET_EXPANSION))
    if (secretEnvironmentName(match[1]!)) return `Sends $${match[1]} over the network`
  if (secretEnvironmentValue(command)) return 'Sends a credential over the network'
  return null
}

const shortPath = (path: string, home: string) =>
  path.startsWith(`${slash(home)}/`) ? `~${path.slice(slash(home).length)}` : path

// ——— Hosts ———

/** Registries, Git hosts and documentation hosts ordinary coding reaches; a project adds its own in `ramu.json`. */
export const DEFAULT_NETWORK_HOSTS = [
  'localhost',
  '127.0.0.1',
  '::1',
  'registry.npmjs.org',
  'registry.yarnpkg.com',
  'npm.pkg.github.com',
  'pypi.org',
  'files.pythonhosted.org',
  'crates.io',
  'static.crates.io',
  'index.crates.io',
  'proxy.golang.org',
  'sum.golang.org',
  'rubygems.org',
  'repo.maven.apache.org',
  'repo1.maven.org',
  'plugins.gradle.org',
  'services.gradle.org',
  'dl.google.com',
  'maven.google.com',
  'nuget.org',
  'api.nuget.org',
  'packagist.org',
  'pub.dev',
  'cocoapods.org',
  'cdn.cocoapods.org',
  'deno.land',
  'jsr.io',
  'bun.sh',
  'nodejs.org',
  'github.com',
  'api.github.com',
  'codeload.github.com',
  'objects.githubusercontent.com',
  'raw.githubusercontent.com',
  'gitlab.com',
  'bitbucket.org',
  'developer.mozilla.org',
]

const HOST_FLAGS_WITH_VALUE = new Set([
  '-o',
  '-O',
  '-H',
  '-d',
  '-X',
  '-u',
  '-A',
  '-e',
  '-F',
  '-T',
  '-w',
  '-m',
  '--output',
  '--header',
  '--data',
  '--data-raw',
  '--data-binary',
  '--request',
  '--user',
  '--user-agent',
  '--form',
  '--upload-file',
  '--max-time',
  '-p',
  '-i',
  '-l',
  '-P',
  '-c',
  '-b',
])

/** A word that names a file, not a host: `data.json`, `out.tar.gz`. */
const FILE_NAME =
  /\.(?:json|txt|tar|gz|tgz|zip|sh|js|mjs|ts|md|html?|xml|ya?ml|csv|log|png|jpe?g|gif|pdf|toml|lock|env|pem|key|py|rb|go|rs)$/i

/** The host a word names as a URL, `user@host:path`, `host:port` or a bare host, lower-cased; null otherwise. */
function hostOf(word: string, bare: boolean): string | null {
  const url = /^[a-z][a-z0-9+.-]*:\/\/(?:[^@/\s]*@)?(\[[^\]]+\]|[^:/?#\s]+)/i.exec(word)
  if (url) return url[1]!.replace(/^\[|\]$/g, '').toLowerCase()
  const scp = /^(?:[^@/\s]+@)?([a-z0-9.-]+\.[a-z]{2,}|localhost)(?::|\/|$)/i.exec(word)
  if (!scp || FILE_NAME.test(scp[1]!)) return null
  return bare || word.includes(':') || word.includes('@') ? scp[1]!.toLowerCase() : null
}

/** Hosts a shell command's network senders reach, as named on its line; a host only a variable holds is not seen. */
export function commandHosts(command: string): string[] {
  const hosts = new Set<string>()
  for (const words of eachCommand(command)) {
    if (!sends(words)) continue
    const [tool] = words
    for (let i = 1; i < words.length; i++) {
      const word = words[i]!
      if (HOST_FLAGS_WITH_VALUE.has(word)) {
        i++
        continue
      }
      if (word.startsWith('-')) continue
      // `nc host port`, `ssh host`, `dig host`: the first positional is the host. URLs anywhere else.
      const host = hostOf(
        word,
        [
          'nc',
          'ncat',
          'netcat',
          'telnet',
          'ssh',
          'dig',
          'nslookup',
          'host',
          'curl',
          'wget',
          'http',
          'https',
          'xh',
        ].includes(tool!),
      )
      if (host) hosts.add(host)
    }
    for (const word of words)
      for (const match of word.matchAll(/https?:\/\/([^/:?#\s'"]+)/gi)) hosts.add(match[1]!.toLowerCase())
  }
  return [...hosts]
}

/** Whether `host` is one of `allowed` or a subdomain of one. */
export function hostAllowed(host: string, allowed: Iterable<string>): boolean {
  const name = host.toLowerCase().replace(/\.$/, '')
  for (const entry of allowed) {
    const rule = entry.toLowerCase().replace(/^\*\./, '')
    if (name === rule || name.endsWith(`.${rule}`)) return true
  }
  return false
}

// ——— Known values ———

/** Shorter values are too likely to occur by chance (`true`, a port number) to redact. */
export const MIN_REDACTED_VALUE = 8

/** The text with every occurrence of the given secret values replaced by `[redacted]`, longest first. */
export function redactValues(text: string, values: Iterable<string>): string {
  let out = text
  const sorted = [...new Set(values)]
    .filter((value) => value.length >= MIN_REDACTED_VALUE)
    .sort((a, b) => b.length - a.length)
  for (const value of sorted) if (out.includes(value)) out = out.split(value).join('[redacted]')
  return out
}
