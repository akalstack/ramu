import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Hooks keep their values across calls of the section, so a test can act and render again as React would.
const state = vi.hoisted(() => ({
  invoke: vi.fn(),
  values: [] as unknown[],
  index: 0,
}))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useState(initial: unknown) {
    const index = state.index++
    if (!(index in state.values)) state.values[index] = typeof initial === 'function' ? initial() : initial
    return [
      state.values[index],
      (value: unknown) => {
        state.values[index] =
          typeof value === 'function' ? (value as (old: unknown) => unknown)(state.values[index]) : value
      },
    ]
  },
  useEffect() {},
  useCallback: (fn: unknown) => fn,
  useMemo: (fn: () => unknown) => fn(),
  useRef: (current: unknown) => ({ current }),
}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  formatLocale: () => 'en',
  t: (text: string, values: Record<string, string> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? key),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ invoke: state.invoke, on: () => () => {} }) }))
vi.mock('../src/workspace/workspace', () => ({ useHostRuntime: () => ({}) }))
vi.mock('../src/Menu', () => ({ Dialog: 'dialog', Dropdown: 'dropdown', Menu: 'menu' }))
vi.mock('../src/settings/InstalledSkills', () => ({ InstalledSkills: 'installed-skills' }))
vi.mock('../src/plugins/Credentials', () => ({
  AccountSignIn: 'account-sign-in',
  Credential: 'credential',
  startAccountSignIn: async () => true,
}))
vi.mock('../src/plugins/PluginPublish', () => ({ PluginPublish: 'plugin-publish' }))
vi.mock('../src/connectors/SkillFiles', () => ({ SkillFiles: 'skill-files' }))
vi.mock('../src/connectors/toolSync', () => ({
  useToolSync: () => ({ status: null, reload() {} }),
  WaitingTools: 'waiting-tools',
  AvailableOn: 'available-on',
  mcpLogins: () => [],
  useRemoveElsewhere: () => ({ before: async () => {} }),
  RemoveElsewhere: 'remove-elsewhere',
}))
vi.mock('../src/settings/AppSettings', () => ({ useAppSettings: () => ({ preferences: {} }) }))

import { SkillsSection } from '../src/connectors/SkillsSection'
import { BUILT_IN_CONNECTOR_INDEX } from '@ramu/shared/plugins'
import { BuiltInConnectors, PluginsSection } from '../src/plugins/PluginsSection'

type Props = Record<string, unknown> & { children?: ReactNode }
function* walk(node: ReactNode): Generator<ReactElement<Props>> {
  if (Array.isArray(node)) for (const child of node) yield* walk(child)
  else if (isValidElement<Props>(node)) {
    yield node
    for (const value of Object.values(node.props))
      if (value && typeof value === 'object') yield* walk(value as ReactNode)
  }
}
const find = (tree: ReactNode, test: (element: ReactElement<Props>) => boolean) => [...walk(tree)].find(test)
const named = (name: string) => (element: ReactElement<Props>) =>
  typeof element.type === 'function' && element.type.name === name
const menuItem = (tree: ReactNode, key: string) =>
  [...walk(tree)]
    .flatMap((element) => (Array.isArray(element.props.items) ? element.props.items : []))
    .find((item: { key?: string }) => item.key === key) as { onSelect(): void }

beforeEach(() => {
  state.values = []
  state.invoke.mockReset()
})

function render<P extends object>(component: (props: P) => ReactNode, props: P) {
  state.index = 0
  const tree = component(props)
  // A section that hands its props to a shared body renders that body, as React would.
  return isValidElement<Props>(tree) && typeof tree.type === 'function'
    ? (tree.type as (props: Props) => ReactNode)(tree.props)
    : tree
}

it.each([
  {
    name: 'a skill source',
    section: () => render(SkillsSection, { onOpenPlugins() {} }),
    item: 'source',
    dialog: 'AddSkillSource',
    stage: 'skills.stage',
    submit: (onSubmit: (...args: string[]) => void) => onSubmit('acme/skils', ''),
  },
  {
    name: 'a plugin address',
    section: () => render(PluginsSection, {} as Parameters<typeof PluginsSection>[0]),
    item: 'source',
    dialog: 'AddSource',
    stage: 'plugins.stage',
    submit: (onSubmit: (...args: string[]) => void) => onSubmit('github.com/acme/plgin'),
  },
])(
  'a failed install from $name keeps the dialog open with the reason',
  async ({ section, item, dialog, stage, submit }) => {
    state.invoke.mockImplementation(async (method: string) => {
      if (method === stage) throw new Error('Repository not found')
      if (method === 'learning.get') return { skills: [] }
      return []
    })
    menuItem(section(), item).onSelect()
    const open = find(section(), named(dialog))
    expect(open).toBeDefined()
    submit(open!.props.onSubmit as (...args: string[]) => void)
    await vi.waitFor(() => expect(find(section(), named(dialog))?.props.error).toBe('Repository not found'))

    // Cancelling closes it and clears the reason, so the page does not keep a stale error.
    ;(find(section(), named(dialog))!.props.onCancel as () => void)()
    const after = section()
    expect(find(after, named(dialog))).toBeUndefined()
  },
)

