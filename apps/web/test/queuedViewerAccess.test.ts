import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  reorder: (_event: unknown) => {},
  invoke: vi.fn(),
}))
vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'a', invoke: state.invoke }) }))
vi.mock('../src/composer/outbox', () => ({ outbox: () => ({ remove: vi.fn(), retry: vi.fn() }) }))
vi.mock('../src/composer/Attachments', () => ({
  AttachmentGlimpse: ({ files }: { files: unknown[] }) => createElement('span', null, `+${files.length - 1}`),
}))
vi.mock('@dnd-kit/core', () => ({
  DndContext: ({ children, onDragEnd }: { children: ReactNode; onDragEnd: (event: unknown) => void }) => {
    state.reorder = onDragEnd
    return createElement('div', null, children)
  },
  useSensors: () => [],
  useSensor: () => null,
  PointerSensor: {},
  KeyboardSensor: {},
  closestCenter: () => {},
}))
vi.mock('@dnd-kit/sortable', () => ({
  SortableContext: ({ children }: { children: ReactNode }) => children,
  useSortable: () => ({ attributes: {}, listeners: {}, setNodeRef() {}, setActivatorNodeRef() {}, transform: null }),
  verticalListSortingStrategy: {},
  sortableKeyboardCoordinates: {},
  arrayMove: () => ['b', 'a'],
}))
const { QueuedMessages, queuedModeLabel } = await import('../src/views/agent/components/QueuedMessages')
const render = (readOnly: boolean, editingId: string | null = null, onSendAll?: () => void, turn: object = {}) =>
  renderToStaticMarkup(
    createElement(QueuedMessages, {
      sessionId: 's',
      queued: [
        { id: 'a', text: 'First message', mode: 'queue' },
        { id: 'b', text: 'Second message', mode: 'queue' },
      ],
      pending: [],
      onRemoved: () => {},
      hostName: 'Host',
      hostOffline: false,
      busyAgent: false,
      supportsSteering: true,
      configuring: false,
      readOnly,
      act: async (work) => {
        await work()
      },
      onSend: vi.fn(),
      ...(onSendAll ? { onSendAll } : {}),
      waitingRow: () => null,
      onEditPending: vi.fn(),
      editingId,
      onEdit: vi.fn(),
      ...turn,
    }),
  )
// Named by its own words rather than a label.
const sendNowButtons = /<button[^>]*>(?:(?!<\/button>).)*Send now<\/span><\/button>/g
beforeEach(() => {
  state.invoke.mockClear()
})

it('preserves the host queue while disabling send, edit, remove, resume and drag for a viewer', () => {
  const html = render(true)
  expect(html).toContain('First message')
  expect(html).toContain('Second message')
  for (const [label, pattern] of [
    ['Send now', sendNowButtons],
    ['Edit message', /<button[^>]*aria-label="Edit message"[^>]*>/g],
    ['Drop this waiting message', /<button[^>]*aria-label="Drop this waiting message"[^>]*>/g],
  ] as const) {
    const buttons = [...html.matchAll(pattern)]
    expect(buttons, label).toHaveLength(2)
    expect(buttons.every(([button]) => button.includes('disabled=""'))).toBe(true)
  }
  expect(html).not.toContain('aria-label="Drag to reorder"')
  state.reorder({ active: { id: 'a' }, over: { id: 'b' } })
  expect(state.invoke).not.toHaveBeenCalled()
})

it('restores the host queue controls for an owner', () => {
  const html = render(false)
  expect(html).toContain('aria-label="Drag to reorder"')
  expect([...html.matchAll(sendNowButtons)].some(([button]) => button.includes('disabled=""'))).toBe(false)
  state.reorder({ active: { id: 'a' }, over: { id: 'b' } })
  expect(state.invoke).toHaveBeenCalledWith('agent.reorderQueued', 's', ['b', 'a'])
})

it('has one Send all above the rows, and none for a viewer', () => {
  expect(render(false, null, () => {}).match(/Send all<\/button>/g)).toHaveLength(1)
  expect(render(false)).not.toContain('Send all')
  expect(render(true, null, () => {})).not.toContain('Send all')
})

