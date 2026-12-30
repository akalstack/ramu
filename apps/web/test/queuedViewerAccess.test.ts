import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  reorder: (_event: unknown) => {},
  invoke: vi.fn(),
}))
vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'a', invoke: state.invoke }) }))
vi.mock('../src/composer/outbox', async (original) => ({
  ...(await original<typeof import('../src/composer/outbox')>()),
  outbox: () => ({ remove: vi.fn(), retry: vi.fn() }),
}))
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
const { QueuedMessages, queuedRowState } = await import('../src/views/agent/components/QueuedMessages')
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
const buttonsOf = (html: string) => [...html.matchAll(/<button[^>]*aria-label="([^"]*)"/g)].map((match) => match[1]!)
const head = (html: string) => /<div class="queued-head.*?(?=<div class="queued-message)/.exec(html)![0]
beforeEach(() => {
  state.invoke.mockClear()
})

it('preserves the host queue while leaving out send, edit, remove, resume and drag for a viewer', () => {
  const html = render(true)
  expect(html).toContain('First message')
  expect(html).toContain('Second message')
  for (const label of ['Send now', 'Steer', 'Edit message', 'Drop this waiting message', 'Drag to reorder'])
    expect(buttonsOf(html), label).not.toContain(label)
  // The header still says when they go, or that they are paused, without the button that changes it.
  const paused = render(true, null, undefined, { paused: true })
  expect(head(paused)).toContain('Paused')
  expect(paused).not.toContain('Resume</button>')
  state.reorder({ active: { id: 'a' }, over: { id: 'b' } })
  expect(state.invoke).not.toHaveBeenCalled()
})

it('restores the host queue controls for an owner', () => {
  const html = render(false)
  expect(html).toContain('aria-label="Drag to reorder"')
  expect(buttonsOf(html).filter((label) => label === 'Send now')).toHaveLength(2)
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
  for (const label of ['Send now', 'Edit message'])
    expect(buttonsOf(html).filter((own) => own === label)).toHaveLength(1)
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
  // Said once above the rows, with what it means in the tooltip; no row repeats it.
  expect(html.match(/Send when done/g)).toHaveLength(1)
  expect(head(html)).toMatch(
    /title="These go out by themselves, in order, when the current turn ends\."[^>]*>Send when/,
  )
  expect(html).not.toMatch(/class="queued-mode/)
  // Both ways not to wait are named, and each says what it does.
  expect(html).toMatch(/aria-label="Steer" title="Steer: Send after active tools finish"/)
  expect(html).toMatch(/aria-label="Send now" title="Send it now, without waiting for the running tool"/)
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
  expect(queuedRowState(report, false)).toMatchObject({ label: 'Goes with other reports' })
  expect(queuedRowState(report, true)).toEqual({ label: 'Goes with the next message' })
  expect(queuedRowState({ id: 'm', text: 'Hi', mode: 'queue' }, false)).toBeNull()
})

it('says Paused with Resume above the rows, which resumes them on the host', () => {
  const html = render(false, null, undefined, { paused: true, stopped: true })
  expect(head(html)).toMatch(/title="You stopped this thread\. These messages wait[^"]*"[^>]*>Paused</)
  expect(head(html)).toContain('Resume</button>')
  expect(html).not.toContain('Send when done')
  expect(render(false)).not.toContain('Resume')
})

it('leaves out what a row cannot do, and names a sender only when the words do not', () => {
  const thread = (id: string, detail: string) => ({
    id,
    text: 'Framed for the agent',
    mode: 'queue' as const,
    from: { kind: 'thread-message' as const, taskId: 't', title: 'Docs site', detail },
  })
  const draw = (queued: object[], turn: object = {}) => render(false, null, undefined, { queued, ...turn })
  const other = draw([thread('a', 'The build is ready')])
  expect(other).toMatch(/queued-sender[^>]*>Docs site: <\/span>The build is ready/)
  // One message: the same layout, with nothing to reorder, and no pencil on words written for the agent.
  expect(buttonsOf(other).filter((label) => label !== 'Queued messages')).toEqual([
    'Send now',
    'Drop this waiting message',
  ])
  expect(draw([thread('a', 'Docs site is ready')])).not.toContain('queued-sender')
  // An agent that takes nothing mid-turn has no Steer; one that waits for its branch says so on its row.
  const waits = draw(
    [{ id: 'w', text: 'Fix the check', mode: 'queue', waits: { reason: 'changes', branch: 'fix', on: 'main' } }],
    { busyAgent: true, supportsSteering: false },
  )
  expect(buttonsOf(waits)).not.toContain('Steer')
  expect(buttonsOf(waits)).not.toContain('Send now')
  expect(waits).toMatch(/queued-mode[^>]*>Changes not committed</)
})

it('says a dropped message is tried again while it is, and marks it failed only when it needs the person', () => {
  const item = {
    id: 'o',
    text: 'Later',
    attachments: [],
    state: 'failed',
    error: 'Connection lost before the host answered',
  }
  const again = render(false, null, undefined, { queued: [], pending: [item] })
  expect(again).toMatch(/queued-mode[^>]*>Trying again/)
  expect(again).toContain('aria-label="Retry"')
  expect(again).not.toContain('text-bad')
  for (const stuck of [
    { ...item, resent: 2 },
    { ...item, error: 'This thread is archived.' },
  ])
    expect(render(false, null, undefined, { queued: [], pending: [stuck] })).toContain('text-bad')
})

it('says what messages kept on this device wait for, and on the row only beside those of the host', () => {
  const item = { id: 'o', text: 'Later', attachments: [], state: 'waiting' }
  const alone = render(false, null, undefined, { queued: [], pending: [item], hostOffline: true })
  expect(alone).toMatch(/queued-head.*Sends when \{0\} is back/)
  expect(alone).not.toMatch(/class="queued-mode/)
  const beside = render(false, null, undefined, { pending: [item], hostOffline: true })
  expect(beside).toMatch(/queued-mode[^>]*>Sends when \{0\} is back/)
})