it('a plugin address that stages closes the dialog for the review', async () => {
  state.invoke.mockImplementation(async (method: string) =>
    method === 'plugins.stage' ? { contents: { name: 'render' } } : [],
  )
  const section = () => render(PluginsSection, {} as Parameters<typeof PluginsSection>[0])
  menuItem(section(), 'source').onSelect()
  ;(find(section(), named('AddSource'))!.props.onSubmit as (value: string) => void)('github.com/acme/render')
  await vi.waitFor(() => expect(find(section(), named('AddSource'))).toBeUndefined())
})

/** The detail card of one installed package, opened from its section as a click would. */
function openCard(section: typeof PluginsSection, kind: string, credentials: { state: string }[] = []) {
  const plugin = {
    id: 'p1',
    name: 'linear',
    contents: { name: 'linear', description: '', skills: [], mcpServers: [], credentials: [], dataSources: [] },
    source: { kind, location: 'linear' },
    scope: { kind: 'global' },
    providers: [],
    enabled: true,
    mcpConnections: [],
    skills: [],
    credentials,
    update: null,
    byRamu: true,
    picture: null,
  }
  // The section's first states hold what is installed and listed, as its load would have set them.
  state.values[0] = [plugin]
  state.values[1] = []
  const page = () => render(section, {} as Parameters<typeof section>[0])
  ;(find(page(), (element) => typeof element.props.onOpen === 'function')!.props.onOpen as () => void)()
  const detail = find(page(), named('PluginDetail'))!
  return (detail.type as (props: Props) => ReactNode)(detail.props)
}
const texts = (tree: ReactNode) =>
  [...walk(tree)].flatMap((element) => [element.props.children].flat().filter((child) => typeof child === 'string'))

it.each([
  { kind: 'built-in', section: BuiltInConnectors, reviewed: false },
  { kind: 'index', section: PluginsSection, reviewed: true },
])(
  'an installed $kind package shows the safety check and where it is available only when it is a plugin',
  ({ kind, section, reviewed }) => {
    const card = openCard(section, kind)
    expect(!!find(card, named('SafetyCheck'))).toBe(reviewed)
    expect(!!find(card, (element) => element.type === 'available-on')).toBe(reviewed)
  },
)

it('says a service switched on is waiting for its key until the key is saved, not that agents have it', () => {
  const waiting = texts(openCard(BuiltInConnectors, 'built-in', [{ state: 'missing' }]))
  expect(waiting).toContain('Waiting for its key')
  expect(waiting).not.toContain('Agents use it in new turns.')
  state.values = []
  const ready = texts(openCard(BuiltInConnectors, 'built-in', [{ state: 'saved' }]))
  expect(ready).toContain('On')
  expect(ready).toContain('Agents use it in new turns.')
})

describe('signing in to a service built into Ramu', () => {
  const linear = {
    id: 'b1',
    name: 'linear',
    contents: { name: 'linear', description: '', skills: [], mcpServers: [], credentials: [], dataSources: [] },
    source: { kind: 'built-in', location: 'linear' },
    scope: { kind: 'all' },
    providers: [],
    enabled: true,
    mcpConnections: [],
    skills: [],
    credentials: [{ id: 'key', state: 'missing' }],
    update: null,
    byRamu: true,
    picture: null,
  }
  /** Presses Sign in on Linear's listing and returns the page once its card is open. */
  async function trySignIn() {
    let installed: unknown[] = []
    state.invoke.mockImplementation(async (method: string) => {
      if (method === 'plugins.addBuiltIn') return (installed = [linear])[0]
      if (method === 'plugins.list') return installed
      if (method === 'plugins.remove') return (installed = [])
      return []
    })
    state.values[0] = []
    state.values[1] = [
      { index: BUILT_IN_CONNECTOR_INDEX, name: 'linear', description: '', installed: false, alternatives: [] },
    ]
    const page = () => render(BuiltInConnectors, {} as Parameters<typeof BuiltInConnectors>[0])
    // Its row only shows what the service is; Sign in on that card is what adds it.
    ;(find(page(), (element) => typeof element.props.onOpen === 'function')!.props.onOpen as () => void)()
    await vi.waitFor(() => expect(find(page(), named('CatalogDetail'))).toBeDefined())
    expect(state.invoke).not.toHaveBeenCalledWith('plugins.addBuiltIn', 'linear')
    ;(find(page(), named('CatalogDetail'))!.props.onAction as () => void)()
    await vi.waitFor(() => expect(find(page(), named('PluginDetail'))).toBeDefined())
    return page
  }

  it('opens on its sign-in without listing it as added, and closing before a key is saved takes it out', async () => {
    const page = await trySignIn()
    // Still offered to sign in to, not shown among what is set up or waiting for setup.
    expect(find(page(), (element) => element.props.label === 'Needs setup')).toBeUndefined()
    ;(find(page(), named('PluginDetail'))!.props.onClose as () => void)()
    await vi.waitFor(() => expect(state.invoke).toHaveBeenCalledWith('plugins.remove', 'b1'))
  })

  it('keeps it once its browser sign-in has started, which finishes after the card closes', async () => {
    const page = await trySignIn()
    const detail = find(page(), named('PluginDetail'))!
    ;(detail.props.onSignInStarted as () => void)()
    ;(find(page(), named('PluginDetail'))!.props.onClose as () => void)()
    expect(state.invoke).not.toHaveBeenCalledWith('plugins.remove', 'b1')
  })
})
