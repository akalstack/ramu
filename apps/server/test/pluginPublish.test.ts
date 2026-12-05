// Publishing a Development plugin with `gh` stubbed and Git's network commands recorded: everything else (the commit,
// its signature, the key) runs for real in temporary folders, so nothing reaches GitHub.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import {
  listedKinds,
  onlyLooks,
  parseInstallLink,
  pluginKinds,
  readMarketplace,
  type IndexEntry,
} from '@ramu/shared/plugins'
import { DEFAULT_THEME, exportThemePackage, type RamuTheme } from '@ramu/shared/theme'
import { readPluginFolder } from '../src/plugins/folder'
import { execTool, type PublishTools } from '../src/plugins/publish'
import { PluginService } from '../src/plugins/service'
import { signingKey, verifyCommit } from '../src/plugins/source'
import { git } from '../src/workspace/git'

const folders: string[] = []
const temp = (prefix = 'ramu-publish-test-') => {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  folders.push(dir)
  return dir
}
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

// The person's own Git configuration (and any signing key in it) must not reach these repositories.
const saved = { global: process.env.GIT_CONFIG_GLOBAL, system: process.env.GIT_CONFIG_NOSYSTEM }
beforeAll(() => {
  const config = join(mkdtempSync(join(tmpdir(), 'ramu-publish-config-')), 'gitconfig')
  writeFileSync(config, '[init]\n\tdefaultBranch = main\n')
  process.env.GIT_CONFIG_GLOBAL = config
  process.env.GIT_CONFIG_NOSYSTEM = '1'
})
afterAll(() => {
  if (saved.global === undefined) delete process.env.GIT_CONFIG_GLOBAL
  else process.env.GIT_CONFIG_GLOBAL = saved.global
  if (saved.system === undefined) delete process.env.GIT_CONFIG_NOSYSTEM
  else process.env.GIT_CONFIG_NOSYSTEM = saved.system
})

function write(root: string, files: Record<string, string | Buffer>) {
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true })
    writeFileSync(join(root, path), data)
  }
  return root
}

function pluginFolder(name = 'render-notes') {
  return write(join(temp(), name), {
    '.claude-plugin/plugin.json': JSON.stringify({
      name,
      version: '1.0.0',
      description: 'Notes about Render.',
      license: 'MIT',
    }),
    'skills/render-notes/SKILL.md': '---\nname: render-notes\ndescription: Render notes.\n---\nRead the notes.\n',
    'AGENTS.md': 'Prefer render.yaml.\n',
  })
}

const INDEX_ENTRY = {
  name: 'fly-cli',
  source: { source: 'github', repo: 'akalstack/fly-cli', sha: 'a'.repeat(40) },
  extensions: { 'dev.getramu': { byRamu: true } },
}

