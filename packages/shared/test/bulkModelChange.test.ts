import { ASKER_STAYS } from '../src/providers/askers'
import { describe, expect, it, vi } from 'vitest'
import {
  buildBulkUndoItems,
  bulkModelChoiceFromSettings,
  collectChatScopeTasks,
  coveredBulkSelection,
  executeBulkModelChange,
  fillBulkTargets,
  planBulkRows,
  mergeBulkModelChoice,
  classifyBulkConfigureError,
  previewBulkModelItem,
  summarizeBulkModelResults,
  threadsHeldWith,
  waitingThreads,
  threadsOnEarlierLogin,
  validateBulkAccountOnConfig,
  type BulkModelChoice,
  type BulkModelItemResult,
} from '../src/chat/bulkModelChange'
import { IN_APP_CHAT_ID } from '../src/chat/conversations'
import { viewerMayInvoke } from '../src/viewerAccess'
import { DEFAULT_AGENT_SETTINGS, NO_PROJECT, type ProviderCatalog, type Task } from '../src/types'
import type { ProviderConfiguration } from '../src/providers/providers'

const task = (id: string, extra: Partial<Task> = {}): Task =>
  ({
    id,
    projectId: 'proj-1',
    title: id,
    mode: 'current',
    workspaceId: null,
    status: 'idle',
    createdAt: 1,
    pinnedAt: null,
    lastActiveAt: 1,
    ...extra,
  }) as Task

const chatTask = (id: string, extra: Partial<Task> = {}): Task =>
  task(id, {
    projectId: NO_PROJECT,
    channel: { id: IN_APP_CHAT_ID, name: 'Chat', inApp: true },
    ...extra,
  })

describe('bulk model change scope and nesting', () => {
  it('returns only the chat for chat-only scope, and the chat plus nested threads across depths and hosts for chat-and-threads', () => {
    const hostByTask = new Map<string, string>([
      ['chat-1', 'local'],
      ['child-1', 'local'],
      ['grandchild-1', 'local'],
      ['remote-child', 'mac-studio'],
      ['archived-child', 'local'],
      ['unrelated', 'local'],
    ])
    const chat = chatTask('chat-1', { startedElsewhere: ['remote-child'] })
    const all: Task[] = [
      chat,
      task('child-1', { reportsTo: 'chat-1' }),
      task('grandchild-1', { startedFrom: { groupId: 'g1', taskId: 'child-1', title: 'child-1' } }),
      task('remote-child', { startedFrom: { groupId: 'g2', taskId: 'chat-1', title: 'chat-1', host: 'local' } }),
      task('archived-child', { reportsTo: 'chat-1', status: 'archived' }),
      task('unrelated'),
    ]

    const only = collectChatScopeTasks(chat, all, (entry) => hostByTask.get(entry.id)!, 'chat-only')
    expect(only.map((entry) => [entry.taskId, entry.hostId, entry.depth, entry.isRoot])).toEqual([
      ['chat-1', 'local', 0, true],
    ])

    const withThreads = collectChatScopeTasks(chat, all, (entry) => hostByTask.get(entry.id)!, 'chat-and-threads')
    expect(withThreads.map((entry) => [entry.taskId, entry.hostId, entry.depth, entry.isRoot])).toEqual([
      ['chat-1', 'local', 0, true],
      ['child-1', 'local', 1, false],
      ['grandchild-1', 'local', 2, false],
      ['remote-child', 'mac-studio', 1, false],
    ])
  })

  it('leaves done threads out but keeps the threads under them that are not done', () => {
    const chat = chatTask('chat-1')
    const all: Task[] = [
      chat,
      task('done-child', { reportsTo: 'chat-1', doneAt: 10 }),
      task('open-under-done', { startedFrom: { groupId: 'g1', taskId: 'done-child', title: 'done-child' } }),
      task('done-leaf', { startedFrom: { groupId: 'g2', taskId: 'open-under-done', title: 'x' }, doneAt: 11 }),
      task('open-child', { reportsTo: 'chat-1' }),
      task('open-grandchild', { startedFrom: { groupId: 'g3', taskId: 'open-child', title: 'open-child' } }),
    ]
    const scoped = collectChatScopeTasks(chat, all, () => 'local', 'chat-and-threads')
    expect(scoped.map((entry) => [entry.taskId, entry.depth])).toEqual([
      ['chat-1', 0],
      ['open-under-done', 1],
      ['open-child', 1],
      ['open-grandchild', 2],
    ])

    // A done chat is left out too, while its open threads stay.
    const doneChat = chatTask('chat-1', { doneAt: 9 })
    const fromDone = collectChatScopeTasks(doneChat, [doneChat, ...all.slice(1)], () => 'local', 'chat-and-threads')
    expect(fromDone.map((entry) => entry.taskId)).toEqual(['open-under-done', 'open-child', 'open-grandchild'])
    expect(collectChatScopeTasks(doneChat, [doneChat], () => 'local', 'chat-only')).toEqual([])
  })

  it('covers only picked threads that are not done, counting the done ones it leaves out', () => {
    const picked = [task('a'), task('b', { doneAt: 3 }), task('c', { status: 'archived' }), task('d', { doneAt: 4 })]
    const { items, doneLeftOut } = coveredBulkSelection(picked, (entry) => entry)
    expect(items.map((entry) => entry.id)).toEqual(['a'])
    expect(doneLeftOut).toBe(2)
  })
})

