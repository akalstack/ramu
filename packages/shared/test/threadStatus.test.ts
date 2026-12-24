import { describe, expect, it } from 'vitest'
import { englishOrdinal, translate } from '../src/i18n'
import {
  holdStatus,
  holdWaitText,
  limitedStartNote,
  queuedCall,
  statusKind,
  newerTaskSnapshot,
  roomAction,
  roomActionLabel,
  roomHoldersSummary,
  statusTone,
  threadStatus,
  titleSourceNote,
  waitDuration,
  type ThreadStatus,
} from '../src/chat/threadStatus'
import type { Task } from '../src/types/workspace'
import { lifecycleChip, nextAction, NEXT_ACTION_LABELS, threadLifecycle } from '../src/chat/threadLifecycle'

const task = (patch: Partial<Parameters<typeof threadStatus>[0]> = {}) => ({
  status: 'idle' as never,
  waitingUntil: null,
  ...patch,
})

describe('threadStatus', () => {
  it('stops saying it waits on a thread once every thread it waited on has ended', () => {
    const waiting = task({
      status: 'ready-for-review',
      executionState: 'idle',
      waitsOn: { threadId: 'a' },
    })
    // No list from the host: it still waits, as an older host reads.
    expect(threadStatus(waiting, false)).toMatchObject({ kind: 'waiting', short: 'Waiting on another thread' })
    const live = { ...waiting, waitingOn: [{ threadId: 'a', title: 'One', state: 'working' as const }] }
    expect(threadStatus(live, false)).toMatchObject({ kind: 'waiting' })
    const over = {
      ...waiting,
      waitingOn: [
        { threadId: 'a', title: 'One', state: 'finished' as const },
        { threadId: 'b', title: 'Two', state: 'stopped' as const },
      ],
    }
    expect(threadStatus(over, false)).toBeNull()
    expect(threadStatus(over, true)).toMatchObject({ kind: 'finished' })
  })

  it('reads a turn that ended while the checks it waits on still run as running its checks, by name', () => {
    const checks = threadStatus(
      task({
        status: 'ready-for-review',
        helperSummary: { active: 2, waiting: 0, commands: 2, commandNames: ['pnpm test', 'pnpm lint'] },
      }),
      true,
    )
    expect(checks).toMatchObject({
      kind: 'checks',
      short: 'Checks running · {0}',
      full: 'Checks running: {1}',
      values: { 0: 2, 1: 'pnpm test, pnpm lint' },
    })
    expect(checks?.next).toContain('continues by itself')
    // A sub-agent still at work, or the agent's own turn, reads as working.
    expect(
      threadStatus(task({ status: 'idle', helperSummary: { active: 2, waiting: 0, commands: 1 } }), false)?.kind,
    ).toBe('working')
    expect(
      threadStatus(task({ status: 'running', helperSummary: { active: 1, waiting: 0, commands: 1 } }), false)?.kind,
    ).toBe('working')
    // A host that does not send names still says how many.
    expect(
      threadStatus(task({ status: 'idle', helperSummary: { active: 1, waiting: 0, commands: 1 } }), false),
    ).toMatchObject({ kind: 'checks', full: 'Checks running', values: { 0: 1 } })
  })

  it('says what a thread waits for on its host, with its place in line, ahead of working', () => {
    expect(threadStatus(task({ status: 'running', hold: { kind: 'screen', position: 2 } }), false)).toMatchObject({
      kind: 'waiting',
      full: 'Waiting for the screen · number {0} in line',
      values: { 0: 2 },
    })
    expect(
      threadStatus(task({ status: 'running', hold: { kind: 'app', app: 'Notes', position: 3 } }), false),
    ).toMatchObject({ short: 'Waiting for {0}', values: { 0: 'Notes', 1: 3 } })
    const room = threadStatus(task({ hold: { kind: 'room', host: 'mac' } }), true)
    expect(room).toMatchObject({ kind: 'waiting', full: 'Waiting for room on this Mac' })
    expect(room?.next).toContain('Start now')
    expect(statusTone(room!)).toBe('neutral')
    // A host that says why reads as the reason and the place in line.
    expect(
      threadStatus(
        task({ hold: { kind: 'room', host: 'mac', why: 'agents', position: 2, running: 4, limit: 4 } }),
        true,
      ),
    ).toMatchObject({
      short: 'Waiting for room · {2}',
      full: 'Waiting for room · {2} in line · {0} of {1} agents running',
      values: { 0: 4, 1: 4, 2: { ordinal: 2 } },
    })
    expect(
      threadStatus(
        task({ hold: { kind: 'room', host: 'mac', next: true, why: 'processor', position: 1, running: 1, limit: 4 } }),
        false,
      ),
    ).toMatchObject({ full: 'Next turn waits · {2} in line · processor busy', values: { 2: { ordinal: 1 } } })
    // The place reads as English writes it, and as the translation does.
    const placed = holdStatus({ kind: 'room', host: 'mac', why: 'agents', position: 2, running: 4, limit: 4 })
    expect(translate('en', placed.short, placed.values)).toBe('Waiting for room · 2nd')
    expect(translate('en', placed.full, placed.values)).toBe('Waiting for room · 2nd in line · 4 of 4 agents running')
    expect(translate('id', placed.short, placed.values)).toBe('Menunggu tempat · ke-2')
    expect([1, 3, 11, 12, 13, 21, 102, 111].map(englishOrdinal)).toEqual([
      '1st',
      '3rd',
      '11th',
      '12th',
      '13th',
      '21st',
      '102nd',
      '111th',
    ])
    // A question for the person still comes first.
    expect(
      threadStatus(
        task({
          hold: { kind: 'room', host: 'computer' },
          inputSummary: { count: 1, approvals: 0, connectors: 0, requests: [] },
        }),
        false,
      )?.kind,
    ).toBe('input')
  })
  it('distinguishes a stopped execution from failure and unread completion', () => {
    expect(threadStatus(task({ executionState: 'stopped' }), true)).toMatchObject({
      kind: 'stopped',
      full: 'Agent stopped',
    })
    expect(threadStatus(task({ status: 'failed', executionState: 'failed' }), true)?.kind).toBe('failed')
    expect(threadStatus(task(), true)?.kind).toBe('finished')
    expect(threadStatus(task({ status: 'running', executionState: 'stopped' }), true)?.kind).toBe('working')
  })
  it('says a resting thread with a paused queue is paused, whatever its pull request or last turn', () => {
    const held = { status: 'idle' as const, queueHeld: true, executionState: 'idle' as const }
    expect(threadStatus(task(held), false)).toMatchObject({ kind: 'paused', short: 'Paused' })
    expect(threadStatus(task(held), true)).toMatchObject({ kind: 'paused' })
    const pullRequest = { number: 1, state: 'open', url: 'u', stage: 'checks-failing' } as Task['pullRequest']
    expect(threadStatus(task({ ...held, pullRequest }), false)).toMatchObject({ short: 'Paused' })
    expect(threadStatus(task({ ...held, executionState: 'stopped' }), false)).toMatchObject({ kind: 'paused' })
    // Failed, working and done keep their own words.
    expect(threadStatus(task({ ...held, status: 'failed' }), false)).toMatchObject({ kind: 'failed' })
    expect(threadStatus(task({ ...held, status: 'running' }), false)).toMatchObject({ kind: 'working' })
    expect(threadStatus(task({ ...held, doneAt: 1 }), false)).toBeNull()
  })

  it('says what lets a stopped, held or waiting thread continue, and nothing for work or a finished result', () => {
    expect(threadStatus(task({ executionState: 'stopped' }), false)?.next).toBe(
      'Send a message to continue where it stopped.',
    )
    expect(threadStatus(task(), false, { status: 'turn-limit' })?.next).toBe('Resume the goal to give it more turns.')
    expect(
      threadStatus(
        task({ inputSummary: { count: 1, approvals: 1, requests: [] } as never, status: 'needs-input' }),
        false,
      )?.next,
    ).toBe('Allow or deny to let the agent continue.')
    expect(threadStatus(task({ status: 'running' }), false)?.next).toBeUndefined()
    expect(threadStatus(task(), true)?.next).toBeUndefined()
  })
  it('says nothing for a quiet, read thread', () => {
    expect(threadStatus(task(), false)).toBeNull()
  })

  it('puts live work before a waiting request, a limit, a failure and unread', () => {
    expect(threadStatus(task({ status: 'running', waitingUntil: 5 }), true)?.kind).toBe('working')
    expect(threadStatus(task({ status: 'needs-input', waitingUntil: 5 }), true)?.kind).toBe('input')
    expect(threadStatus(task({ status: 'failed', waitingUntil: 5 }), true)?.kind).toBe('limit')
    expect(threadStatus(task({ status: 'failed' }), true)?.kind).toBe('failed')
    expect(threadStatus(task(), true)?.kind).toBe('finished')
  })

  it('keeps the existing full wording and a shorter label', () => {
    const status = threadStatus(task({ status: 'needs-input' }), false)
    expect(status).toMatchObject({ short: 'Needs input', full: 'Waiting for your input' })
  })
})

