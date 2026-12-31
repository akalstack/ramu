import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { groupReaderKey } from '@ramu/shared/chatRepositories'
import type { ChannelHost } from '../src/connectors/channels/chatBridge'
import { repositoryServer, type ReadableRepository } from '../src/connectors/channels/repositoryTools'
import { ChannelService } from '../src/connectors/channels/service'
import type { ChannelTransport } from '../src/connectors/channels/transport'
import { HostCredentialStore } from '../src/credentials/store'

let tmp: string
let shop: string
let site: string

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    encoding: 'utf8',
  })
function repository(name: string, files: Record<string, string | Buffer>) {
  const root = join(tmp, name)
  mkdirSync(root)
  git(root, 'init', '-q')
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}
const KEY = `-----BEGIN ${'OPENSSH'} PRIVATE KEY-----\nbm90IGEga2V5IGF0IGFsbA==\n-----END ${'OPENSSH'} PRIVATE KEY-----\n`

beforeAll(() => {
  tmp = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-readable-')))
  writeFileSync(join(tmp, 'outside.txt'), 'needle outside')
  shop = repository('shop', {
    'README.md': 'The shop.\nA Needle in line two.\nThe end.',
    'src/price.ts': 'export const price = 5 // needle\n',
    'src/deep/more.ts': 'nothing\n',
    'src [a]/odd name.ts': 'needle: with, colons\n',
    'logo.png': Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]),
    '.gitignore': 'build/\nnotes.txt\n',
    '.env': 'NEEDLE=needle',
    'config/.env.production': 'needle',
    'deploy/id_ed25519': 'needle',
    '.aws/config': 'needle',
    'certs/server.pem': 'needle',
    'docs/setup.md': `needle\n${KEY}`,
  })
  symlinkSync(join(tmp, 'outside.txt'), join(shop, 'link.txt'))
  git(shop, 'add', '-A', '-f')
  git(shop, 'commit', '-qm', 'first')
  mkdirSync(join(shop, 'build'))
  writeFileSync(join(shop, 'build', 'out.js'), 'needle built')
  writeFileSync(join(shop, 'notes.txt'), 'needle ignored')
  writeFileSync(join(shop, 'draft.ts'), 'needle not committed')
  writeFileSync(join(shop, 'src', 'price.ts'), 'needle changed since')
  site = repository('site', { 'index.html': 'needle on the site' })
  git(site, 'add', '-A')
  git(site, 'commit', '-qm', 'first')
  repository('empty', {})
})
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

const entry = (id: string, name = id): ReadableRepository => ({ id, name, root: join(tmp, id) })

async function reader(open: () => ReadableRepository[]) {
  const [ours, theirs] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '1' })
  await Promise.all([repositoryServer(open).connect(theirs), client.connect(ours)])
  return async (tool: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name: `repository_${tool}`, arguments: args })
    return (result.content as { text: string }[])[0]!.text
  }
}

describe('reading a repository opened to someone who can ask', () => {
  it('lists, finds and reads what is committed', async () => {
    const call = await reader(() => [entry('shop', 'Shop')])
    expect(await call('list')).toBe('Shop')
    expect((await call('files', { repository: 'Shop' })).split('\n').sort()).toEqual([
      '.gitignore',
      'README.md',
      'docs/setup.md',
      'logo.png',
      'src [a]/odd name.ts',
      'src/deep/more.ts',
      'src/price.ts',
    ])
    expect((await call('files', { repository: 'Shop', folder: 'src/', contains: 'PRICE' })).split('\n')).toEqual([
      'src/price.ts',
    ])
    expect(await call('read', { repository: 'Shop', path: 'src/price.ts' })).toContain('price = 5')
    expect(await call('read', { repository: 'Shop', path: 'README.md', from: 2, lines: 1 })).toBe(
      'A Needle in line two.\n\n… The file has 3 lines. Read on from line 3.',
    )
    expect(await call('search', { repository: 'Shop', text: 'needle', folder: 'src [a]' })).toBe(
      'src [a]/odd name.ts:1: needle: with, colons',
    )
  })

  it('never finds or opens ignored, uncommitted, linked or secret files', async () => {
    const call = await reader(() => [entry('shop')])
    expect((await call('search', { repository: 'shop', text: 'NEEDLE' })).split('\n').sort()).toEqual([
      'README.md:2: A Needle in line two.',
      'src [a]/odd name.ts:1: needle: with, colons',
      'src/price.ts:1: export const price = 5 // needle',
    ])
    for (const path of [
      '.env',
      'config/.env.production',
      'deploy/id_ed25519',
      '.aws/config',
      'certs/server.pem',
      'docs/setup.md',
      'link.txt',
      'build/out.js',
      'notes.txt',
      'draft.ts',
      '.git/config',
      '../outside.txt',
      'src/../../outside.txt',
      join(tmp, 'outside.txt'),
      join(shop, 'README.md'),
      'src',
      ':(top)README.md',
      '*',
      '--help',
      'logo.png',
    ])
      expect(await call('read', { repository: 'shop', path }), path).toMatch(
        /^(There is no such file|This file (looks|is not text))/,
      )
    for (const text of ['-Oopen', '--open-files-in-pager=touch', 'PRIVATE KEY'])
      expect(await call('search', { repository: 'shop', text }), text).toBe('Nothing found.')
  })

  it('knows only the repositories open right now', async () => {
    let open = [entry('shop')]
    const call = await reader(() => open)
    for (const repository of ['site', join(tmp, 'site'), '../site'])
      expect(await call('files', { repository })).toMatch(/^There is no such repository/)
    open = [entry('site')]
    expect(await call('read', { repository: 'shop', path: 'README.md' })).toMatch(/^There is no such repository/)
    expect(await call('search', { repository: 'site', text: 'needle' })).toBe('index.html:1: needle on the site')
    open = []
    expect(await call('list')).toBe('None.')
  })

  it('says so when nothing is committed, without naming the folder', async () => {
    const call = await reader(() => [entry('empty'), entry('gone')])
    for (const repository of ['empty', 'gone']) {
      const answer = await call('files', { repository })
      expect(answer).toMatch(/^Nothing is committed/)
      expect(answer).not.toContain(tmp)
    }
  })
})