it('steers all while an agent that takes messages mid-turn works, with Send all now in the menu beside it', () => {
  const all = (turn: object) => render(false, null, () => {}, { busyAgent: true, ...turn })
  expect(all({ steers: true })).toContain('Steer all</button>')
  expect(all({ steers: true })).toContain('aria-label="More ways to send"')
  for (const steers of [false, undefined]) {
    expect(all({ steers })).toContain('Send all now</button>')
    expect(all({ steers })).not.toContain('More ways to send')
  }
  expect(all({ steers: true, paused: true })).toContain('Send all</button>')
})

it('marks the message open in the message box and keeps it from being sent or edited twice', () => {
  const html = render(false, 'a')
  expect(html.match(/Open in the message box/g)).toHaveLength(1)
  for (const pattern of [sendNowButtons, /<button[^>]*aria-label="Edit message"[^>]*>/g])
    expect([...html.matchAll(pattern)].map(([button]) => button.includes('disabled=""'))).toEqual([true, false])
})

it('keeps a queued message in the stack, and a leaving row out of reordering', () => {
  const html = renderToStaticMarkup(
    createElement(QueuedMessages, {
      sessionId: 's',
      queued: [
        { id: 'b', text: 'Then run tests', mode: 'queue' },
        { id: 'c', text: 'Already delivered', mode: 'queue' },
      ],
      leaving: new Set(['c']),
      onRemoved: () => {},
      pending: [],
      hostName: 'Host',
      hostOffline: false,
      busyAgent: true,
      supportsSteering: true,
      configuring: false,
      act: async (work) => {
        await work()
      },
      onSend: vi.fn(),
      waitingRow: () => null,
      onEditPending: vi.fn(),
      editingId: null,
      onEdit: vi.fn(),
    }),
  )
  expect(html).toContain('Then run tests')
  expect(html).toMatch(/class="queued-mode[^"]*"[^>]*>Send when done</)
  // Both ways not to wait are named, and each says what it does.
  expect(html).toMatch(/title="Send after active tools finish"><button[^>]*>.*?Steer<\/span><\/button>/)
  expect(html).toMatch(
    /title="Send it now, without waiting for the running tool"><button[^>]*>.*?Send now<\/span><\/button>/,
  )
  state.reorder({ active: { id: 'b' }, over: { id: 'c' } })
  expect(state.invoke).not.toHaveBeenCalled()
})

it('draws a waiting message on one line, with one file glimpsed and the rest counted', () => {
  const file = (name: string, mimeType: string) => ({ id: name, name, mimeType, size: 1, path: name })
  const html = renderToStaticMarkup(
    createElement(QueuedMessages, {
      sessionId: 's',
      queued: [
        {
          id: 'a',
          text: 'First line\n\nsecond   line',
          mode: 'queue',
          attachments: [file('notes.txt', 'text/plain'), file('shot.png', 'image/png'), file('log.txt', 'text/plain')],
        },
      ],
      pending: [],
      onRemoved: () => {},
      hostName: 'Host',
      hostOffline: false,
      busyAgent: true,
      supportsSteering: true,
      configuring: false,
      act: async (work) => {
        await work()
      },
      onSend: vi.fn(),
      waitingRow: () => null,
      onEditPending: vi.fn(),
      editingId: null,
      onEdit: vi.fn(),
    }),
  )
  expect(html).toContain('>First line second line</span>')
  // The whole message stays readable on hover.
  expect(html).toContain('title="First line\n\nsecond   line"')
  expect(html).toContain('<span>+2</span>')
})

it('says a finished thread’s report held back for the others is not simply waiting for a turn to end', () => {
  const report = { id: 'r', text: 'Done', mode: 'queue' as const, joins: true as const, brief: 'Tests: finished' }
  expect(queuedModeLabel(report, false)).toMatchObject({ label: 'Goes with other reports' })
  expect(queuedModeLabel(report, true)).toEqual({ label: 'Goes with the next message' })
  expect(queuedModeLabel({ id: 'm', text: 'Hi', mode: 'queue' }, false)).toEqual({ label: 'Send when done' })
})