describe('threadStatus with a goal', () => {
  const goal = (status: string, pausedBy?: string) => ({ status, pausedBy }) as never

  it('keeps an active goal unfinished between turns and while running', () => {
    expect(threadStatus(task({ status: 'ready-for-review' as never }), true, goal('active'))?.kind).toBe('goal')
    expect(threadStatus(task({ status: 'running' }), false, goal('active'))?.kind).toBe('goal')
    expect(threadStatus(task({ status: 'running' }), false, goal('paused', 'user'))?.kind).toBe('working')
    // A turn started while the goal waits out a limit is work; helpers alone leave the thread waiting.
    const held = goal('paused', 'provider-limit')
    expect(threadStatus(task({ status: 'running' }), false, held)?.kind).toBe('working')
    expect(threadStatus(task({ helperSummary: { active: 1 } as never }), false, held)?.kind).toBe('limit')
  })

  it('tells a user pause, a block, a turn cap and a provider hold apart', () => {
    expect(threadStatus(task(), false, goal('paused'))?.kind).toBe('paused')
    expect(threadStatus(task(), false, goal('blocked'))?.kind).toBe('blocked')
    expect(threadStatus(task(), false, goal('turn-limit'))?.kind).toBe('turn-limit')
    expect(threadStatus(task(), false, goal('paused', 'provider-limit'))?.kind).toBe('limit')
  })

  it('shows a failure ahead of a blocked goal, and nothing for a completed goal', () => {
    expect(threadStatus(task({ status: 'failed' }), false, goal('blocked'))?.kind).toBe('failed')
    expect(threadStatus(task(), false, goal('completed'))).toBeNull()
    expect(threadStatus(task(), true, goal('completed'))?.kind).toBe('finished')
  })

  it('lets a request waiting for the person lead a goal', () => {
    expect(threadStatus(task({ status: 'needs-input' }), false, goal('active'))?.kind).toBe('input')
  })
})

