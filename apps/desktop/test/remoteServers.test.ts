import { afterEach, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RemoteServers, type Sealer } from '../src/main/remoteServers'

const dirs: string[] = []
afterEach(() => {
  dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true }))
  dirs.length = 0
})
const reversible: Sealer = {
  available: async () => true,
  seal: async (text) => Buffer.from(text).reverse().toString('base64'),
  open: async (text) => Buffer.from(text, 'base64').reverse().toString(),
}
const none: Sealer = {
  available: async () => false,
  seal: async () => {
    throw new Error('no keychain')
  },
  open: async () => {
    throw new Error('no keychain')
  },
}
const store = (sealer = reversible) => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu servers '))
  dirs.push(dir)
  const path = join(dir, 'remote-servers.json')
  return { path, servers: new RemoteServers(path, sealer) }
}

it('saves a host and hands its token only to the main process', async () => {
  const { servers } = store()
  const saved = await servers.add('100.64.0.7:7788', ' Studio ', 'secret-token')
  expect(saved).toMatchObject({ name: 'Studio', url: 'http://100.64.0.7:7788' })
  expect(JSON.stringify(servers.list())).not.toContain('secret-token')
  expect(servers.endpoint(saved.id)).toEqual({ kind: 'http', url: 'http://100.64.0.7:7788', token: 'secret-token' })
  expect(servers.endpoint('missing')).toBeNull()
})

it('encrypts the token on disk and keeps the file private', async () => {
  const { path, servers } = store()
  await servers.add('https://studio.example.net', undefined, 'secret-token')
  expect(readFileSync(path, 'utf8')).not.toContain('secret-token')
  expect(statSync(path).mode & 0o777).toBe(0o600)
  expect(servers.list()[0]!.name).toBe('studio.example.net')
})

it('still works when the system has no keychain, using the private file', async () => {
  const { servers } = store(none)
  const { id } = await servers.add('192.168.1.5:7788', 'Home', 'plain-token')
  expect(servers.endpoint(id)?.token).toBe('plain-token')
})

it('replaces a host paired again at the same address, and keeps several others', async () => {
  const { servers } = store()
  await servers.add('192.168.1.5:7788', 'Old', 'one')
  await servers.add('10.0.0.2:7788', 'Other', 'three')
  await servers.add('http://192.168.1.5:7788/', 'New', 'two')
  expect(
    servers
      .list()
      .map((s) => s.name)
      .sort(),
  ).toEqual(['New', 'Other'])
})

it('forgets one host without touching the rest', async () => {
  const { servers } = store()
  const a = await servers.add('10.0.0.2:7788', 'A', 'a'),
    b = await servers.add('10.0.0.3:7788', 'B', 'b')
  servers.forget(a.id)
  expect(servers.list().map((s) => s.id)).toEqual([b.id])
})

it('persists names and connection policy without changing identity or credentials', async () => {
  const { path, servers } = store()
  const saved = await servers.add('10.0.0.2:7788', 'Studio', 'private-token')
  const before = servers.endpoint(saved.id)
  const updated = servers.update(saved.id, { name: ' Workstation ', enabled: false, retryMode: 'periodic' })
  expect(updated).toMatchObject({ id: saved.id, name: 'Workstation', enabled: false, retryMode: 'periodic' })
  expect(servers.endpoint(saved.id)).toEqual(before)
  const reopened = new RemoteServers(path, reversible)
  expect(reopened.list()).toEqual([updated])
  expect(readFileSync(path, 'utf8')).not.toContain('private-token')
  expect(() => servers.update(saved.id, { name: ' ' })).toThrow('name')
})

it('opens a saved token once at unlock and keeps it across metadata changes, with no wait in endpoint', async () => {
  let decrypts = 0
  const counting: Sealer = {
    ...reversible,
    open: async (value) => {
      decrypts++
      return reversible.open(value)
    },
  }
  const { path, servers } = store(counting)
  const saved = await servers.add('10.0.0.2:7788', 'Studio', 'secret')
  expect(servers.endpoint(saved.id)?.token).toBe('secret')
  expect(decrypts).toBe(0)
  const reopened = new RemoteServers(path, counting)
  await reopened.unlock()
  for (let i = 0; i < 100; i++) expect(reopened.endpoint(saved.id)?.token).toBe('secret')
  expect(decrypts).toBe(1)
  reopened.update(saved.id, { name: 'Workstation' })
  expect(reopened.endpoint(saved.id)?.token).toBe('secret')
  expect(decrypts).toBe(1)
})

it('opens a token the keychain refused at startup once it can, without losing the saved host', async () => {
  let locked = true
  const { path, servers } = store()
  const saved = await servers.add('10.0.0.2:7788', 'Studio', 'secret')
  const reopened = new RemoteServers(path, {
    ...reversible,
    open: async (value) => {
      if (locked) throw new Error('keychain locked')
      return reversible.open(value)
    },
  })
  await reopened.unlock()
  expect(reopened.endpoint(saved.id)).toBeNull()
  locked = false
  await reopened.unlock()
  expect(reopened.endpoint(saved.id)?.token).toBe('secret')
  expect(reopened.list()).toHaveLength(1)
})

it('ignores the old single-active format, rejects bad addresses and survives a corrupt file', async () => {
  const { path, servers } = store()
  await expect(servers.add('ftp://host', 'x', 't')).rejects.toThrow()
  const { id } = await servers.add('10.0.0.2:7788', 'A', 'a')
  const saved = JSON.parse(readFileSync(path, 'utf8'))
  writeFileSync(path, JSON.stringify({ ...saved, active: id }))
  expect(servers.list()).toHaveLength(1)
  writeFileSync(path, '{nope')
  expect(servers.list()).toEqual([])
})

