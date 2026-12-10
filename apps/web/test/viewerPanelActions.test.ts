import { isValidElement, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AgentTask, Aside } from '@ramu/shared/types'

const state = vi.hoisted(() => ({
  index: 0,
  values: [] as unknown[],
  invoke: vi.fn(),
  runEffects: false,
  effects: [] as (() => unknown)[],
  saved: new Map<string, string>(),
  notifyError: vi.fn(),
  offline: false,
}))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useEffect(run: () => unknown) {
    if (state.runEffects) state.effects.push(run)
  },
  useMemo: (compute: () => unknown) => compute(),
  // Drawn outside a render, so a context reads its default value.
  useContext: (context: { _currentValue?: unknown }) => context._currentValue,
  useCallback: (run: unknown) => run,
  useRef: () => ({ current: null }),
  useState: (initial: unknown) => {
    const index = state.index++
    if (!(index in state.values)) state.values[index] = typeof initial === 'function' ? initial() : initial
    return [
      state.values[index],
      (next: unknown) => {
        state.values[index] = typeof next === 'function' ? next(state.values[index]) : next
      },
    ]
  },
}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, args: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(args[key] ?? '')),
}))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ invoke: state.invoke, id: 'host' }),
  useHostConnection: () => ({ offline: state.offline }),
}))
vi.mock('../src/hostStorage', () => {
  const store = {
    getItem: (key: string) => state.saved.get(key) ?? null,
    setItem: (key: string, value: string) => void state.saved.set(key, value),
    removeItem: (key: string) => void state.saved.delete(key),
    key: (index: number) => [...state.saved.keys()][index] ?? null,
    get length() {
      return state.saved.size
    },
  }
  return { ownHostStore: () => store, storeForHost: () => store }
})
vi.mock('../src/chat/Notifications', () => ({ notifyError: state.notifyError }))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: (error: Error) => error.message }))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => ({ dirty: {} }) }))
vi.mock('../src/views/agent/hooks/useElapsed', () => ({ useElapsed: () => null }))
vi.mock('../src/views/agent/components/ThinkingRow', () => ({ ThinkingRow: () => null }))
vi.mock('../src/views/agent/components/CopyButton', () => ({ CopyButton: () => null }))
vi.mock('../src/views/agent/components/AssistantText', () => ({ AssistantText: () => null }))
vi.mock('../src/views/agent/components/UserMessage', () => ({ UserBubble: () => null }))
vi.mock('../src/views/agent/components/ToolGroup', () => ({ ToolGroup: () => null }))
vi.mock('../src/views/agent/components/TurnDiff', () => ({ TurnDiff: () => null }))
vi.mock('../src/views/agent/components/TranscriptTurn', () => ({ TranscriptTurn: () => null }))
vi.mock('../src/chat/AgentContentView', () => ({ AgentContentView: () => null }))
vi.mock('../src/chat/MarkdownText', () => ({ MarkdownText: () => null }))
vi.mock('../src/models/ModelSets', () => ({
  modelDisplayName: (name: string) => name,
  useModelSets: () => ({ catalogs: [], preferences: null }),
}))
vi.mock('../src/composer/Composer', () => ({ Composer: () => null }))
vi.mock('../src/models/ModelBar', () => ({ ModelBar: () => null }))
vi.mock('../src/composer/ComposerInput', () => ({ focusComposer() {} }))
vi.mock('../src/ipc', () => ({ invoke: state.invoke }))
vi.mock('../src/settings/AppSettings', () => ({ useAppSettings: () => ({ preferences: { asideModel: null } }) }))
vi.mock('../src/models/AccountPicker', () => ({ useLoginChoices: () => null }))
vi.mock('../src/chat/AgentControls', () => ({ providerName: (name: string) => name }))
vi.mock('../src/components/app-toaster', () => ({ notify: { add: vi.fn() } }))
const { AgentTaskPanel } = await import('../src/views/agent/components/AgentTaskPanel')
const { AsidePanel } = await import('../src/views/agent/components/AsidePanel')
const { EditFromHereDialog } = await import('../src/views/agent/components/EditFromHereDialog')
const { taskMeta } = await import('../src/views/agent/components/TaskStatus')
const { AgentsSection } = await import('../src/views/agent/components/AgentsSection')
function nodes(tree: ReactNode): Record<string, unknown>[] {
  if (Array.isArray(tree)) return tree.flatMap(nodes)
  if (!isValidElement<{ children?: ReactNode }>(tree)) return []
  return [tree.props as Record<string, unknown>, ...nodes(tree.props.children)]
}
const find = (tree: ReactNode, label: string) => nodes(tree).find((props) => props['aria-label'] === label)!
/** An agent's message box: the thread's composer, which sends through `onSubmit`. */
const box = (tree: ReactNode) => nodes(tree).find((props) => props.submitLabel === 'Send to agent')!
/** The aside's message box: the thread's composer, which sends through `onSubmit`. */
const asideBox = (tree: ReactNode) => nodes(tree).find((props) => props.submitLabel === 'Ask aside')!
beforeEach(() => {
  state.index = 0
  state.values = []
  state.runEffects = false
  state.effects = []
  state.saved.clear()
  state.notifyError.mockReset()
  state.offline = false
  state.invoke.mockReset()
  state.invoke.mockResolvedValue({})
})

