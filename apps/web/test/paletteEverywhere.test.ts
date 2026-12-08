import { expect, it, vi } from 'vitest'
import type { MergedPullRequestRow } from '@ramu/shared/pullRequests'
import type { RamuTopic, Task } from '@ramu/shared/types'

vi.mock('../src/i18n', () => ({
  t: (text: string, values: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key])),
}))
// Commands come from the shell; these tests search what the hosts hold.
vi.mock('../src/palette/builtinSources', () => ({ commandsSource: vi.fn() }))
import {
  everyHostThreadsSource,
  pullRequestsSource,
  settingsSource,
  topicsSource,
  type SearchedHost,
} from '../src/palette/everywhereSources'
import type { PaletteBatch, PaletteSource } from '../src/palette/sources'

const task = (id: string, title: string, extra: Partial<Task> = {}) =>
  ({ id, title, projectId: 'p', status: 'idle', lastActiveAt: 1, ...extra }) as Task
const host = (id: string, name: string, tasks: Task[], topics: Partial<RamuTopic>[] = []): SearchedHost => ({
  id,
  name,
  tasks,
  projects: [{ id: 'p', name: 'ramu' }],
  topics: topics as RamuTopic[],
})
const ask = (source: PaletteSource, text: string) =>
  source.query(text, { signal: new AbortController().signal, limit: source.limit, mode: 'all' }) as PaletteBatch

it('finds threads on every host and opens each on its own host', () => {
  const open = vi.fn()
  const hosts = [
    host('mac', 'MacBook', [task('a', 'Channels profiles')]),
    host('cloud', 'ramu-cloud', [task('b', 'Landing channels'), task('c', 'Usage budget')]),
  ]
  const found = ask(everyHostThreadsSource(hosts, open), 'channels')
  expect(found.results.map((result) => result.label).sort()).toEqual(['Channels profiles', 'Landing channels'])
  const cloud = found.results.find((result) => result.label === 'Landing channels')!
  expect(cloud.detail).toBe('ramu · ramu-cloud')
  void cloud.run()
  expect(open).toHaveBeenCalledWith('cloud', 'b')
})

it('names the host a thread runs on even when there is only one', () => {
  const found = ask(everyHostThreadsSource([host('mac', 'MacBook', [task('a', 'Fix login')])], vi.fn()), 'login')
  expect(found.results[0]!.detail).toBe('ramu · MacBook')
})

it("finds topics on every host by name, with the topic's emoji", () => {
  const open = vi.fn()
  const hosts = [
    host('mac', 'MacBook', [], [{ id: 't1', title: 'Release notes', icon: '🚀' }]),
    host('cloud', 'ramu-cloud', [], [{ id: 't2', title: 'Phone release' }]),
  ]
  const found = ask(topicsSource(hosts, open), 'release')
  expect(found.results).toHaveLength(2)
  void found.results.find((result) => result.label === 'Phone release')!.run()
  expect(open).toHaveBeenCalledWith('cloud', 't2')
})

it("finds each host's main chat by the name it was given, or as Main chat", () => {
  const open = vi.fn()
  const main = (title: string) => task(`${title}-chat`, title, { kind: 'ramu-chat' } as Partial<Task>)
  const hosts = [host('mac', 'MacBook', [main('Ops desk')]), host('cloud', 'ramu-cloud', [main('Main chat')])]
  expect(ask(topicsSource(hosts, open), 'ops').results.map((result) => result.label)).toEqual(['Ops desk'])
  const fallback = ask(topicsSource(hosts, open), 'main chat').results
  expect(fallback.map((result) => result.detail)).toEqual(['ramu-cloud'])
  void fallback[0]!.run()
  expect(open).toHaveBeenCalledWith('cloud', null)
})

it('finds pull requests by title or by number and repository', () => {
  const open = vi.fn()
  const row = {
    host: 'mac',
    pr: { title: 'One lander per repo', number: 42, url: 'https://x/42' },
    repoName: 'akalstack',
  } as MergedPullRequestRow
  const source = pullRequestsSource([row], open)
  expect(ask(source, 'lander').results[0]!.detail).toBe('akalstack #42')
  expect(ask(source, '#42').results).toHaveLength(1)
  void ask(source, 'lander').results[0]!.run()
  expect(open).toHaveBeenCalledWith(row)
})

it('opens Settings on the setting found', () => {
  const open = vi.fn()
  const found = ask(settingsSource(open, vi.fn()), 'appearance')
  expect(found.results.length).toBeGreaterThan(0)
  void found.results[0]!.run()
  expect(open).toHaveBeenCalledWith('appearance', expect.any(String))
})