describe('threadStatus request context', () => {
  const inputSummary = (approvals: number, count: number) => ({ count, approvals }) as never

  it('puts an approval ahead of a question and ahead of live work', () => {
    expect(threadStatus(task({ status: 'running', inputSummary: inputSummary(1, 2) }), false)?.kind).toBe('approval')
    expect(threadStatus(task({ status: 'running', inputSummary: inputSummary(0, 1) }), false)?.kind).toBe('input')
  })

  it('ignores an empty request summary', () => {
    expect(threadStatus(task({ inputSummary: inputSummary(0, 0) }), false)).toBeNull()
  })

  it('treats a missing or null goal as unknown, not as a finished thread', () => {
    expect(threadStatus(task({ status: 'running' }), false, undefined)?.kind).toBe('working')
    expect(threadStatus(task({ status: 'running' }), false, null)?.kind).toBe('working')
    expect(threadStatus(task(), false, undefined)).toBeNull()
  })
})

describe('helper work and stale snapshots', () => {
  it('keeps a thread working while a helper runs after its parent is idle, but not for no helpers', () => {
    expect(threadStatus(task({ helperSummary: { active: 1, waiting: 0 } }), false)?.kind).toBe('working')
    expect(threadStatus(task({ helperSummary: { active: 0, waiting: 0 } }), false)).toBeNull()
    expect(threadStatus(task({ helperSummary: null }), false)).toBeNull()
    expect(threadStatus(task({ helperSummary: { active: 1, waiting: 1 }, status: 'needs-input' }), false)?.kind).toBe(
      'input',
    )
  })
  it('rejects an older read of the same task and accepts reads that cannot be ordered', () => {
    const at = (snapshotAt?: number, status = 'idle') => ({ snapshotAt, status })
    expect(newerTaskSnapshot(at(5, 'idle'), at(3, 'running'))).toEqual(at(5, 'idle'))
    expect(newerTaskSnapshot(at(5, 'idle'), at(6, 'running'))).toEqual(at(6, 'running'))
    expect(newerTaskSnapshot(at(5, 'idle'), at(undefined, 'running'))).toEqual(at(undefined, 'running'))
    expect(newerTaskSnapshot(undefined, at(1))).toEqual(at(1))
  })
})