/** A GitHub that answers `gh` as it would, kept in memory: repositories, the index, its fork and pull requests. */
function fakeGitHub(options: { account?: string | null } = {}) {
  const github = {
    account: options.account === undefined ? 'octo' : options.account,
    repos: new Map<string, 'PUBLIC' | 'PRIVATE'>(),
    created: [] as string[][],
    marketplace: { name: 'ramu-plugins', plugins: [INDEX_ENTRY] as Record<string, unknown>[] },
    refs: new Set<string>(),
    proposed: null as { name: string; plugins: IndexEntry[] } | null,
    pulls: [] as { number: number; url: string; title: string; body: string }[],
    edits: [] as string[][],
    failPullRequest: 0,
    pushes: [] as { cwd: string; args: string[] }[],
    calls: [] as string[][],
  }
  const after = (args: string[], flag: string) => args[args.indexOf(flag) + 1]!
  const gh: PublishTools['gh'] = async (_cwd, args) => {
    github.calls.push(args)
    const [command, sub] = args
    if (command === 'api' && sub === 'user') {
      if (!github.account) throw new Error('gh api failed: To get started with GitHub CLI, please run: gh auth login')
      return `${github.account}\n`
    }
    if (command === 'config') return 'https\n'
    if (command === 'repo' && sub === 'create') {
      const repo = args[2]!
      if (github.repos.has(repo)) throw new Error('gh repo create failed: GraphQL: Name already exists on this account')
      github.created.push(args)
      github.repos.set(repo, args.includes('--public') ? 'PUBLIC' : 'PRIVATE')
      return `https://github.com/${repo}\n`
    }
    if (command === 'repo' && sub === 'view') return `${github.repos.get(args[2]!) ?? 'PRIVATE'}\n`
    if (command === 'repo' && sub === 'edit') {
      github.repos.set(args[2]!, after(args, '--visibility') === 'public' ? 'PUBLIC' : 'PRIVATE')
      return ''
    }
    if (command === 'repo' && sub === 'fork') return ''
    if (command === 'api' && sub === 'repos/akalstack/ramu-plugins') return 'main\n'
    if (command === 'api' && sub === 'repos/akalstack/ramu-plugins/git/ref/heads/main') return `${'b'.repeat(40)}\n`
    if (command === 'api' && sub?.startsWith('repos/akalstack/ramu-plugins/contents/.claude-plugin/marketplace.json'))
      return JSON.stringify({
        content: Buffer.from(JSON.stringify(github.marketplace)).toString('base64'),
        sha: 'blob-1',
      })
    if (command === 'api' && sub === '-X') {
      const [method, path] = [args[2], args[3]!]
      if (method === 'POST') {
        const ref = after(args, '-f')
        if (github.refs.has(ref)) throw new Error('gh api failed: Reference already exists (HTTP 422)')
        github.refs.add(ref)
        return '{}'
      }
      if (method === 'PATCH') return '{}'
      if (method === 'PUT' && path.endsWith('marketplace.json')) {
        const body = JSON.parse(readFileSync(after(args, '--input'), 'utf8')) as { content: string; sha: string }
        expect(body.sha).toBe('blob-1')
        github.proposed = JSON.parse(Buffer.from(body.content, 'base64').toString('utf8')) as typeof github.proposed
        return '{}'
      }
    }
    if (command === 'pr' && sub === 'list')
      return JSON.stringify(
        github.pulls.map((pr) => ({ number: pr.number, url: pr.url, headRepositoryOwner: { login: github.account } })),
      )
    if (command === 'pr' && sub === 'create') {
      if (github.failPullRequest-- > 0) throw new Error('gh pr create failed: HTTP 502')
      const number = github.pulls.length + 7
      const url = `https://github.com/akalstack/ramu-plugins/pull/${number}`
      github.pulls.push({
        number,
        url,
        title: after(args, '--title'),
        body: readFileSync(after(args, '--body-file'), 'utf8'),
      })
      return `${url}\n`
    }
    if (command === 'pr' && sub === 'edit') {
      github.edits.push(args)
      const pr = github.pulls.find((entry) => String(entry.number) === args[2])!
      pr.title = after(args, '--title')
      pr.body = readFileSync(after(args, '--body-file'), 'utf8')
      return ''
    }
    throw new Error(`Unexpected gh ${args.join(' ')}`)
  }
  const tools: PublishTools = {
    gh,
    // Pushing is the one Git command that would reach the network.
    git: async (cwd, args, opts) => {
      if (args[0] === 'push') {
        github.pushes.push({ cwd, args })
        return ''
      }
      return git(cwd, args, opts)
    },
    exec: execTool,
  }
  return { github, tools }
}

function setup(options: { account?: string | null } = {}) {
  const { github, tools } = fakeGitHub(options)
  const state = new Map<string, unknown>()
  const dir = temp()
  const drafts = temp('ramu-drafts-')
  const service = new PluginService({
    getState: (key, fallback) => (state.has(key) ? (structuredClone(state.get(key)) as never) : fallback),
    setState: (key, value) => void state.set(key, structuredClone(value)),
    dir,
    keysDir: join(dir, 'credentials'),
    drafts,
    ramuVersion: '2.0.0',
    skills: { list: () => [], write() {}, remove() {} },
    mcp: {
      connections: () => [],
      save: () => {
        throw new Error('No servers here.')
      },
      remove() {},
      setSecret: async () => {},
    },
    rules: {
      save: (input) => ({ ...input, id: 'r1', revision: 1, createdAt: 1, updatedAt: 1 }) as never,
      remove() {},
    },
    projects: () => [],
    changed() {},
    publishing: tools,
  })
  return { service, github, dir, drafts }
}

