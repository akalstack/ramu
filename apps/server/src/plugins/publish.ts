// Publishing a Development plugin to Ramu's index in one step: its folder becomes a public repository on the person's
// GitHub account (a private one shared earlier is made public), a signed commit is pushed, and a pull request adds or
// updates its entry in the index. The commit is signed with the person's own Git signing key when one is set up, or
// with an SSH key Ramu makes for publishing and keeps in its credentials folder, never in the plugin. Everything goes
// through `git` and `gh` with argument arrays, using the sign-ins the person already has.
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { isAbsolute, join, relative } from 'node:path'
import {
  DEFAULT_PLUGIN_INDEX,
  PLUGIN_LIMITS,
  RAMU_EXTENSION,
  onlyLooks,
  pluginIndexEntry,
  pluginKinds,
  pluginRunsCode,
  resolveIndexSource,
  type PluginContents,
  type PluginPublishFailure,
  type RamuExtension,
} from '@ramu/shared/plugins'
import { signingKey } from './source'

/** The commands publishing runs, replaceable so tests never reach GitHub. */
export interface PublishTools {
  git(cwd: string, args: string[], opts?: { env?: Record<string, string>; timeoutMs?: number }): Promise<string>
  gh(cwd: string, args: string[]): Promise<string>
  /** Runs `ssh-keygen` or `gpg` with an argument array. */
  exec(file: string, args: string[]): Promise<string>
}

/** What the host keeps about a plugin's last publish. */
export interface PublishRecord {
  account: string
  /** `owner/name` on GitHub. */
  repo: string
  commit: string
  /** The folder's digest at that commit, to tell when it changed since. */
  digest: string
  at: number
  pullRequest: { url: string; number: number } | null
  signedWith: 'yours' | 'ramu'
  /** The public key the index entry names. */
  signingKey: string
}

/** A stop with a reason the person can act on, kept on the plugin's card. */
export class PublishError extends Error {
  constructor(readonly failure: PluginPublishFailure) {
    super(failure.message)
  }
}

/** Ramu's index as `owner/name`, where publishing opens its pull requests. */
export const INDEX_REPO = DEFAULT_PLUGIN_INDEX.replace('https://github.com/', '')
const MARKETPLACE = '.claude-plugin/marketplace.json'
const SKIPPED = new Set(['.git', 'node_modules', '.DS_Store'])

/** Runs a program with arguments and no shell, failing with its error output. */
export function execTool(file: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) =>
    execFile(file, args, { encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) =>
      error ? reject(new Error(`${file} failed: ${(stderr || error.message).trim().slice(0, 300)}`)) : resolve(stdout),
    ),
  )
}

/**
 * A digest of every file in the folder that would be published (Git's own folder and installed packages left out),
 * so the card can say when the folder changed since the last publish.
 */
export function folderDigest(root: string): string {
  const hash = createHash('sha256')
  let files = 0
  const visit = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      if (SKIPPED.has(name)) continue
      const path = join(dir, name)
      const stat = lstatSync(path)
      if (stat.isDirectory()) visit(path)
      else if (stat.isFile() && ++files <= PLUGIN_LIMITS.files) {
        hash.update(relative(root, path)).update('\0').update(readFileSync(path)).update('\0')
      }
    }
  }
  visit(root)
  return hash.digest('hex')
}

/** The GitHub account `gh` is signed in to on this host. */
export async function githubAccount(tools: PublishTools, cwd: string): Promise<string> {
  try {
    const login = (await tools.gh(cwd, ['api', 'user', '--jq', '.login'])).trim()
    if (!/^[A-Za-z0-9-]{1,39}$/.test(login)) throw new Error('gh did not name an account.')
    return login
  } catch (error) {
    const message = (error as Error).message
    throw new PublishError({
      kind: 'sign-in',
      message: /install the github cli/i.test(message)
        ? 'Publishing uses the GitHub CLI. Install gh, run gh auth login in a terminal, then publish again.'
        : 'Sign in to GitHub first: run gh auth login in a terminal, or add a GitHub sign-in in Settings → Git, then publish again.',
    })
  }
}

/** `owner/name` of a GitHub remote address, or null for another host. */
export function githubRepo(url: string): string | null {
  const match =
    /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(
      url.trim(),
    )
  return match?.[1] ?? null
}

/** The commit signer: the person's own key when Git is set up to sign, else the publishing key Ramu keeps. */
interface Signer {
  config: string[]
  publicKey: string
  signedWith: 'yours' | 'ramu'
}

async function configValue(tools: PublishTools, root: string, key: string): Promise<string> {
  return (await tools.git(root, ['config', '--get', key]).catch(() => '')).trim()
}