describe('threads left on the login a chat was moved from', () => {
  const chat = chatTask('chat-1', { providers: ['claude-code'], accountId: 'work' })
  const waits = (id: string, extra: Partial<Task> = {}) =>
    task(id, {
      reportsTo: 'chat-1',
      providers: ['claude-code'],
      accountId: 'default',
      startSettings: { ...DEFAULT_AGENT_SETTINGS },
      ...extra,
    })
  const find = (threads: Task[], at = 5) =>
    threadsOnEarlierLogin(
      chat,
      { settings: { provider: 'claude-code', accountId: 'work' }, at },
      [chat, ...threads],
      () => 'local',
    )

  it('moves those waiting to start or refused before they began, each on its own model', () => {
    const on = { provider: 'claude-code' as const, model: 'sonnet', effort: null, accountId: 'default' }
    const held = waits('held', { startSettings: undefined, status: 'idle', startLimit: { on, until: 99 } })
    // One that already worked keeps its login; its own limit notice covers it.
    const worked = waits('worked', { startSettings: undefined, status: 'idle', waitingUntil: 99 })
    expect(find([waits('parked'), held, worked])).toEqual({
      on: expect.objectContaining({ provider: 'claude-code', accountId: 'default' }),
      to: expect.objectContaining({ provider: 'claude-code', accountId: 'work' }),
      items: [
        { taskId: 'parked', choice: expect.objectContaining({ accountId: 'work' }) },
        { taskId: 'held', choice: { ...on, accountId: 'work' } },
      ],
    })
  })

  it('leaves out threads at work, on that login already, on another provider, done, started later or not the chat’s', () => {
    expect(
      find([
        waits('running', { startSettings: undefined, status: 'running' }),
        waits('moved', { startSettings: { ...DEFAULT_AGENT_SETTINGS, accountId: 'work' } }),
        waits('codex', { startSettings: { ...DEFAULT_AGENT_SETTINGS, provider: 'codex' } }),
        waits('done', { doneAt: 3 }),
        waits('later', { createdAt: 6 }),
        waits('older-host', { accountId: undefined }),
        waits('unrelated', { reportsTo: undefined }),
      ]),
    ).toBeNull()
  })
})

describe('threads a limit holds with their chat', () => {
  it('are those on its login, apart by whether their agents have done anything', () => {
    const on = { provider: 'claude-code' as const, model: 'opus', effort: null, accountId: 'default' }
    const chat = chatTask('chat', { accountId: 'default' })
    const under = (id: string, extra: Partial<Task>) => task(id, { reportsTo: 'chat', ...extra })
    const all = [
      chat,
      under('unbegun', { startLimit: { on, until: 9 } }),
      under('begun', { heldAt: { on, until: 9 } }),
      under('other-login', { startLimit: { on: { ...on, accountId: 'work' }, until: 9 } }),
      under('other-provider', { heldAt: { on: { ...on, provider: 'codex' }, until: 9 } }),
      under('free', {}),
      under('done', { heldAt: { on, until: 9 }, doneAt: 4 }),
      task('unrelated', { heldAt: { on, until: 9 } }),
    ]
    expect(threadsHeldWith(chat, { provider: 'claude-code' }, all, () => 'local')).toEqual({
      unbegun: [{ taskId: 'unbegun', on }],
      begun: [{ taskId: 'begun', on }],
    })
  })
})