const head = async (root: string) => (await git(root, ['rev-parse', 'HEAD'])).trim()
const entryOf = (github: ReturnType<typeof fakeGitHub>['github'], name: string) =>
  readMarketplace(github.proposed).plugins.find((entry) => entry.name === name)

describe('publishing a Development plugin', () => {
  it('makes a public repository, pushes a commit signed with Ramu’s key and opens the index’s pull request', async () => {
    const { service, github, dir } = setup()
    const root = pluginFolder()
    const plugin = await service.dev(root)
    try {
      expect(await service.publishCheck(plugin.id)).toEqual({
        problems: [],
        account: 'octo',
        failure: null,
        update: false,
      })
      const published = await service.publish(plugin.id)
      expect(published.publishFailure).toBeNull()
      expect(github.repos.get('octo/render-notes')).toBe('PUBLIC')
      expect(github.created[0]).toContain('--public')
      expect((await git(root, ['remote', 'get-url', 'origin'])).trim()).toBe('https://github.com/octo/render-notes.git')
      expect(github.pushes).toEqual([{ cwd: root, args: ['push', '--set-upstream', 'origin', 'HEAD'] }])

      // The key Ramu made lives in its credentials folder, never in the plugin, and signed the commit.
      const key = join(dir, 'credentials', 'plugin-publishing', 'id_ed25519')
      expect(statSync(key).mode & 0o777).toBe(0o600)
      expect(await git(root, ['ls-files'])).not.toContain('id_ed25519')
      const commit = await head(root)
      const entry = entryOf(github, 'render-notes')!
      const publicKey = readFileSync(`${key}.pub`, 'utf8').trim()
      expect(entry.extensions?.['dev.getramu']?.signingKey).toBe(publicKey)
      expect(await verifyCommit(root, commit, signingKey(publicKey))).toBe(true)

      // The entry is in the index's format, pinned to the signed commit, and says what the folder adds.
      expect(entry).toMatchObject({
        source: { source: 'github', repo: 'octo/render-notes', sha: commit },
        description: 'Notes about Render.',
        version: '1.0.0',
        author: { name: 'octo' },
      })
      expect(entry.extensions?.['dev.getramu']?.adds).toEqual({ skills: 1, rule: true })
      expect(listedKinds(entry.extensions?.['dev.getramu']?.adds)).toEqual(pluginKinds(published.contents))
      expect(readMarketplace(github.proposed).plugins.map((listed) => listed.name)).toEqual(['fly-cli', 'render-notes'])

      expect(github.pulls).toHaveLength(1)
      expect(github.pulls[0]!.title).toBe('Add render-notes')
      expect(github.pulls[0]!.body).toContain(`https://github.com/octo/render-notes at \`${commit}\``)
      expect(published.publication).toMatchObject({
        account: 'octo',
        repo: 'octo/render-notes',
        commit,
        signedWith: 'ramu',
        pullRequest: { url: 'https://github.com/akalstack/ramu-plugins/pull/7', number: 7 },
        listed: false,
        changed: false,
      })
      // Until the index lists it, the install link points at the repository itself.
      expect(parseInstallLink(published.publication!.installLink)).toEqual({
        source: 'https://github.com/octo/render-notes',
        index: null,
      })
    } finally {
      service.close()
    }
  })

  it('offers Publish update when the folder changes, then pushes a new signed commit and updates the same pull request', async () => {
    const { service, github, dir } = setup()
    const root = pluginFolder()
    const plugin = await service.dev(root)
    try {
      const first = await service.publish(plugin.id)
      const before = first.publication!.commit
      write(root, {
        'skills/render-notes/SKILL.md': '---\nname: render-notes\ndescription: Render notes.\n---\nMore.\n',
      })
      // The folder watcher reloads a Development plugin on every change.
      const reloaded = await service.dev(root)
      expect(reloaded.publication).toMatchObject({ changed: true, commit: before })
      expect((await service.publishCheck(plugin.id)).update).toBe(true)

      const updated = await service.publish(plugin.id)
      const commit = await head(root)
      expect(commit).not.toBe(before)
      expect(updated.publication).toMatchObject({ commit, changed: false, pullRequest: { number: 7 } })
      const key = readFileSync(join(dir, 'credentials', 'plugin-publishing', 'id_ed25519.pub'), 'utf8')
      expect(await verifyCommit(root, commit, signingKey(key))).toBe(true)
      expect(github.pulls).toHaveLength(1)
      expect(github.edits).toHaveLength(1)
      expect(github.pulls[0]!.title).toBe(`Add render-notes`)
      expect(github.refs.size).toBe(1)
      expect(entryOf(github, 'render-notes')?.source).toEqual({
        source: 'github',
        repo: 'octo/render-notes',
        sha: commit,
      })
    } finally {
      service.close()
    }
  })

  it('makes a repository shared privately earlier public instead of creating another', async () => {
    const { service, github } = setup()
    const root = pluginFolder()
    await git(root, ['init', '-b', 'main'])
    await git(root, ['remote', 'add', 'origin', 'git@github.com:octo/render-notes-shared.git'])
    github.repos.set('octo/render-notes-shared', 'PRIVATE')
    const plugin = await service.dev(root)
    try {
      const published = await service.publish(plugin.id)
      expect(published.publication?.repo).toBe('octo/render-notes-shared')
      expect(github.repos.get('octo/render-notes-shared')).toBe('PUBLIC')
      expect(github.created).toEqual([])
    } finally {
      service.close()
    }
  })

  it('signs with the person’s own SSH signing key when Git is set up to sign', async () => {
    const { service, github, dir } = setup()
    const root = pluginFolder()
    const keys = temp()
    await execTool('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'octo@example.com', '-f', join(keys, 'mine')])
    await git(root, ['init', '-b', 'main'])
    await git(root, ['config', 'gpg.format', 'ssh'])
    await git(root, ['config', 'user.signingkey', join(keys, 'mine.pub')])
    const plugin = await service.dev(root)
    try {
      const published = await service.publish(plugin.id)
      const own = readFileSync(join(keys, 'mine.pub'), 'utf8').trim()
      expect(published.publication?.signedWith).toBe('yours')
      expect(entryOf(github, 'render-notes')?.extensions?.['dev.getramu']?.signingKey).toBe(own)
      expect(await verifyCommit(root, await head(root), signingKey(own))).toBe(true)
      expect(existsSync(join(dir, 'credentials', 'plugin-publishing'))).toBe(false)
    } finally {
      service.close()
    }
  })
})

describe('when publishing stops', () => {
  it('says to sign in to GitHub and publishes nothing without a gh sign-in', async () => {
    const { service, github } = setup({ account: null })
    const plugin = await service.dev(pluginFolder())
    try {
      const check = await service.publishCheck(plugin.id)
      expect(check.account).toBeNull()
      expect(check.failure).toMatchObject({ kind: 'sign-in', message: expect.stringContaining('gh auth login') })
      const result = await service.publish(plugin.id)
      expect(result.publishFailure?.kind).toBe('sign-in')
      expect(result.publication).toBeNull()
      expect(github.created).toEqual([])
      expect(github.pushes).toEqual([])
    } finally {
      service.close()
    }
  })

  it('asks for another repository name when the plugin’s is taken, and publishes under the new one', async () => {
    const { service, github } = setup()
    github.repos.set('octo/render-notes', 'PUBLIC')
    const plugin = await service.dev(pluginFolder())
    try {
      const taken = await service.publish(plugin.id)
      expect(taken.publishFailure).toMatchObject({ kind: 'name-taken' })
      expect(taken.publishFailure?.message).toContain('octo already has a repository named render-notes')
      expect(github.pushes).toEqual([])
      const published = await service.publish(plugin.id, { repoName: 'render-notes-plugin' })
      expect(published.publishFailure).toBeNull()
      expect(published.publication?.repo).toBe('octo/render-notes-plugin')
    } finally {
      service.close()
    }
  })

  it('keeps the pushed commit when the pull request fails, and opens it from the same commit on the next try', async () => {
    const { service, github } = setup()
    github.failPullRequest = 1
    const root = pluginFolder()
    const plugin = await service.dev(root)
    try {
      const failed = await service.publish(plugin.id)
      expect(failed.publishFailure).toMatchObject({ kind: 'pull-request' })
      expect(failed.publishFailure?.message).toContain('Publish again to retry')
      expect(failed.publication).toMatchObject({ repo: 'octo/render-notes', pullRequest: null })
      const commit = await head(root)
      const retried = await service.publish(plugin.id)
      expect(retried.publishFailure).toBeNull()
      expect(await head(root)).toBe(commit)
      expect(retried.publication?.pullRequest?.number).toBe(7)
    } finally {
      service.close()
    }
  })

  it('refuses a plugin whose name Ramu’s index already lists from someone else', async () => {
    const { service, github } = setup()
    github.marketplace.plugins.push({ ...INDEX_ENTRY, name: 'render-notes' })
    const plugin = await service.dev(pluginFolder())
    try {
      const result = await service.publish(plugin.id)
      expect(result.publishFailure?.message).toContain('already lists another plugin named render-notes')
      expect(github.pulls).toEqual([])
    } finally {
      service.close()
    }
  })
})

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/></svg>'
const SVG_ID = createHash('sha256').update(SVG).digest('hex')
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)
const PNG_ID = createHash('sha256').update(PNG).digest('hex')