it('retains a helper draft across role changes and blocks form and keyboard submission for viewers', async () => {
  const task: AgentTask = { agentId: 'a', name: 'Helper', status: 'running', canStop: true, canMessage: true }
  const onMessage = vi.fn()
  const RenderPanel = (readOnly: boolean) => {
    state.index = 0
    return AgentTaskPanel({
      sessionId: 's',
      tasks: [task],
      openId: 'a',
      events: [],
      results: new Map(),
      cwd: '',
      live: true,
      onSelect: vi.fn(),
      onClose: vi.fn(),
      onStop: vi.fn(),
      onMessage,
      readOnly,
    })
  }
  ;(box(RenderPanel(false)).onChange as (value: string) => void)('Keep this draft')
  const viewer = RenderPanel(true)
  expect(box(viewer).value).toBe('Keep this draft')
  expect(box(viewer).disabled).toBe(true)
  // Sending, by button or Enter, goes through onSubmit; a viewer's send does nothing.
  ;(box(viewer).onSubmit as (context: unknown[]) => void)([])
  await Promise.resolve()
  expect(onMessage).not.toHaveBeenCalled()
  expect(box(RenderPanel(false)).value).toBe('Keep this draft')
})

it('keeps aside drafts and existing answers readable without sending or deleting for viewers', async () => {
  const aside = {
    id: 'aside',
    quote: 'Quoted context',
    quoteFrom: 'assistant',
    messages: [{ id: 'm', role: 'assistant', text: 'An existing answer', at: 1 }],
  } as Aside
  const RenderAside = (readOnly: boolean) => {
    state.index = 0
    return AsidePanel({
      sessionId: 's',
      asides: [aside],
      open: { quote: '', from: 'assistant' },
      onClose: vi.fn(),
      onQuote: vi.fn(),
      onPromote: vi.fn(),
      readOnly,
    })
  }
  ;(asideBox(RenderAside(false)).onChange as (value: string) => void)('My follow-up')
  const viewer = RenderAside(true)
  expect(asideBox(viewer).value).toBe('My follow-up')
  expect(
    nodes(viewer).some((props) => (props.event as { text?: string } | undefined)?.text === 'An existing answer'),
  ).toBe(true)
  expect(asideBox(viewer).disabled).toBe(true)
  expect(find(viewer, 'Delete aside').disabled).toBe(true)
  ;(find(viewer, 'Delete aside').onClick as () => void)()
  await (asideBox(viewer).onSubmit as () => Promise<void>)()
  expect(state.invoke).not.toHaveBeenCalled()
  expect(asideBox(RenderAside(false)).value).toBe('My follow-up')
})

it('asks an aside with the model chosen in the thread, so it is answered by that model', async () => {
  const settings = { provider: 'claude-code', model: 'fable' } as never
  const RenderAside = () => {
    state.index = 0
    return AsidePanel({
      sessionId: 's',
      asides: [],
      open: { quote: 'Quoted', from: 'assistant' },
      settings,
      onClose: vi.fn(),
      onQuote: vi.fn(),
      onPromote: vi.fn(),
    })
  }
  ;(asideBox(RenderAside()).onChange as (value: string) => void)('Why this way?')
  await (asideBox(RenderAside()).onSubmit as () => Promise<void>)()
  // The aside's own choices (none here) travel after the thread's model.
  expect(state.invoke).toHaveBeenCalledWith(
    'aside.ask',
    's',
    null,
    'Quoted',
    'assistant',
    'Why this way?',
    settings,
    {},
  )
})