describe('bulk model change validation and preview', () => {
  const config: ProviderConfiguration = {
    'claude-code': {
      binary: '',
      enabled: true,
      defaultAccountEnabled: true,
      accounts: [
        { id: 'work', name: 'Work', enabled: true },
        { id: 'disabled-acc', name: 'Old', enabled: false },
      ],
    },
    codex: {
      binary: '',
      enabled: false,
      defaultAccountEnabled: true,
      accounts: [{ id: 'codex-team', name: 'Team', enabled: true }],
    },
  }
  const catalogs: ProviderCatalog[] = [
    {
      provider: 'claude-code',
      models: [
        {
          provider: 'claude-code',
          id: 'claude-sonnet',
          name: 'Sonnet',
          efforts: ['low', 'medium', 'high'],
          defaultEffort: 'medium',
          isDefault: true,
        },
      ],
    },
  ]

  it('rejects a login that belongs to another provider without silently substituting default', () => {
    const check = validateBulkAccountOnConfig(config, 'claude-code', 'codex-team')
    expect(check.ok).toBe(false)
    if (!check.ok) {
      expect(check.reason).toBe('account-mismatch')
      expect(check.message).toMatch(/Codex/)
    }
  })

  it('skips offline hosts, view-only hosts, disabled providers, disabled logins, unchanged items, and defers running items', () => {
    const choice: BulkModelChoice = {
      provider: 'claude-code',
      model: 'claude-sonnet',
      effort: 'high',
      accountId: 'work',
    }
    expect(
      previewBulkModelItem({
        hostOnline: false,
        viewOnly: false,
        archived: false,
        hasTarget: true,
        state: 'idle',
        choice,
      }).reason,
    ).toBe('host-offline')

    expect(
      previewBulkModelItem({
        hostOnline: true,
        viewOnly: true,
        archived: false,
        hasTarget: true,
        state: 'idle',
        choice,
      }).reason,
    ).toBe('view-only')

    expect(
      previewBulkModelItem({
        hostOnline: true,
        viewOnly: false,
        archived: false,
        hasTarget: true,
        state: 'idle',
        providerConfig: config,
        choice: { provider: 'codex', model: 'gpt-5', effort: 'medium' },
      }).reason,
    ).toBe('provider-disabled')

    expect(
      previewBulkModelItem({
        hostOnline: true,
        viewOnly: false,
        archived: false,
        hasTarget: true,
        state: 'idle',
        providerConfig: config,
        choice: { ...choice, accountId: 'disabled-acc' },
      }).reason,
    ).toBe('account-disabled')

    expect(
      previewBulkModelItem({
        hostOnline: true,
        viewOnly: false,
        archived: false,
        hasTarget: true,
        state: 'idle',
        providerConfig: config,
        catalogs,
        current: choice,
        choice,
      }).reason,
    ).toBe('unchanged')

    expect(
      previewBulkModelItem({
        hostOnline: true,
        viewOnly: false,
        archived: false,
        hasTarget: true,
        state: 'running',
        providerConfig: config,
        catalogs,
        current: { provider: 'claude-code', model: 'claude-sonnet', effort: 'low', accountId: 'default' },
        choice,
      }).status,
    ).toBe('defer')
  })

  it('preserves each thread’s access, autoFallback and autoResume when merging a bulk choice', () => {
    const current = {
      ...DEFAULT_AGENT_SETTINGS,
      access: 'edits' as const,
      autoFallback: false,
      autoResume: true,
      accountId: 'old',
    }
    const merged = mergeBulkModelChoice(current, {
      provider: 'codex',
      model: 'gpt-5',
      effort: 'high',
      accountId: 'team',
    })
    expect(merged).toEqual({
      provider: 'codex',
      model: 'gpt-5',
      effort: 'high',
      accountId: 'team',
      serviceTier: 'standard',
      access: 'edits',
      autoFallback: false,
      autoResume: true,
    })
    expect(bulkModelChoiceFromSettings(merged)).toEqual({
      provider: 'codex',
      model: 'gpt-5',
      effort: 'high',
      accountId: 'team',
      serviceTier: 'standard',
    })
  })
})