function duskTheme(): RamuTheme {
  return {
    ...structuredClone(DEFAULT_THEME),
    id: 'dusk-garden',
    name: 'Dusk Garden',
    icons: { Bell: { image: SVG_ID, mode: 'shape' } },
    backgrounds: {
      desktop: {
        source: 'image',
        image: PNG_ID,
        fit: 'cover',
        focus: [0.5, 0.5],
        blur: 12,
        dim: 0.2,
        panels: { sidebar: 1, canvas: 1, code: 1 },
      },
    },
  }
}

async function themePackage(theme: RamuTheme) {
  return exportThemePackage(theme, {
    [SVG_ID]: `data:image/svg+xml;base64,${Buffer.from(SVG).toString('base64')}`,
    [PNG_ID]: `data:image/png;base64,${PNG.toString('base64')}`,
  })
}

describe('publishing a theme', () => {
  it('lays the theme out as a theme-only plugin with its pictures named by their hashes, installed for development', async () => {
    const { service, drafts } = setup()
    const plugin = await service.fromTheme(await themePackage(duskTheme()))
    try {
      const folder = join(drafts, 'dusk-garden-theme')
      expect(plugin).toMatchObject({ name: 'dusk-garden-theme', source: { kind: 'development', location: folder } })
      expect(plugin.publication).toBeNull()
      const icon = readFileSync(join(folder, 'themes', 'icons', `${SVG_ID}.svg`))
      const picture = readFileSync(join(folder, 'themes', 'pictures', `${PNG_ID}.png`))
      expect(createHash('sha256').update(icon).digest('hex')).toBe(SVG_ID)
      expect(createHash('sha256').update(picture).digest('hex')).toBe(PNG_ID)
      const read = readPluginFolder(folder)
      expect(read.contents.problems).toEqual([])
      expect(read.contents.themes).toEqual([
        { id: 'dusk-garden', name: 'Dusk Garden', file: 'themes/dusk-garden.ramu-theme.json' },
      ])
      expect(onlyLooks(read.contents)).toBe(true)
      expect(JSON.parse(readFileSync(join(folder, '.claude-plugin', 'plugin.json'), 'utf8'))).toMatchObject({
        name: 'dusk-garden-theme',
        description: 'The Dusk Garden theme for Ramu.',
      })

      // Publishing the same theme again rewrites its folder rather than making another plugin.
      const again = await service.fromTheme(await themePackage({ ...duskTheme(), name: 'Dusk Garden' }))
      expect(again.id).toBe(plugin.id)
      expect(service.list()).toHaveLength(1)
      // Its folder outlives removing the plugin, and is used again rather than a second one.
      await service.remove(plugin.id)
      const back = await service.fromTheme(await themePackage(duskTheme()))
      expect(back.source.location).toBe(folder)
    } finally {
      service.close()
    }
  })

  it('tells the index’s reviewers that a theme-only plugin runs no code', async () => {
    const { service, github } = setup()
    const plugin = await service.fromTheme(await themePackage(duskTheme()))
    try {
      const published = await service.publish(plugin.id)
      expect(published.publishFailure).toBeNull()
      expect(github.pulls[0]!.body).toContain('It runs no code and gives agents nothing')
      expect(entryOf(github, 'dusk-garden-theme')?.extensions?.['dev.getramu']?.adds).toEqual({ themes: 1 })
    } finally {
      service.close()
    }
  })
})
