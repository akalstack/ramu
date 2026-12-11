import { describe, expect, it } from 'vitest'
import { ReportGroups, type MemberState } from '../src/background/reportGroups'

function store() {
  const state = new Map<string, unknown>()
  return {
    getAppState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
    setAppState: (key: string, value: unknown) => void state.set(key, structuredClone(value)),
  }
}

const held = (taskId: string) => ({
  from: { kind: 'thread-report' as const, taskId, title: taskId, outcome: 'completed' as const },
  brief: taskId,
  followUps: [],
})

describe('threads started together for one request', () => {
  it('does not group a thread started alone', () => {
    expect(new ReportGroups(store()).create('chat', 'Fix it', ['a'])).toBeNull()
  })

  it('sends once every thread has settled, in the order they started, and survives a restart', () => {
    const workspace = store()
    const request = new ReportGroups(workspace).create('chat', 'Add dark mode', ['a', 'b'])!
    let groups = new ReportGroups(workspace)
    groups.hold(request.id, 'b', held('b'))
    const states: Record<string, MemberState> = { a: 'working', b: 'settled' }
    expect(groups.due((id) => states[id]!, 'chat')).toEqual([])
    // A restart in between keeps what is held.
    groups = new ReportGroups(workspace)
    expect(groups.of('chat', 'a')).toEqual(request)
    groups.hold(request.id, 'a', held('a'))
    states.a = 'settled'
    const [due] = groups.due((id) => states[id]!, 'chat')
    expect(due!.held.map((entry) => entry.brief)).toEqual(['a', 'b'])
    expect(due!.request).toEqual(request)
    // Closed once sent: later reports go one a thread.
    expect(groups.of('chat', 'a')).toBeNull()
    expect(groups.due((id) => states[id]!, 'chat')).toEqual([])
  })

  it('waits for a settled thread that works again, and leaves out one that stopped reporting', () => {
    const groups = new ReportGroups(store())
    const request = groups.create('chat', 'Two parts', ['a', 'b', 'c'])!
    groups.hold(request.id, 'a', held('a'))
    groups.hold(request.id, 'b', held('b'))
    expect(groups.due((id) => (id === 'a' ? 'working' : id === 'b' ? 'settled' : 'gone'), 'chat')).toEqual([])
    const [due] = groups.due((id) => (id === 'c' ? 'gone' : 'settled'), 'chat')
    expect(due!.held.map((entry) => entry.brief)).toEqual(['a', 'b'])
  })

  it('sends what it holds once a thread has not settled for two weeks', () => {
    let now = 0
    const groups = new ReportGroups(store(), () => now)
    const request = groups.create('chat', 'Long one', ['a', 'b'])!
    groups.hold(request.id, 'a', held('a'))
    expect(groups.due(() => 'working', 'chat')).toEqual([])
    now = 15 * 24 * 60 * 60_000
    const [due] = groups.due((id) => (id === 'a' ? 'settled' : 'working'), 'chat')
    expect(due!.held.map((entry) => entry.brief)).toEqual(['a'])
  })
})