it('answers an aside on the model and login picked with the thread’s own picker, which starts on the thread’s', async () => {
  const settings = { provider: 'claude-code', model: 'fable', effort: 'high', accountId: 'work' } as never
  const RenderAside = () => {
    state.index = 0
    return AsidePanel({
      sessionId: 's',
      asides: [],
      open: { quote: 'Quoted', from: 'assistant' },
      settings,
      onClose: vi.fn(),
      onQuote: vi.fn(),
      onPromote: vi.fn(),
    })
  }
  const picker = () => (asideBox(RenderAside()).controls as { props: Record<string, unknown> }).props
  // Until something is picked, the picker shows what the thread runs on, its login included.
  expect(picker().settings).toEqual(settings)
  ;(picker().onChange as (next: unknown) => void)({
    provider: 'codex',
    model: 'gpt',
    effort: 'low',
    accountId: 'personal',
  })
  expect(picker().settings).toMatchObject({ provider: 'codex', accountId: 'personal' })
  ;(asideBox(RenderAside()).onChange as (value: string) => void)('Why this way?')
  await (asideBox(RenderAside()).onSubmit as () => Promise<void>)()
  expect(state.invoke).toHaveBeenLastCalledWith(
    'aside.ask',
    's',
    null,
    'Quoted',
    'assistant',
    'Why this way?',
    settings,
    {
      model: { provider: 'codex', model: 'gpt', effort: 'low', accountId: 'personal' },
    },
  )
})

it('does not fetch a revert plan or rewind when a viewer reaches an already-open edit dialog', async () => {
  state.runEffects = true
  const tree = EditFromHereDialog({
    edit: { seq: 1, text: 'Original message', files: [] },
    sessionId: 's',
    live: true,
    offlineHost: undefined,
    onCancel: vi.fn(),
    onRewound: vi.fn(),
    readOnly: true,
  })
  state.effects.splice(0).forEach((effect) => effect())
  const rewind = nodes(tree).find((props) => props.autoFocus === true)!
  expect(rewind.disabled).toBe(true)
  ;(rewind.onClick as () => void)()
  await Promise.resolve()
  expect(state.invoke).not.toHaveBeenCalled()
})

it.each([
  ['keeps files unless the box is ticked', false],
  ['undoes the agent’s file changes when the box is ticked', true],
])('changing a message %s', async (_name, tick) => {
  state.runEffects = true
  vi.stubGlobal('window', { dispatchEvent: vi.fn() })
  const preview = { token: 'tok', files: [{ fileId: 'f1', status: 'ready' }] }
  state.invoke.mockImplementation(async (method: string) =>
    method === 'reviews.chatUndoPreview' ? preview : undefined,
  )
  const onRewound = vi.fn()
  const draw = () => {
    state.index = 0
    return EditFromHereDialog({
      edit: { seq: 3, text: 'Original message', files: [] },
      sessionId: 's',
      live: false,
      offlineHost: undefined,
      onCancel: vi.fn(),
      onRewound,
    })
  }
  draw()
  for (const effect of state.effects.splice(0)) effect()
  await Promise.resolve()
  await Promise.resolve()
  if (tick) {
    const box = nodes(draw()).find((props) => typeof props.onCheckedChange === 'function')!
    ;(box.onCheckedChange as (checked: boolean) => void)(true)
  }
  const change = nodes(draw()).find((props) => props.autoFocus === true)!
  ;(change.onClick as () => void)()
  await vi.waitFor(() => expect(onRewound).toHaveBeenCalledWith('Original message', []))
  const methods = state.invoke.mock.calls.map(([method]) => method)
  expect(methods.includes('reviews.chatUndoApply')).toBe(tick)
  expect(methods).toContain('agent.rewind')
})