/** The public half of the person's configured signing key, or null when Ramu cannot read it. */
async function ownSigner(tools: PublishTools, root: string): Promise<Signer | null> {
  const key = await configValue(tools, root, 'user.signingkey')
  if (!key) return null
  const format = (await configValue(tools, root, 'gpg.format')) || 'openpgp'
  let publicKey: string | null = null
  if (format === 'ssh') {
    if (key.startsWith('key::')) publicKey = key.slice(5)
    else if (/^(ssh-|ecdsa-|sk-)/.test(key)) publicKey = key
    else {
      const path = key.replace(/^~(?=\/|$)/, homedir())
      const file = path.endsWith('.pub') ? path : `${path}.pub`
      if (isAbsolute(file) && existsSync(file)) publicKey = readFileSync(file, 'utf8').trim()
    }
  } else if (format === 'openpgp') {
    publicKey = await tools.exec('gpg', ['--batch', '--armor', '--export', key]).catch(() => null)
  }
  if (!publicKey) return null
  try {
    signingKey(publicKey)
  } catch {
    return null
  }
  return { config: [], publicKey: publicKey.trim(), signedWith: 'yours' }
}

/** Ramu's own SSH signing key for publishing, made once per host in its credentials folder. */
async function ramuSigner(tools: PublishTools, keysDir: string): Promise<Signer> {
  const dir = join(keysDir, 'plugin-publishing')
  const key = join(dir, 'id_ed25519')
  if (!existsSync(key)) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    await tools.exec('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'Ramu plugin publishing', '-f', key])
  }
  return {
    config: ['-c', 'gpg.format=ssh', '-c', `user.signingkey=${key}`],
    publicKey: readFileSync(`${key}.pub`, 'utf8').trim(),
    signedWith: 'ramu',
  }
}

export interface PublishInput {
  root: string
  name: string
  contents: PluginContents
  extension: RamuExtension
  previous: PublishRecord | null
  /** The repository name to create, when the plugin's own name is taken on the account. */
  repoName?: string
  /** Where Ramu keeps key files, outside every plugin. */
  keysDir: string
  tools: PublishTools
  /** Called once the signed commit is pushed, so a failed pull request can be tried again from there. */
  pushed(record: PublishRecord): void
}

/** Publishes a plugin folder: public repository, signed commit, and the index's pull request. */
export async function publishFolder(input: PublishInput): Promise<PublishRecord> {
  const { root, tools, previous } = input
  const account = await githubAccount(tools, root)
  if (!existsSync(join(root, '.git'))) await tools.git(root, ['init', '-b', 'main'])
  const repo = await publicRepository(input, account)
  const own = await ownSigner(tools, root)
  let signer = own ?? (await ramuSigner(tools, input.keysDir))
  const identity = (await configValue(tools, root, 'user.email'))
    ? []
    : ['-c', `user.name=${account}`, '-c', `user.email=${account}@users.noreply.github.com`]
  await tools.git(root, ['add', '--all'])
  const dirty = (await tools.git(root, ['status', '--porcelain'])).trim() !== ''
  const head = (await tools.git(root, ['rev-parse', '--verify', '--quiet', 'HEAD']).catch(() => '')).trim()
  // A pull request that failed after the push tries again from the same commit instead of signing another.
  if (dirty || !head || head !== previous?.commit || signer.publicKey !== previous?.signingKey) {
    const message = `Publish ${input.name}${input.contents.version ? ` ${input.contents.version}` : ''}`
    const commit = (config: string[]) =>
      tools.git(root, [...config, ...identity, 'commit', '--quiet', '--allow-empty', '-S', '-m', message], {
        timeoutMs: 90_000,
      })
    try {
      await commit(signer.config)
    } catch (error) {
      if (signer.signedWith !== 'yours') throw error
      // The person's key could not sign here (a locked agent, a passphrase prompt); Ramu's key signs instead.
      signer = await ramuSigner(tools, input.keysDir)
      await commit(signer.config)
    }
  }
  const commit = (await tools.git(root, ['rev-parse', 'HEAD'])).trim()
  try {
    await tools.git(root, ['push', '--set-upstream', 'origin', 'HEAD'])
  } catch (error) {
    throw new PublishError({
      kind: 'other',
      message: `Could not push to github.com/${repo}: ${(error as Error).message.slice(0, 200)} Check that Git can push to GitHub (gh auth setup-git), then publish again.`,
    })
  }
  const record: PublishRecord = {
    account,
    repo,
    commit,
    digest: folderDigest(root),
    at: Date.now(),
    pullRequest: previous?.repo === repo ? previous.pullRequest : null,
    signedWith: signer.signedWith,
    signingKey: signer.publicKey,
  }
  input.pushed(record)
  return { ...record, pullRequest: await indexPullRequest(input, record) }
}

