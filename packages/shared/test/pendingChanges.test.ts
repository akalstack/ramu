import { describe, expect, it } from 'vitest'
import {
  applyThreadPatch,
  changeRow,
  createPendingChanges,
  threadRemoved,
  withPendingChanges,
  type ThreadPatch,
} from '../src/chat/pendingChanges'
import type { ThreadInputSummary } from '../src/types'

type Row = {
  id: string
  title: string
  status: string
  pinnedAt: number | null
  doneAt?: number | null
  inputSummary?: ThreadInputSummary | null
}
const row = (id: string, fields: Partial<Row> = {}): Row => ({
  id,
  title: id,
  status: 'idle',
  pinnedAt: null,
  doneAt: null,
  ...fields,
})
const shown = (rows: Row[], pending: ReturnType<typeof createPendingChanges<ThreadPatch>>) =>
  withPendingChanges(rows, pending, applyThreadPatch).filter((entry) => !threadRemoved(pending.patches(entry.id)))
const deferred = <T>() => {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

describe('pending thread changes', () => {
  it('shows a change at once and keeps it until a read started after the host confirmed it lands', async () => {
    const pending = createPendingChanges<ThreadPatch>()
    const host = [row('a'), row('b')]
    const answer = deferred<void>()
    const action = changeRow(pending, 'a', { doneAt: 5 }, () => answer.promise)
    expect(shown(host, pending)[0]!.doneAt).toBe(5)

    // A read already on its way when the host answered still has the old state; it must not flip the row back.
    const early = pending.readStarted()
    answer.resolve()
    await action
    pending.readLanded(early)
    expect(shown(host, pending)[0]!.doneAt).toBe(5)

    const late = pending.readStarted()
    pending.readLanded(late)
    expect(pending.size).toBe(0)
    expect(withPendingChanges(host, pending, applyThreadPatch)).toBe(host)
  })

  it('puts the row back when the host refuses, and passes the refusal on', async () => {
    const pending = createPendingChanges<ThreadPatch>()
    const host = [row('a', { pinnedAt: null })]
    const answer = deferred<void>()
    const action = changeRow(pending, 'a', { pinnedAt: 9 }, () => answer.promise)
    expect(shown(host, pending)[0]!.pinnedAt).toBe(9)
    answer.reject(new Error('Thread not found'))
    await expect(action).rejects.toThrow('Thread not found')
    expect(shown(host, pending)[0]!.pinnedAt).toBeNull()
  })

  it('runs a double click once while the first is on its way', async () => {
    const pending = createPendingChanges<ThreadPatch>()
    const answer = deferred<string>()
    let calls = 0
    const call = () => {
      calls++
      return answer.promise
    }
    const first = changeRow(pending, 'a', { doneAt: 1 }, call, 'a:done')
    const second = changeRow(pending, 'a', { doneAt: null }, call, 'a:done')
    answer.resolve('saved')
    expect(await Promise.all([first, second])).toEqual(['saved', 'saved'])
    expect(calls).toBe(1)
    // Once answered, the same action can run again.
    await changeRow(pending, 'a', { doneAt: null }, async () => calls++, 'a:done')
    expect(calls).toBe(2)
  })

  it('tells listeners when changes come and go', async () => {
    const pending = createPendingChanges<ThreadPatch>()
    let heard = 0
    const stop = pending.subscribe(() => heard++)
    await expect(changeRow(pending, 'a', { title: 'x' }, () => Promise.reject(new Error('no')))).rejects.toThrow()
    expect(heard).toBe(2)
    stop()
    await changeRow(pending, 'a', { title: 'x' }, async () => {})
    expect(heard).toBe(2)
  })

  it('drops a deleted thread from the list until the host confirms otherwise', async () => {
    const pending = createPendingChanges<ThreadPatch>()
    const answer = deferred<void>()
    const action = changeRow(pending, 'b', { removed: true }, () => answer.promise)
    expect(shown([row('a'), row('b')], pending).map((entry) => entry.id)).toEqual(['a'])
    answer.reject(new Error('A command is still running'))
    await expect(action).rejects.toThrow()
    expect(shown([row('a'), row('b')], pending).map((entry) => entry.id)).toEqual(['a', 'b'])
  })

  it('takes an answered request out of the row and its counts', () => {
    const summary: ThreadInputSummary = {
      count: 2,
      approvals: 1,
      connectors: 0,
      requests: [
        { sessionId: 's', requestId: 'r1', kind: 'approval', title: 'Run tests' },
        { sessionId: 's', requestId: 'r2', kind: 'question', title: 'Which branch?' },
      ],
    }
    const after = applyThreadPatch(row('a', { inputSummary: summary }), { answered: 'r1' })
    expect(after.inputSummary).toEqual({ ...summary, count: 1, approvals: 0, requests: [summary.requests[1]] })
    expect(applyThreadPatch(after, { answered: 'r2' }).inputSummary).toBeNull()
    // A request the row no longer lists leaves it as it is.
    expect(applyThreadPatch(after, { answered: 'gone' }).inputSummary).toBe(after.inputSummary)
  })

  describe('a model picked for a started thread', () => {
    type Chat = Row & { provider?: 'claude-code'; model?: string; effort?: string }
    const chat: Chat = { ...row('a'), provider: 'claude-code', model: 'sonnet', effort: 'medium' }
    const patch: ThreadPatch = { agent: { provider: 'claude-code', model: 'opus', effort: 'high' } }
    const seen = (pending: ReturnType<typeof createPendingChanges<ThreadPatch>>) =>
      withPendingChanges([chat], pending, applyThreadPatch)[0]

    it('stays over a read that started before the host answered, and over reopening', async () => {
      const pending = createPendingChanges<ThreadPatch>()
      const host = deferred<void>()
      const staleRead = pending.readStarted()
      const change = changeRow(pending, 'a', patch, () => host.promise)
      expect(seen(pending)).toMatchObject({ model: 'opus', effort: 'high' })
      host.resolve()
      await change
      // The stale read lands with the old model: the pick still shows.
      pending.readLanded(staleRead)
      expect(seen(pending)).toMatchObject({ model: 'opus', effort: 'high' })
      // Reopening the thread reads the row again; the pick is still there until a read started after it lands.
      expect(seen(pending)).toMatchObject({ model: 'opus' })
      pending.readLanded(pending.readStarted())
      expect(seen(pending)).toMatchObject({ model: 'sonnet' })
    })

    it('goes back when the host refuses', async () => {
      const pending = createPendingChanges<ThreadPatch>()
      await expect(changeRow(pending, 'a', patch, () => Promise.reject(new Error('No such login')))).rejects.toThrow(
        'No such login',
      )
      expect(seen(pending)).toMatchObject({ model: 'sonnet', effort: 'medium' })
    })
  })
})