it('says where a title came from and whether Ramu may still change it', () => {
  expect(titleSourceNote('manual')).toBe('Named by you. Ramu will not rename it.')
  expect(titleSourceNote('provider')).toContain('provider')
  expect(titleSourceNote('prompt')).toContain('first message')
  // A title with no recorded source.
  expect(titleSourceNote(undefined)).toBeNull()
})

describe('statusTone', () => {
  it('tints what waits on the person or a limit amber, a failure red, and the rest quiet', () => {
    const tones = (kinds: ThreadStatus['kind'][]) => kinds.map((kind) => statusTone({ kind, short: '', full: '' }))
    expect(tones(['limit', 'approval', 'input', 'turn-limit'])).toEqual(Array(4).fill('warn'))
    expect(tones(['failed'])).toEqual(['bad'])
    expect(tones(['working', 'goal', 'paused', 'stopped', 'finished', 'blocked'])).toEqual(Array(6).fill('neutral'))
  })
})

it('draws each status with one of the five glyphs', () => {
  const status = (kind: ThreadStatus['kind']) => ({ kind, short: '', full: '' })
  const kinds = (list: ThreadStatus['kind'][]) => list.map((kind) => statusKind(status(kind)))
  expect(kinds(['working', 'goal', 'checks'])).toEqual(Array(3).fill('running'))
  expect(kinds(['approval', 'input', 'turn-limit'])).toEqual(Array(3).fill('needs-you'))
  expect(kinds(['failed'])).toEqual(['failed'])
  expect(kinds(['finished'])).toEqual(['done'])
  expect(kinds(['stopped', 'paused', 'waiting', 'blocked', 'limit'])).toEqual(Array(5).fill('idle'))
})

describe('roomAction', () => {
  const at = (status: Task['status'], hold?: Task['hold']) => ({ status, hold })
  it('offers Start now for a first turn waiting for room and Continue now for a later one', () => {
    expect(roomAction(at('idle', { kind: 'room', host: 'mac' }))).toBe('start')
    expect(roomAction(at('ready-for-review', { kind: 'room', host: 'mac', next: true }))).toBe('continue')
  })
  it('offers nothing once the thread runs, waits on the person, finished or waits for something else', () => {
    expect(roomAction(at('running', { kind: 'room', host: 'mac' }))).toBeNull()
    expect(roomAction(at('needs-input', { kind: 'room', host: 'mac', next: true }))).toBeNull()
    expect(roomAction(at('ready-for-review'))).toBeNull()
    expect(roomAction(at('idle', { kind: 'screen', position: 2 }))).toBeNull()
    expect(roomAction(undefined)).toBeNull()
  })
  it('says a goal thread waits for its next turn, not to start, and a running thread works', () => {
    const next = threadStatus(task({ hold: { kind: 'room', host: 'mac', next: true } }), false)
    expect(next).toMatchObject({ full: 'Next turn waits for room on this Mac' })
    expect(next?.next).toContain('Continue now')
    expect(threadStatus(task({ status: 'running', hold: { kind: 'room', host: 'mac' } }), false)?.kind).toBe('working')
  })
})

describe('commands paused under pressure', () => {
  const hold: NonNullable<Task['hold']> = {
    kind: 'room',
    host: 'mac',
    paused: { commands: 2, why: 'memory', since: 1 },
  }
  it('reads Paused · host busy with Resume now although the turn is still running', () => {
    const status = threadStatus(task({ status: 'running', hold }), false)
    expect(status).toMatchObject({
      kind: 'waiting',
      short: 'Paused · host busy',
      full: 'Paused {0} heavy commands · low on memory',
      values: { 0: 2 },
    })
    expect(status?.next).toContain('Resume now')
    expect(roomAction({ status: 'running', hold })).toBe('resume')
    expect(roomActionLabel('resume')).toBe('Resume now')
  })
  it('names one command and a busy processor', () => {
    const one = { ...hold, paused: { commands: 1, why: 'processor' as const, since: 1 } }
    expect(threadStatus(task({ status: 'running', hold: one }), false)?.full).toBe(
      'Paused a heavy command · processor busy',
    )
  })
})