describe('multi-host execution, older host fallback, undo and viewer permissions', () => {
  it('groups items per host, skips offline/view-only hosts, falls back on older hosts, and builds per-item undo', async () => {
    const choice: BulkModelChoice = {
      provider: 'claude-code',
      model: 'claude-sonnet',
      effort: 'high',
      accountId: 'work',
    }
    const configureBulk = vi.fn(async (hostId: string) => {
      if (hostId === 'old-host') throw new Error('Unknown method agent.configureBulk')
      return {
        results: [
          {
            taskId: 't1',
            status: 'applied' as const,
            previous: { provider: 'codex' as const, model: 'gpt-5', effort: 'medium' as const },
            applied: choice,
          },
          {
            taskId: 't2',
            status: 'applied' as const,
            deferred: true,
            previous: {
              provider: 'claude-code' as const,
              model: 'claude-opus',
              effort: 'high' as const,
              accountId: 'default',
            },
            applied: choice,
          },
        ],
      }
    })
    const fallbackConfigure = vi.fn(
      async (_hostId: string, item: { taskId: string }): Promise<BulkModelItemResult> => ({
        taskId: item.taskId,
        status: 'applied',
        previous: { provider: 'claude-code', model: 'claude-haiku', effort: 'low' },
        applied: choice,
      }),
    )

    const results = await executeBulkModelChange(
      [
        { hostId: 'local', taskId: 't1', choice },
        { hostId: 'offline-host', taskId: 't-off', choice },
        { hostId: 'viewer-host', taskId: 't-view', choice },
        { hostId: 'old-host', taskId: 't-old', choice },
        { hostId: 'local', taskId: 't2', choice },
      ],
      {
        isOnline: (id) => id !== 'offline-host',
        isViewOnly: (id) => id === 'viewer-host',
        configureBulk,
        fallbackConfigure,
      },
    )

    expect(configureBulk).toHaveBeenCalledTimes(2)
    const localCall = configureBulk.mock.calls.find((call) => call[0] === 'local') as
      [string, { taskId: string }[]] | undefined
    expect(localCall?.[1].map((entry) => entry.taskId)).toEqual(['t1', 't2'])
    expect(fallbackConfigure).toHaveBeenCalledTimes(1)
    expect(results.map((r) => [r.taskId, r.hostId, r.status, r.deferred ?? false, r.reason])).toEqual([
      ['t1', 'local', 'applied', false, undefined],
      ['t-off', 'offline-host', 'skipped', false, 'host-offline'],
      ['t-view', 'viewer-host', 'skipped', false, 'view-only'],
      ['t-old', 'old-host', 'applied', false, undefined],
      ['t2', 'local', 'applied', true, undefined],
    ])
    expect(summarizeBulkModelResults(results)).toEqual({ applied: 3, deferred: 1, skipped: 2 })

    const undo = buildBulkUndoItems(results)
    expect(undo).toEqual([
      {
        hostId: 'local',
        taskId: 't1',
        choice: { accountId: 'default', provider: 'codex', model: 'gpt-5', effort: 'medium' },
      },
      {
        hostId: 'old-host',
        taskId: 't-old',
        choice: { accountId: 'default', provider: 'claude-code', model: 'claude-haiku', effort: 'low' },
      },
      {
        hostId: 'local',
        taskId: 't2',
        choice: { provider: 'claude-code', model: 'claude-opus', effort: 'high', accountId: 'default' },
      },
    ])
  })

  it('denies agent.configureBulk to viewer-role devices', () => {
    expect(viewerMayInvoke('agent.configureBulk')).toBe(false)
    expect(viewerMayInvoke('agent.configure')).toBe(false)
  })
})