describe('who may read which repository', () => {
  const DINA = { id: '600', name: 'Dina' }
  const BUDI = { id: '700', name: 'Budi' }
  const FAMILY = { id: '-1', name: 'Family' }
  const service = async () => {
    const saved = new Map<string, unknown>()
    const secrets = new Map<string, string>()
    const all = [entry('shop', 'Shop'), entry('site', 'Site')]
    const channels = new ChannelService(
      {
        repositories: () => all,
        spentUsd: () => 0,
        conversationThreads: () => [],
        needsOwner: () => {},
        resolved: () => {},
        releaseConversations: () => {},
      } as Partial<ChannelHost> as ChannelHost,
      (key, fallback) => (saved.has(key) ? structuredClone(saved.get(key)) : fallback) as typeof fallback,
      (key, value) => void saved.set(key, value),
      () =>
        ({
          connect: async () => ({ id: '99', name: '@bot' }),
          listen: (_on: unknown, signal: AbortSignal) =>
            new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve())),
        }) as unknown as ChannelTransport,
      () => {},
      () => 'en',
      new HostCredentialStore(async (_service, key) => ({
        setPassword: async (value: string) => void secrets.set(key, value),
        getPassword: async () => secrets.get(key) ?? null,
        deletePassword: async () => secrets.delete(key),
      })),
    )
    const channel = (await channels.add('telegram', 'a-made-up-token')).id
    channels.update(channel, { canAsk: [DINA, BUDI], groups: [FAMILY] })
    const personId = (name: string) => channels.peopleList().people.find((person) => person.called === name)!.id
    const reads = (senderId: string, conversationId = senderId) =>
      channels.repositoriesFor({ channelId: channel, conversationId, thread: '', senderId }).map(({ id }) => id)
    return { channels, channel, personId, reads, all }
  }

  it('gives nobody anything at first, also people allowed before', async () => {
    const { channels, reads } = await service()
    expect(reads(DINA.id)).toEqual([])
    expect(reads(DINA.id, FAMILY.id)).toEqual([])
    expect(channels.answersOthers()).toBe(true)
    expect(channels.peopleList().repositories).toEqual({
      choices: [
        { id: 'shop', name: 'Shop' },
        { id: 'site', name: 'Site' },
      ],
      groups: {},
    })
    channels.stop()
  })

  it('opens one to a person everywhere, and to a group’s people only there', async () => {
    const { channels, channel, personId, reads } = await service()
    channels.changeRepository({ person: personId('Dina') }, 'shop', true)
    const list = channels.changeRepository({ channel, group: FAMILY.id }, 'site', true)
    expect(list.people.find(({ called }) => called === 'Dina')!.repositories).toEqual(['shop'])
    expect(list.repositories!.groups).toEqual({ [groupReaderKey(channel, FAMILY.id)]: ['site'] })
    expect(reads(DINA.id)).toEqual(['shop'])
    expect(reads(DINA.id, FAMILY.id)).toEqual(['shop', 'site'])
    expect(reads(BUDI.id)).toEqual([])
    expect(reads(BUDI.id, FAMILY.id)).toEqual(['site'])
    // Someone nobody allowed gets nothing, also in that group.
    expect(reads('800', FAMILY.id)).toEqual([])
    channels.stop()
  })

  it('closes at once when taken back, and stays closed for someone allowed again', async () => {
    const { channels, channel, personId, reads, all } = await service()
    const dina = personId('Dina')
    channels.changeRepository({ person: dina }, 'shop', true)
    channels.changeRepository({ person: dina }, 'shop', false)
    expect(reads(DINA.id)).toEqual([])
    channels.changeRepository({ person: dina }, 'shop', true)
    channels.changeRepository({ channel, group: FAMILY.id }, 'site', true)
    channels.updatePerson(dina, { access: 'none' })
    expect(reads(DINA.id, FAMILY.id)).toEqual([])
    channels.updatePerson(dina, { access: 'can-ask' })
    expect(reads(DINA.id)).toEqual([])
    channels.update(channel, { groups: [] })
    channels.update(channel, { groups: [FAMILY] })
    expect(reads(BUDI.id, FAMILY.id)).toEqual([])
    // One removed from the host is gone, and cannot be opened.
    channels.changeRepository({ person: dina }, 'site', true)
    all.splice(1)
    expect(reads(DINA.id)).toEqual([])
    expect(() => channels.changeRepository({ person: dina }, 'site', true)).toThrow('not on this host')
    expect(() => channels.changeRepository({ channel, group: '-2' }, 'shop', true)).toThrow('Allow this group first')
    channels.stop()
  })
})
