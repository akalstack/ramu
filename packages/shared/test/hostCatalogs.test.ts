import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AgentProvider, ProviderCatalog } from '../src/types'
import { HostCatalogReader, keepKnownCatalogs } from '../src/providers/hostCatalogs'

const lists = (provider: AgentProvider, ...ids: string[]): ProviderCatalog => ({
  provider,
  models: ids.map((id) => ({ provider, id, name: id, efforts: [], defaultEffort: null, isDefault: true })),
})
const good = [lists('codex', 'gpt')]
const names = (catalogs: ProviderCatalog[]) => catalogs.flatMap((entry) => entry.models.map((model) => model.id))

/** A reader whose requests are answered by hand, in the order they were made. */
function made(wanted = true) {
  const asked: { host: string; refresh: boolean; answer(list: ProviderCatalog[]): void; fail(): void }[] = []
  const reader = new HostCatalogReader({
    read: (host, refresh) =>
      new Promise((resolve, reject) =>
        asked.push({ host, refresh, answer: resolve, fail: () => reject(new Error('Connection lost')) }),
      ),
    changed: () => {},
    wanted: () => wanted,
  })
  return { reader, asked }
}
const settle = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

it('recovers by itself after a failed read', async () => {
  const { reader, asked } = made()
  void reader.read('a')
  expect(reader.get('a')).toMatchObject({ state: 'loading', reading: true })
  asked[0]!.fail()
  await settle()
  expect(reader.get('a')).toMatchObject({ state: 'failed', reading: false })
  await vi.advanceTimersByTimeAsync(2_000)
  expect(asked).toHaveLength(2)
  asked[1]!.answer(good)
  await settle()
  expect(reader.get('a').state).toBe('ready')
  await vi.advanceTimersByTimeAsync(120_000)
  expect(asked).toHaveLength(2)
})

it('keeps a good list through a failed and an empty read, for that host alone', async () => {
  const { reader, asked } = made()
  void reader.read('a')
  asked[0]!.answer(good)
  await settle()
  for (const answer of [null, [], [{ provider: 'codex' as const, models: [], error: 'Too slow' }]]) {
    void reader.read('a')
    if (answer) asked.at(-1)!.answer(answer)
    else asked.at(-1)!.fail()
    await settle()
    expect(names(reader.get('a').catalogs)).toEqual(['gpt'])
    expect(reader.get('a').state).toBe('ready')
  }
  expect(reader.get('b')).toMatchObject({ catalogs: [], state: 'loading' })
})

it('stops after a few tries, and asks again when a menu opens or the host connects', async () => {
  const { reader, asked } = made()
  void reader.read('a')
  for (let at = 0; at < 6; at++) {
    asked.at(-1)!.answer([])
    await vi.advanceTimersByTimeAsync(60_000)
  }
  expect(asked).toHaveLength(4)
  expect(reader.get('a').state).toBe('none')
  void reader.ask('a')
  expect(asked).toHaveLength(5)
  asked[4]!.answer(good)
  await settle()
  void reader.ask('a')
  expect(asked).toHaveLength(5)
  reader.connected('a')
  expect(asked).toHaveLength(6)
})

it('makes one request at a time, and asks at once when the one a reconnect cut off fails', async () => {
  const { reader, asked } = made()
  void reader.read('a')
  void reader.ask('a')
  reader.connected('a')
  expect(asked).toHaveLength(1)
  asked[0]!.fail()
  await settle()
  expect(asked).toHaveLength(2)
})

it('reloads after the read under way, and says when that fails', async () => {
  const { reader, asked } = made()
  void reader.read('a')
  const reloaded = expect(reader.reload('a', true)).rejects.toThrow('Connection lost')
  expect(asked).toHaveLength(1)
  asked[0]!.answer(good)
  await settle()
  expect(asked[1]).toMatchObject({ refresh: true })
  asked[1]!.fail()
  await reloaded
  expect(names(reader.get('a').catalogs)).toEqual(['gpt'])
})

it('leaves a host nobody looks at alone, and drops what arrives for one that was removed', async () => {
  const { reader, asked } = made(false)
  void reader.read('a')
  asked[0]!.fail()
  await vi.advanceTimersByTimeAsync(60_000)
  expect(asked).toHaveLength(1)
  void reader.read('a')
  reader.forget('a')
  asked[1]!.answer(good)
  await settle()
  expect(reader.get('a').catalogs).toEqual([])
})

it('drops the models of a provider that is signed out or turned off', () => {
  const known = [lists('codex', 'gpt'), lists('cursor', 'grok')]
  expect(names(keepKnownCatalogs(known, [lists('codex', 'gpt')]))).toEqual(['gpt'])
  expect(
    names(keepKnownCatalogs(known, [lists('codex', 'gpt'), { provider: 'cursor', models: [], signedOut: true }])),
  ).toEqual(['gpt'])
})