it('draws a sub-agent as one of the thread’s turns: its brief as the message, its report as the answer', () => {
  const task: AgentTask = {
    agentId: 'a',
    name: 'Helper',
    status: 'completed',
    prompt: 'Check the tests',
    summary: 'All green',
    canStop: false,
    canMessage: false,
  }
  state.index = 0
  const tree = AgentTaskPanel({
    sessionId: 's',
    tasks: [task],
    openId: 'a',
    events: [],
    results: new Map(),
    cwd: '',
    live: true,
    onSelect: vi.fn(),
    onClose: vi.fn(),
    onStop: vi.fn(),
    onMessage: vi.fn(),
  })
  const list = nodes(tree).find((props) => props.layout === 'panel')!
  const rows = list.rows as { key: string; render: () => { props: Record<string, unknown> } }[]
  expect(rows.map((row) => row.key)).toEqual(['turn:0'])
  const turn = rows[0]!.render().props.turn as { user: { event: { text: string } }; items: { event: unknown }[] }
  expect(turn.user.event.text).toBe('Check the tests')
  expect(turn.items.map((block) => block.event)).toMatchObject([
    { kind: 'text', text: 'All green' },
    { kind: 'result', isError: false },
  ])
  // Beside its state: no tool or token counts, as the thread's own turns show none.
  const reported = { ...task, background: true, toolUses: 15, tokens: 61_800, durationMs: 86_000 }
  expect(taskMeta(reported, 'completed')).toBe('Background · 1m 26s')
})

afterEach(() => void vi.unstubAllGlobals())

it.each([
  ['open', true],
  ['closed', false],
])('shows a helper message at once, and keeps one that fails with the panel %s', async (_, open) => {
  const task: AgentTask = { agentId: 'a', name: 'Helper', status: 'running', canStop: true, canMessage: true }
  let fail = (_reason: Error) => {}
  const onMessage = vi.fn(
    () =>
      new Promise<void>((_resolve, reject) => {
        fail = reject
      }),
  )
  const render = () => {
    state.index = 0
    return AgentTaskPanel({
      sessionId: 's',
      tasks: [task],
      openId: 'a',
      events: [],
      results: new Map(),
      cwd: '',
      live: true,
      onSelect: vi.fn(),
      onClose: vi.fn(),
      onStop: vi.fn(),
      onMessage,
    })
  }
  const rows = (tree: ReactNode) =>
    (nodes(tree).find((props) => props.layout === 'panel')!.rows as { key: string }[]).map((row) => row.key)
  vi.stubGlobal('window', { addEventListener() {}, removeEventListener() {} })
  state.runEffects = true
  ;(box(render()).onChange as (value: string) => void)('Check the tests')
  state.effects = []
  const sending = (box(render()).onSubmit as () => Promise<void>)()
  // The panel's box is the one on screen for this helper.
  const cleanups = state.effects.splice(0).map((effect) => effect())
  expect(onMessage).toHaveBeenCalledWith(task, 'Check the tests')
  expect(box(render()).value).toBe('')
  expect(rows(render())).toEqual(['turn:0'])
  ;(box(render()).onChange as (value: string) => void)('And lint')
  render()
  cleanups.push(...state.effects.splice(0).map((effect) => effect()))
  if (!open) for (const cleanup of cleanups) if (typeof cleanup === 'function') cleanup()
  fail(new Error('The host went away.'))
  await sending
  expect(state.notifyError).toHaveBeenCalledWith('The host went away.', 'Could not send')
  if (open) {
    expect(rows(render())).toEqual(['empty:'])
    expect(box(render()).value).toBe('Check the tests\n\nAnd lint')
  } else {
    state.index = 0
    state.values = []
    expect(box(render()).value).toBe('Check the tests\n\nAnd lint')
  }
})

it('puts a notice with the next step in the message box’s place when a helper takes no messages', async () => {
  const panel = (task: AgentTask, onClose = vi.fn()) => {
    state.index = 0
    state.values = []
    return AgentTaskPanel({
      sessionId: 's',
      tasks: [task],
      openId: task.agentId,
      events: [],
      results: new Map(),
      cwd: '',
      live: true,
      onSelect: vi.fn(),
      onClose,
      onStop: vi.fn(),
      onMessage: vi.fn(),
    })
  }
  // The notice draws itself, so it is drawn here from the element the panel puts in the message box's place.
  const drawn = (tree: ReactNode): ReactNode => {
    if (Array.isArray(tree)) return tree.map(drawn).find(Boolean)
    if (!isValidElement<{ children?: ReactNode; onOpenMain?: unknown }>(tree)) return null
    if (tree.props.onOpenMain) return (tree.type as (props: unknown) => ReactNode)(tree.props)
    return drawn(tree.props.children)
  }
  const notice = (tree: ReactNode) => {
    const status = nodes(drawn(tree)).find((props) => props.role === 'status')!
    const parts = nodes(status.children as ReactNode)
    return {
      text: parts.map((props) => props.children).find((child) => typeof child === 'string' && child.length > 12),
      action: parts.find((props) => typeof props.onClick === 'function'),
    }
  }
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => run())
  // A recovered helper goes on in the main thread: the button closes the panel for the thread's own box.
  const onClose = vi.fn()
  const recovered = notice(panel({ agentId: 'a', name: 'Helper', status: 'stopped', recovered: true }, onClose))
  expect(recovered.text).toBe('This sub-agent’s previous process ended. Continue through the main thread.')
  expect(recovered.action?.children).toBe('Open main thread')
  ;(recovered.action!.onClick as () => void)()
  expect(onClose).toHaveBeenCalled()
  // Offline, one that takes messages offers to reconnect its host.
  state.offline = true
  const offline = notice(panel({ agentId: 'a', name: 'Helper', status: 'running', canMessage: true }))
  expect(offline.text).toBe('Reconnect to message this agent.')
  ;(offline.action!.onClick as () => void)()
  expect(state.invoke).toHaveBeenCalledWith('computers.retry', 'host')
  // A background command has nothing to do next.
  state.offline = false
  expect(
    notice(panel({ agentId: 'a', name: 'pnpm dev', status: 'completed', taskType: 'local_bash' })).action,
  ).toBeUndefined()
})

