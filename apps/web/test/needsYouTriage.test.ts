import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values: Record<string, string | number> = {}) =>
    text.replace(/\{(\w+)\}/g, (_all, key) => String(values[key])),
}))

vi.mock('../src/workspace/computers', () => ({ StatusDot: () => null, statusText: () => '' }))
vi.mock('../src/Menu', () => ({ timeAgo: () => '1m' }))
vi.mock('../src/lib/errors', () => ({ errorText: (error: unknown) => String(error) }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: () => {} }))
vi.mock('../src/composer/useViewOnly', () => ({ useViewOnly: () => false }))
vi.mock('../src/workspace/HostProvider', () => ({
  HostProvider: ({ children }: { children: unknown }) => children,
}))
vi.mock('../src/workspace/HostSelection', () => ({ useHostSelection: () => ({ select: () => {} }) }))
vi.mock('../src/ipc', () => ({ invokeOn: async () => {} }))
vi.mock('../src/needs-you/PendingInput', () => ({ PaneApproval: () => null }))
vi.mock('../src/needs-you/HeldThreads', () => ({ HeldThreads: () => null }))
vi.mock('../src/needs-you/LearningReviews', () => ({ LearningReviewDetail: () => null }))
vi.mock('../src/needs-you/StrandedThreads', () => ({ StrandedThreads: () => null }))
vi.mock('../src/needs-you/Reminders', () => ({ Reminders: () => null }))

const triageState = {
  rows: [] as unknown[],
}
vi.mock('../src/needs-you/useNeedsYouItems', () => ({
  useNeedsYouItems: () => ({
    computers: { computers: [{ id: 'local', name: 'This host', status: 'connected' }] },
    hosts: [{ id: 'local', data: { agents: [] } }],
    rows: triageState.rows,
    held: [],
    stranded: [],
    reminders: [],
    model: { learningReviews: [] },
  }),
}))
vi.mock('../src/needs-you/Brief', () => ({
  BriefDetail: () => null,
  useBriefRows: () => ({
    lastSeen: [],
    content: () => ({ title: 'This host is almost out of disk space', detail: '15 GB free of 228 GB' }),
    where: () => 'repo',
    mark: () => 'repo icon',
    keyOf: (row: { kind: string }) => row.kind,
  }),
}))

const { ApprovalCard } = await import('../src/components/approval-card')
const { BRIEF_TONE_TEXT, NeedsYouDetail, NeedsYouMark, NeedsYouRow } = await import('../src/needs-you/NeedsYouParts')
const { ItemPane } = await import('../src/needs-you/NeedsYouPage')
const { useTriageItems } = await import('../src/needs-you/triageItems')

describe('Needs you triage', () => {
  it('labels an approval with the keys the inbox binds, and none on Always', () => {
    const html = renderToStaticMarkup(
      createElement(ApprovalCard, {
        question: 'Run a migration?',
        onAllow: () => {},
        onAlways: () => {},
        onDeny: () => {},
        keys: { allow: 'a', always: null, deny: 'd' },
      }),
    )
    const keys = [...html.matchAll(/<kbd[^>]*>([^<]*)<\/kbd>/g)].map((match) => match[1])
    expect(keys).toEqual(['A', 'D'])
    expect(html).toContain('Always in this thread')
  })

  it('keeps the thread card’s own keys by default', () => {
    const html = renderToStaticMarkup(
      createElement(ApprovalCard, { question: 'Run?', onAllow: () => {}, onAlways: () => {}, onDeny: () => {} }),
    )
    // Enter is drawn as an icon, so its key holds an svg rather than text.
    const keys = [...html.matchAll(/<kbd[^>]*>(.*?)<\/kbd>/g)].map((match) => match[1])
    expect(keys.slice(1)).toEqual(['A', 'esc'])
    expect(keys[0]).toMatch(/^<svg/)
  })

  it('draws a row in the detail pane as its step: details and actions, no title or mark', () => {
    const row = createElement(NeedsYouRow, {
      mark: createElement('i', { 'data-mark': '' }),
      title: 'Fix login',
      meta: 'Uncommitted changes',
      actions: createElement('button', null, 'Keep'),
    })
    const detail = renderToStaticMarkup(createElement(NeedsYouDetail.Provider, { value: true }, row))
    expect(detail).toContain('data-triage-step')
    expect(detail).toContain('Uncommitted changes')
    expect(detail).toContain('Keep')
    expect(detail).not.toContain('Fix login')
    expect(detail).not.toContain('data-mark')
    expect(renderToStaticMarkup(row)).toContain('Fix login')
  })

  it('marks what waits on you in the primary accent and keeps its text muted, never the warning yellow', () => {
    const mark = renderToStaticMarkup(createElement(NeedsYouMark, { tone: 'warn', children: 'x' }))
    expect(mark).toContain('--accent-wash')
    expect(mark).not.toContain('need')
    expect(BRIEF_TONE_TEXT.warn).toBe('text-muted-foreground')
  })

  it('omits Open thread for host-level low-disk items and keeps it for thread items', () => {
    triageState.rows = [
      {
        kind: 'low-disk',
        disk: {
          computerId: 'local',
          low: { freeBytes: 15e9, totalBytes: 228e9, safeBytes: 0, critical: false },
        },
      },
      {
        kind: 'low-memory',
        memory: {
          computerId: 'local',
          low: { usedBytes: 15e9, totalBytes: 16e9, freeBytes: 1e9, idleThreads: [] },
        },
      },
      {
        kind: 'overloaded',
        busy: {
          computerId: 'local',
          overload: { kind: 'other', cpuPercent: 95 },
          title: '',
        },
      },
      {
        kind: 'failure',
        chat: { computerId: 'local', taskId: 'task-1', status: 'failed', lastActiveAt: 1 },
      },
    ]
    const items = useTriageItems().groups.flatMap((group) => group.items)
    const byId = new Map(items.map((item) => [item.id, item]))
    expect(byId.get('row:low-disk')?.open).toBeUndefined()
    expect(byId.get('row:low-memory')?.open).toBeUndefined()
    expect(byId.get('row:overloaded')?.open).toBeUndefined()
    expect(typeof byId.get('row:failure')?.open).toBe('function')
    // A thread leads with its repository and says how it stands at its end; a host's row leads with what it reports.
    expect(byId.get('row:failure')).toMatchObject({ lead: 'repo icon', state: expect.anything() })
    expect(byId.get('row:low-disk')?.state).toBeUndefined()

    const diskPane = renderToStaticMarkup(
      createElement(ItemPane, {
        viewOnly: false,
        item: {
          ...byId.get('row:low-disk')!,
          detail: createElement(NeedsYouRow, {
            title: 'This host is almost out of disk space',
            meta: '15 GB free of 228 GB',
            actions: createElement('button', null, 'Free up space'),
          }),
        },
      }),
    )
    expect(diskPane).toContain('Free up space')
    expect(diskPane).not.toContain('Open thread')

    const threadPane = renderToStaticMarkup(
      createElement(ItemPane, {
        viewOnly: false,
        item: byId.get('row:failure')!,
      }),
    )
    expect(threadPane).toContain('Open thread')
  })
})