it('keeps the saved entry when a known host is paired again at a new address, so its drafts and unread state stay attached', async () => {
  const { servers } = store()
  const first = await servers.add('10.0.0.2:7788', 'Studio', 'one', 1, undefined, { deviceId: 'd1', hostId: 'host-a' })
  servers.update(first.id, { enabled: false, retryMode: 'periodic' })
  await servers.add('10.0.0.9:7788', 'Other', 'x', 2, undefined, { hostId: 'host-b' })
  const again = await servers.add('192.168.1.5:7788', 'Studio', 'two', 3, undefined, {
    deviceId: 'd2',
    hostId: 'host-a',
  })
  expect(again.id).toBe(first.id)
  expect(servers.list().filter((s) => s.hostId === 'host-a')).toHaveLength(1)
  expect(servers.list()).toHaveLength(2)
  expect(servers.endpoint(first.id)).toMatchObject({ url: 'http://192.168.1.5:7788', token: 'two' })
  expect(again).toMatchObject({ enabled: false, retryMode: 'periodic' })
})

it('does not merge hosts with different ids, and a tunnel is never merged with a direct entry', async () => {
  const { servers } = store()
  const a = await servers.add('10.0.0.2:7788', 'A', 'a', 1, undefined, { hostId: 'host-a' })
  const b = await servers.add('10.0.0.3:7788', 'B', 'b', 2, undefined, { hostId: 'host-b' })
  expect(a.id).not.toBe(b.id)
  const tunnel = await servers.add('127.0.0.1:9001', 'T', 't', 3, { target: 'me@box', port: 9001 } as never, {
    hostId: 'host-a',
  })
  expect(tunnel.id).not.toBe(a.id)
  expect(servers.list()).toHaveLength(3)
})

it('follows the host’s own name until the person renames it on this device', async () => {
  const { servers } = store()
  const { id } = await servers.add('10.0.0.2:7788', 'ip-172-31-5-9', 'a')
  expect(servers.followName(id, { own: 'Build box' })).toBe(true)
  expect(servers.get(id)!.name).toBe('Build box')
  // The account's listing names it first.
  servers.followName(id, { own: 'Build box', listed: 'Builder' })
  expect(servers.get(id)!.name).toBe('Builder')
  // Saving settings with the name untouched is no rename.
  servers.update(id, { name: 'Builder', enabled: true })
  expect(servers.followName(id, { own: 'Renamed' })).toBe(true)
  servers.update(id, { name: 'Mine' })
  expect(servers.followName(id, { own: 'Again', listed: 'Again' })).toBe(false)
  expect(servers.get(id)!.name).toBe('Mine')
  servers.update(id, { name: null })
  servers.followName(id, { own: 'Again' })
  expect(servers.get(id)!.name).toBe('Again')
})

it('keeps a name chosen at pairing, and decides an unknown one when the host answers', async () => {
  const { servers } = store()
  const chosen = await servers.add('10.0.0.2:7788', 'Desk', 'a', 1, undefined, {}, true)
  servers.followName(chosen.id, { own: 'studio' })
  expect(servers.get(chosen.id)!.name).toBe('Desk')
  const unknown = await servers.add('10.0.0.3:7788', 'studio', 'b', 1, undefined, {}, undefined)
  servers.followName(unknown.id, { own: 'studio' })
  servers.followName(unknown.id, { own: 'Studio Max' })
  expect(servers.get(unknown.id)!.name).toBe('Studio Max')
})

it('reads hosts saved before names were followed: copied names follow, renamed ones stay', async () => {
  const { path, servers } = store(none)
  const saved = (id: string, name: string, url: string) => ({ id, name, url, pairedAt: 1, token: 't', sealed: false })
  writeFileSync(
    path,
    JSON.stringify({
      servers: [
        saved('copied', 'studio', 'http://10.0.0.2:7788'),
        saved('address', '10.0.0.3', 'http://10.0.0.3:7788'),
        saved('generated', 'ip-172-31-5-9', 'http://10.0.0.4:7788'),
        saved('renamed', 'My server', 'http://10.0.0.5:7788'),
      ],
    }),
  )
  // What pairing copied is the host's own name at its first answer here; it follows the host from then on.
  servers.followName('copied', { own: 'studio' })
  for (const id of ['copied', 'address', 'generated', 'renamed']) servers.followName(id, { own: 'Build box' })
  expect(servers.list().map((server) => server.name)).toEqual(['Build box', 'Build box', 'Build box', 'My server'])
  const again = new RemoteServers(path, none)
  again.followName('renamed', { own: 'Other', listed: 'Other' })
  expect(again.get('renamed')!.name).toBe('My server')
  const file = JSON.parse(readFileSync(path, 'utf8')) as { servers: { id: string; named?: boolean }[] }
  expect(Object.fromEntries(file.servers.map((server) => [server.id, server.named]))).toEqual({
    copied: false,
    address: false,
    generated: false,
    renamed: true,
  })
})

it('keeps how a token was paired across reloads, and records it for an older save before its address changes', async () => {
  const { path, servers } = store(none)
  const saved = await servers.add('https://studio.example', 'Studio', 'token')
  expect(new RemoteServers(path, none).get(saved.id)?.plainLan).toBe(false)
  const file = JSON.parse(readFileSync(path, 'utf8')) as { servers: { plainLan?: boolean; url: string }[] }
  delete file.servers[0]!.plainLan
  file.servers[0]!.url = 'http://192.168.1.9:7788'
  writeFileSync(path, JSON.stringify(file))
  const older = new RemoteServers(path, none)
  expect(older.get(saved.id)?.plainLan).toBeUndefined()
  older.setUrl(saved.id, 'https://studio.example')
  expect(new RemoteServers(path, none).get(saved.id)).toMatchObject({ url: 'https://studio.example', plainLan: true })
})