it('lists a long agent history in the tray as the phone does: at work first, five newest finished, the rest folded', () => {
  const finished = Array.from({ length: 7 }, (_, index): AgentTask => ({
    agentId: `d${index}`,
    name: `Done ${index}`,
    status: 'completed',
    endedAt: index,
  }))
  const agents: AgentTask[] = [...finished, { agentId: 'w', name: 'Working', status: 'running', canStop: true }]
  const onStop = vi.fn()
  const draw = () => {
    state.index = 0
    return AgentsSection({ agents, onOpen: vi.fn(), onStop })
  }
  const tree = draw()
  // Agents at work make it live work: the chip shows the green dot, and the card's header no count.
  const section = nodes(tree)[0]!
  expect(section.title).toBe('Agents')
  expect(section.live).toBe(true)
  expect(section.needsYou).toBe(false)
  const rows = (node: ReactNode) => nodes(node).filter((props) => typeof props.title === 'string' && 'lead' in props)
  expect(rows(tree).map((props) => props.title)).toEqual(['Working', 'Done 6', 'Done 5', 'Done 4', 'Done 3', 'Done 2'])
  const earlier = nodes(tree).find((props) => 'aria-expanded' in props)!
  expect(earlier['aria-expanded']).toBe(false)
  ;(earlier.onClick as () => void)()
  expect(
    rows(draw())
      .map((props) => props.title)
      .slice(-2),
  ).toEqual(['Done 1', 'Done 0'])
  // Only the one at work can be stopped, from its row's trailing slot; finished rows keep that slot's width hidden, so
  // every row's marks line up.
  const stops = rows(draw()).filter((props) => find(props.actions as ReactNode, 'Stop ' + String(props.title)))
  expect(stops.map((props) => props.title)).toEqual(['Working'])
  const spacer = nodes(rows(draw())[1]!.actions as ReactNode)[0]!
  expect(spacer['aria-hidden']).toBe(true)
  expect(spacer.className).toBe('invisible')
  ;(find(stops[0]!.actions as ReactNode, 'Stop Working').onClick as () => void)()
  expect(onStop).toHaveBeenCalledWith(agents.at(-1))
})

it('lists the agents panel as running, then done, one wrapping row each', () => {
  state.index = 0
  const tasks: AgentTask[] = [
    { agentId: 'd', name: 'Finished one', status: 'completed', endedAt: 1 },
    { agentId: 'r', name: 'Working one', status: 'running', canStop: true },
  ]
  const tree = AgentTaskPanel({
    sessionId: 's',
    tasks,
    openId: '*',
    events: [],
    results: new Map(),
    cwd: '',
    live: true,
    onSelect: vi.fn(),
    onClose: vi.fn(),
    onStop: vi.fn(),
    onMessage: vi.fn(),
  })
  const sections = nodes(tree).filter((props) => props['aria-label'] === 'Running' || props['aria-label'] === 'Done')
  expect(sections.map((props) => props['aria-label'])).toEqual(['Running', 'Done'])
  const rows = sections.map((section) =>
    nodes(section.children as ReactNode)
      .filter((props) => props.task)
      .map((props) => [(props.task as AgentTask).name, props.wrap]),
  )
  expect(rows).toEqual([[['Working one', true]], [['Finished one', true]]])
})