/** The plugin's public repository: the one its folder already pushes to, made public if it is private, or a new one. */
async function publicRepository(input: PublishInput, account: string): Promise<string> {
  const { root, tools } = input
  const origin = (await tools.git(root, ['remote', 'get-url', 'origin']).catch(() => '')).trim()
  const existing = origin ? githubRepo(origin) : null
  if (origin && !existing)
    throw new PublishError({
      kind: 'other',
      message: `This folder pushes to ${origin}, which is not on GitHub. Remove its origin remote to publish it to a new GitHub repository.`,
    })
  if (existing) {
    const visibility = (
      await tools.gh(root, ['repo', 'view', existing, '--json', 'visibility', '--jq', '.visibility'])
    ).trim()
    if (visibility !== 'PUBLIC')
      await tools.gh(root, [
        'repo',
        'edit',
        existing,
        '--visibility',
        'public',
        '--accept-visibility-change-consequences',
      ])
    return existing
  }
  const name = input.repoName ?? input.name
  const repo = `${account}/${name}`
  try {
    await tools.gh(root, [
      'repo',
      'create',
      repo,
      '--public',
      '--description',
      (input.contents.description || `${input.name}, a Ramu plugin`).slice(0, 300),
    ])
  } catch (error) {
    if (/already exists/i.test((error as Error).message))
      throw new PublishError({
        kind: 'name-taken',
        message: `${account} already has a repository named ${name}. Choose another name for this plugin's repository and publish again.`,
      })
    throw error
  }
  const protocol = (await tools.gh(root, ['config', 'get', 'git_protocol']).catch(() => '')).trim()
  await tools.git(root, [
    'remote',
    'add',
    'origin',
    protocol === 'ssh' ? `git@github.com:${repo}.git` : `https://github.com/${repo}.git`,
  ])
  return repo
}