describe('heavy commands waiting for room', () => {
  const hold: NonNullable<Task['hold']> = {
    kind: 'command',
    commands: [
      { id: 'q1', command: 'pnpm test', ahead: 2, toolUseId: 'call-1' },
      { id: 'q2', command: 'pnpm build', ahead: 3 },
    ],
    running: 2,
    limit: 2,
  }

  it('reads as waiting for room, with its place in line, while the agent works', () => {
    const status = threadStatus(task({ status: 'running', hold }), false)!
    expect(status).toMatchObject({ kind: 'waiting', short: 'Waiting for room · {2}' })
    // The same words as a thread waiting for room.
    expect(translate('en', status.short, status.values)).toBe('Waiting for room · 3rd')
    expect(translate('en', status.full, status.values)).toBe(
      '2 heavy commands waiting for room · the first is 3rd in line',
    )
    const one = { ...hold, commands: [{ id: 'q', command: 'pnpm install', ahead: 0 }] }
    const first = holdStatus(one)
    expect(translate('en', first.full, first.values)).toBe(
      'Waiting for room: pnpm install · 1st in line · 2 of 2 heavy commands running',
    )
    expect(translate('id', first.short, first.values)).toBe('Menunggu tempat · ke-1')
    // An app or browser launch names its own line.
    const launch = holdStatus({
      kind: 'command',
      commands: [{ id: 'q', command: 'pnpm test:desktop-smoke', ahead: 1 }],
      running: 1,
      limit: 1,
      app: true,
    })
    expect(translate('en', launch.full, launch.values)).toBe(
      'Waiting for room: pnpm test:desktop-smoke · 2nd in line · 1 of 1 app or browser launches running',
    )
  })

  it('still asks for the person’s answer first', () => {
    expect(
      threadStatus(
        task({ status: 'needs-input', hold, inputSummary: { count: 1, approvals: 1, connectors: 0, requests: [] } }),
        false,
      )?.kind,
    ).toBe('approval')
  })

  it('offers Start now even while the agent works, and marks the call that waits', () => {
    expect(roomAction({ status: 'running', hold })).toBe('start')
    expect(queuedCall(hold, 'call-1')?.values).toMatchObject({ 2: { ordinal: 3 }, 3: 'pnpm test' })
    expect(queuedCall(hold, 'call-2')).toBeNull()
    expect(queuedCall({ kind: 'screen', position: 1 }, 'call-1')).toBeNull()
  })

  it('names what holds the room with thread titles and elapsed duration in English and Indonesian', () => {
    const en = (key: string, values?: Record<string, string | number | { ordinal: number }>) =>
      translate('en', key, values)
    const id = (key: string, values?: Record<string, string | number | { ordinal: number }>) =>
      translate('id', key, values)
    const now = 12 * 60_000 + 1000
    const roomHold: NonNullable<Task['hold']> = {
      kind: 'room',
      host: 'mac',
      why: 'agents',
      position: 1,
      running: 3,
      limit: 2,
      since: 1000,
      holders: {
        agents: [
          { taskId: 'a1', title: 'Fix login' },
          { taskId: 'a2', title: 'Update docs' },
          { taskId: 'a3', title: 'Refactor API' },
        ],
        commands: [
          { taskId: 'a1', title: 'Fix login', command: 'pnpm test' },
          { taskId: 'c2', title: 'Release build', command: 'pnpm build' },
        ],
      },
    }
    const roomWait = holdWaitText(roomHold, en, now)
    expect(roomWait.holders).toBe('3 agents working, 2 commands')
    expect(roomWait.threads).toBe('Fix login, Release build, Update docs +1')
    expect(roomWait.elapsed).toBe('12m')
    expect(roomWait.line).toBe(
      'Waiting for room: 3 agents working, 2 commands (Fix login, Release build, Update docs +1) · 1st in line · 12m',
    )
    expect(roomWait.compact).toBe('Waiting for room: 3 agents working, 2 commands · 12m')

    const idWait = holdWaitText(roomHold, id, now)
    expect(idWait.line).toContain('Menunggu tempat: 3 agen sedang bekerja, 2 perintah')
    expect(idWait.line).toContain('urutan ke-1')
    expect(idWait.line).toContain('12m')

    const appHold: NonNullable<Task['hold']> = {
      kind: 'command',
      commands: [{ id: 'q', command: 'pnpm test:desktop-smoke', ahead: 0 }],
      running: 1,
      limit: 1,
      app: true,
      since: now - 5 * 60_000,
      holders: {
        agents: [],
        commands: [{ taskId: 'e1', title: 'Thread rendering', command: 'npx electron .' }],
      },
    }
    expect(holdWaitText(appHold, en, now).line).toBe(
      'Waiting for room: pnpm test:desktop-smoke · “Thread rendering” is running npx electron . · 1st in line · 5m',
    )
    // A script is named by what it does, else by its heavy part, never by its opening `set -e`.
    const script: NonNullable<Task['hold']> = {
      kind: 'command',
      commands: [{ id: 'q', command: 'set -e\ncd app\npnpm test', ahead: 0, description: 'Run the app tests' }],
      running: 2,
      limit: 1,
      holders: {
        agents: [],
        commands: [
          { taskId: 'e1', title: 'Release', command: 'set -e; pnpm build' },
          { taskId: 'e2', title: 'Docs', command: 'pnpm install' },
        ],
      },
    }
    expect(holdWaitText(script, en, now).line).toBe(
      'Waiting for room: Run the app tests · “Release” is running pnpm build, and 1 more · 1st in line',
    )
    expect(waitDuration(undefined, now)).toBeNull()
    expect(waitDuration(now - 500, now)).toBeNull()
    expect(roomHoldersSummary(undefined, en)).toBeNull()
  })
})