describe('per-item targets', () => {
  const base = { ...DEFAULT_AGENT_SETTINGS, provider: 'claude-code' as const, model: 'opus', effort: 'high' as const }
  it("Set all fills only the listed rows, keeping each row's access and the other rows' own picks", () => {
    const own = { ...base, provider: 'codex' as const, model: 'gpt', accountId: 'work' }
    const targets = new Map([['b', own]])
    const next = fillBulkTargets(
      targets,
      [
        { key: 'a', base: { ...base, access: 'edits' as const } },
        { key: 'c', base },
      ],
      { provider: 'claude-code', model: 'sonnet', effort: 'low', accountId: 'personal' },
    )
    expect(next.get('a')).toMatchObject({ model: 'sonnet', effort: 'low', accountId: 'personal', access: 'edits' })
    expect(next.get('c')).toMatchObject({ model: 'sonnet', accountId: 'personal' })
    expect(next.get('b')).toBe(own)
    expect(targets.has('a')).toBe(false)
  })

  it('sends only ticked rows that change, counting no-change, deferred and skipped rows apart', () => {
    const plan = planBulkRows([
      { key: 'apply', ticked: true, preview: { status: 'apply' } },
      { key: 'running', ticked: true, preview: { status: 'defer' } },
      { key: 'same', ticked: true, preview: { status: 'skip', reason: 'unchanged' } },
      { key: 'other-login', ticked: true, preview: { status: 'skip', reason: 'account-mismatch' } },
      { key: 'unticked', ticked: false, preview: { status: 'apply' } },
      { key: 'unticked-offline', ticked: false, preview: { status: 'skip', reason: 'host-offline' } },
    ])
    expect(plan.send).toEqual(['apply', 'running'])
    expect(plan.counts).toEqual({ applied: 2, deferred: 1, unchanged: 1, skipped: 1 })
  })
})

describe('the threads a chat has waiting at a limit', () => {
  const on = { provider: 'claude-code' as const, model: 'opus', effort: null, accountId: 'default' }
  const chat = chatTask('chat', { accountId: 'default' })
  const under = (id: string, extra: Partial<Task>) => task(id, { reportsTo: 'chat', ...extra })
  const all = [
    chat,
    under('a', { startLimit: { on, until: 9, noFallback: 'limited' } }),
    under('b', { heldAt: { on: { ...on, provider: 'codex' }, until: 7, noFallback: 'limited' } }),
    under('free', {}),
  ]
  const find = (tasks: Task[], held?: typeof on) => waitingThreads(chat, tasks, () => 'local', undefined, held)

  it('are found together, with the reason they share', () => {
    const waiting = find(all)!
    expect(waiting.unbegun.map((each) => each.id)).toEqual(['a'])
    expect(waiting.begun.map((each) => each.id)).toEqual(['b'])
    expect(waiting).toMatchObject({ until: [9, 7], noFallback: 'limited' })
    expect(find([...all, under('c', { startLimit: { on, until: 9, noFallback: 'off' } })])).not.toHaveProperty(
      'noFallback',
    )
  })

  it('leave out those the chat’s own move takes along, and are none once there is room', () => {
    expect(find(all, on)!.until).toEqual([7])
    expect(find([chat, under('free', {})])).toBeNull()
  })
})

it('keeps a thread that answers someone who may only ask on its provider', () => {
  const input = { hostOnline: true, viewOnly: false, archived: false, hasTarget: true, asks: true }
  const current = { provider: 'claude-code' as const, model: 'a', effort: null, serviceTier: 'standard' as const }
  const to = (provider: 'claude-code' | 'codex') =>
    previewBulkModelItem({ ...input, current, choice: { ...current, provider, model: 'b' } })
  expect(to('codex')).toMatchObject({ status: 'skip', reason: 'asks-only' })
  expect(to('claude-code').status).toBe('apply')
  expect(classifyBulkConfigureError(new Error(ASKER_STAYS), 'codex').reason).toBe('asks-only')
})