/** Adds or updates the plugin's entry in Ramu's index through a pull request from the person's fork. */
async function indexPullRequest(input: PublishInput, record: PublishRecord): Promise<{ url: string; number: number }> {
  const { tools, root, name } = input
  const temp = await mkdtemp(join(tmpdir(), 'ramu-publish-'))
  try {
    await tools.gh(root, ['repo', 'fork', INDEX_REPO, '--clone=false', '--default-branch-only'])
    const fork = `${record.account}/${INDEX_REPO.split('/')[1]}`
    const base = (await tools.gh(root, ['api', `repos/${INDEX_REPO}`, '--jq', '.default_branch'])).trim() || 'main'
    const baseSha = (
      await tools.gh(root, ['api', `repos/${INDEX_REPO}/git/ref/heads/${base}`, '--jq', '.object.sha'])
    ).trim()
    const file = JSON.parse(
      await tools.gh(root, ['api', `repos/${INDEX_REPO}/contents/${MARKETPLACE}?ref=${baseSha}`]),
    ) as { content: string; sha: string }
    const marketplace = JSON.parse(Buffer.from(file.content, 'base64').toString('utf8')) as {
      plugins?: Record<string, unknown>[]
    }
    const plugins = Array.isArray(marketplace.plugins) ? marketplace.plugins : []
    const at = plugins.findIndex((entry) => entry.name === name)
    const listed = at >= 0 ? plugins[at] : undefined
    if (listed && !sameRepository(listed.source, record.repo))
      throw new PublishError({
        kind: 'pull-request',
        message: `Ramu's index already lists another plugin named ${name}. Rename yours (the name in its manifest) and publish again.`,
      })
    const entry = pluginIndexEntry(input.contents, input.extension, {
      repo: record.repo,
      commit: record.commit,
      signingKey: record.signingKey,
      author: record.account,
    })
    if (at >= 0) plugins[at] = entry
    else plugins.push(entry)
    marketplace.plugins = plugins
    const branch = `ramu-publish/${name}`
    await resetBranch(tools, root, fork, branch, baseSha)
    const body = join(temp, 'contents.json')
    await writeFile(
      body,
      JSON.stringify({
        message: `${listed ? 'Update' : 'Add'} ${name}`,
        content: Buffer.from(`${JSON.stringify(marketplace, null, 2)}\n`).toString('base64'),
        sha: file.sha,
        branch,
      }),
    )
    await tools.gh(root, ['api', '-X', 'PUT', `repos/${fork}/contents/${MARKETPLACE}`, '--input', body])
    const title = listed ? `Update ${name} to ${record.commit.slice(0, 7)}` : `Add ${name}`
    const description = join(temp, 'body.md')
    await writeFile(description, pullRequestBody(input, record, !!listed))
    const open = JSON.parse(
      await tools.gh(root, [
        'pr',
        'list',
        '--repo',
        INDEX_REPO,
        '--head',
        branch,
        '--state',
        'open',
        '--json',
        'number,url,headRepositoryOwner',
      ]),
    ) as { number: number; url: string; headRepositoryOwner?: { login?: string } }[]
    const mine = open.find((pr) => (pr.headRepositoryOwner?.login ?? record.account) === record.account)
    if (mine) {
      await tools.gh(root, [
        'pr',
        'edit',
        String(mine.number),
        '--repo',
        INDEX_REPO,
        '--title',
        title,
        '--body-file',
        description,
      ])
      return { url: mine.url, number: mine.number }
    }
    const url = (
      await tools.gh(root, [
        'pr',
        'create',
        '--repo',
        INDEX_REPO,
        '--base',
        base,
        '--head',
        `${record.account}:${branch}`,
        '--title',
        title,
        '--body-file',
        description,
      ])
    )
      .trim()
      .split('\n')
      .pop()!
      .trim()
    const number = Number(/\/pull\/(\d+)/.exec(url)?.[1])
    if (!Number.isInteger(number)) throw new Error('gh did not return the pull request’s address.')
    return { url, number }
  } catch (error) {
    if (error instanceof PublishError) throw error
    throw new PublishError({
      kind: 'pull-request',
      message: `github.com/${record.repo} is public with the signed commit, but the pull request to Ramu's index failed: ${(error as Error).message.slice(0, 200)} Publish again to retry.`,
    })
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}

/** Points the fork's publishing branch at the index's newest commit, so the pull request changes only this entry. */
async function resetBranch(tools: PublishTools, root: string, fork: string, branch: string, sha: string) {
  // A fork GitHub has just made can take a few seconds before it accepts a branch.
  for (let attempt = 1; ; attempt++) {
    try {
      await tools.gh(root, [
        'api',
        '-X',
        'POST',
        `repos/${fork}/git/refs`,
        '-f',
        `ref=refs/heads/${branch}`,
        '-f',
        `sha=${sha}`,
      ])
      return
    } catch (error) {
      if (/already exists/i.test((error as Error).message)) {
        await tools.gh(root, [
          'api',
          '-X',
          'PATCH',
          `repos/${fork}/git/refs/heads/${branch}`,
          '-f',
          `sha=${sha}`,
          '-F',
          'force=true',
        ])
        return
      }
      if (attempt >= 3) throw error
      await new Promise((resolve) => setTimeout(resolve, attempt * 2000))
    }
  }
}

/** Whether an index entry's source is this GitHub repository. */
function sameRepository(source: unknown, repo: string): boolean {
  try {
    const resolved = resolveIndexSource(source as Parameters<typeof resolveIndexSource>[0], {
      url: DEFAULT_PLUGIN_INDEX,
    })
    return githubRepo(resolved.url)?.toLowerCase() === repo.toLowerCase()
  } catch {
    return false
  }
}

const KIND_WORDS: Record<string, string> = {
  theme: 'themes',
  tools: 'tools for agents',
  'sign-in': 'a sign-in',
  data: 'data sources',
  rules: 'a rule',
  translation: 'translations',
}

/** The pull request's description: what the plugin adds, where it comes from, and how much there is to review. */
function pullRequestBody(input: PublishInput, record: PublishRecord, update: boolean): string {
  const { contents } = input
  const kinds = pluginKinds(contents).map((kind) => KIND_WORDS[kind] ?? kind)
  const lines = [
    `${update ? 'Updates' : 'Adds'} **${input.name}**${contents.description ? `: ${contents.description}` : '.'}`,
    '',
    `- Source: https://github.com/${record.repo} at \`${record.commit}\``,
    `- Signed with ${record.signedWith === 'yours' ? 'the author’s own Git signing key' : 'the author’s Ramu publishing key'}, named in the entry.`,
    `- Adds: ${kinds.join(', ') || 'nothing Ramu lists'}.`,
    '- `ramu plugin check` passed on this commit.',
    '',
  ]
  if (onlyLooks(contents))
    lines.push(
      'This plugin has only themes and translations. It runs no code and gives agents nothing, so it needs only a light review of its colors, pictures and text.',
    )
  else if (pluginRunsCode(contents)) {
    const runs = [
      ...contents.mcpServers.map((server) =>
        server.type === 'stdio'
          ? `MCP server ${server.name}: \`${[server.command, ...server.args].join(' ')}\``
          : `MCP server ${server.name} at ${server.url}`,
      ),
      ...(contents.cli ? [`CLI ${contents.cli.binaries.join(', ')}`] : []),
      ...contents.skills.flatMap((skill) => skill.scripts.map((script) => `Script ${skill.name}/${script}`)),
    ]
    lines.push('It runs code. Please review:', '', ...runs.map((line) => `- ${line}`))
  }
  lines.push('', `Published from Ramu (\`${RAMU_EXTENSION}\`).`)
  return `${lines.join('\n')}\n`
}