describe('limitedStartNote', () => {
  const words = (parts: ReturnType<typeof limitedStartNote>, language: 'en' | 'id' = 'en') =>
    parts.map((part) => translate(language, part.text, part.values)).join('. ')

  it('names the limit and says the start moves down the fallback order', () => {
    expect(words(limitedStartNote({ provider: 'claude-code' }, true, 'weekly', 'Wed 12:59'))).toBe(
      'Claude weekly limit reached, resets Wed 12:59. If it still is when there is room, it starts on the next model in your fallback order.',
    )
  })

  it('says the start waits for the reset when it may not switch, and reads in Indonesian', () => {
    const parts = limitedStartNote({ provider: 'claude-code' }, false, 'mingguan', null)
    expect(words(parts)).toContain('it waits for the reset')
    expect(words(parts, 'id')).toBe(
      'Batas mingguan Claude tercapai. Jika masih begitu saat ada ruang, thread ini menunggu reset. Pilih model lain di bawah untuk mulai dengan model itu.',
    )
  })
})

describe('a thread waiting on remote work', () => {
  const waiting = (since?: number) =>
    task({
      status: 'running',
      executionState: 'running',
      step: { label: 'Running', detail: 'gh run watch 7', remote: { kind: 'ci', ...(since ? { since } : {}) } },
    })

  it('says what it waits for and for how long, not Working', () => {
    expect(threadStatus(waiting(1000), false, null, 1000 + 3 * 60_000)).toMatchObject({
      kind: 'waiting',
      short: 'Waiting for CI · {0}',
      values: { 0: '3m' },
    })
    expect(threadStatus(waiting(1000), false, null, 1000 + 75 * 60_000)?.values).toEqual({ 0: '1h 15m' })
    expect(threadStatus(waiting(), false, null, 5000)).toMatchObject({ kind: 'waiting', short: 'Waiting for CI' })
  })
})

describe('a thread with paused messages', () => {
  const held = { queueHeld: true, queueStopped: true, executionState: 'stopped' as const }

  it('reads as paused and why, not as waiting for room, a turn or another thread', () => {
    for (const patch of [
      held,
      { ...held, hold: { kind: 'room' as const, host: 'mac' as const, position: 1 } },
      { ...held, waitsOn: { threadId: 'a', title: 'A' } },
    ])
      expect(threadStatus(task(patch), false, { status: 'paused', pausedBy: 'user' })).toMatchObject({
        kind: 'paused',
        full: 'Messages paused: you stopped this thread',
      })
  })

  it('leaves the reason out when no Stop paused it, and keeps a running turn as working', () => {
    expect(threadStatus(task({ ...held, queueStopped: false }), false)).toMatchObject({
      full: 'Queued messages paused',
    })
    expect(threadStatus(task({ ...held, status: 'running' }), false)).toMatchObject({ kind: 'working' })
  })
})

it('says why on the details chip, and offers to resume the messages rather than a goal', () => {
  const lifecycle = threadLifecycle(task({ queueHeld: true, queueStopped: true, executionState: 'stopped' }))
  expect(lifecycleChip(lifecycle).label).toBe('Messages paused: you stopped this thread')
  expect(lifecycleChip(threadLifecycle(task({ queueHeld: true }))).label).toBe('Messages paused')
  expect(nextAction(lifecycle, false)).toBe('resume-queue')
  expect(NEXT_ACTION_LABELS['resume-queue']).toBe('Resume messages')
})
