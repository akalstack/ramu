import { expect, it } from 'vitest'
import { CustomAgentStore, STARTER_AGENTS } from '../src/agent/customAgents'

const memory = () => {
  const state = new Map<string, unknown>()
  return {
    getAppState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
    setAppState: (key: string, value: unknown) => void state.set(key, value),
  }
}
const input = (name: string) => ({ name, description: 'd', instructions: 'i', model: null, readOnly: true })

it('saves, renames and removes custom agents, refusing a second one with the same name', () => {
  const store = new CustomAgentStore(memory())
  const starters = store.list().length
  const saved = store.save(input('Reviewer'))
  expect(store.list()).toHaveLength(starters + 1)
  expect(() => store.save(input('reviewer'))).toThrow(/already exists/)
  store.save({ ...saved, name: 'Strict reviewer' })
  expect(store.list().map((agent) => agent.name)).toContain('Strict reviewer')
  store.remove(saved.id)
  expect(store.list()).toHaveLength(starters)
})

it('starts a new host with ready custom agents, once, and never brings deleted ones back', () => {
  const state = memory()
  const store = new CustomAgentStore(state)
  const first = store.list()
  expect(first.map((agent) => agent.name)).toEqual(STARTER_AGENTS.map((agent) => agent.name))
  // Stable ids across reads, so editing one edits that one.
  expect(store.list().map((agent) => agent.id)).toEqual(first.map((agent) => agent.id))
  for (const agent of first) store.remove(agent.id)
  expect(new CustomAgentStore(state).list()).toEqual([])
  // A host that already saved its own agents gets no starters added.
  const own = memory()
  own.setAppState('custom-agents', [{ ...input('mine'), id: 'x', updatedAt: 1 }])
  expect(new CustomAgentStore(own).list().map((agent) => agent.name)).toEqual(['mine'])
})

it('runs the security reviewer before shipping on a new host and on an untouched older one, never an edited one', () => {
  const fresh = new CustomAgentStore(memory()).list()
  expect(fresh.find((agent) => agent.name === 'security-reviewer')?.runWhen).toBe('before-ship')
  expect(fresh.filter((agent) => agent.name !== 'security-reviewer').map((agent) => agent.runWhen)).toEqual([
    'decide',
    'decide',
    'decide',
  ])
  const older = memory()
  const saved = STARTER_AGENTS.map(({ runWhen: _runWhen, ...agent }, index) => ({
    ...agent,
    id: String(index),
    updatedAt: 1,
  }))
  older.setAppState('custom-agents', [saved[0], { ...saved[0], id: 'edited', instructions: 'My own words.' }, saved[1]])
  const list = new CustomAgentStore(older).list()
  expect(list.map((agent) => agent.runWhen)).toEqual(['before-ship', undefined, undefined])
})

it('keeps an agent’s time to run when an editor that does not know it saves the agent', () => {
  const store = new CustomAgentStore(memory())
  const saved = store.save({ ...input('Checker'), runWhen: 'after-changes' })
  const { runWhen: _runWhen, ...older } = saved
  expect(store.save(older).runWhen).toBe('after-changes')
  expect(store.save({ ...saved, runWhen: 'decide' }).runWhen).toBe('decide')
})
