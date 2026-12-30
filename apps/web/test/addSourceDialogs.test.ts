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
vi.mock('../src/connectors/hostWork', () => ({ useLeavable: () => ({ open: () => true, failedLater: () => false }) }))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  formatLocale: () => 'en',
  t: (text: string, values: Record<string, string> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? key),
}))
vi.mock('../src/ipc', () => ({ invokeForQueryOn: vi.fn() }))
vi.mock('../src/models/modelSetsCache', () => ({ useHostModels: () => ({ catalogs: [] }) }))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ invoke: state.invoke, on: () => () => {} }),
  useHostId: () => 'local',
}))
vi.mock('../src/workspace/workspace', () => ({ useHostRuntime: () => ({}) }))
vi.mock('../src/Menu', () => ({ Dialog: 'dialog', Dropdown: 'dropdown', Menu: 'menu' }))
vi.mock('../src/settings/InstalledSkills', () => ({ InstalledSkills: 'installed-skills' }))
vi.mock('../src/connectors/ConnectorCredentials', () => ({
  AccountSignIn: 'account-sign-in',
  ConnectorCredential: 'credential',
  startAccountSignIn: async () => true,
}))
vi.mock('../src/connectors/SkillFiles', () => ({ SkillFiles: 'skill-files' }))
vi.mock('../src/connectors/toolSync', () => ({
  useToolSync: () => ({ status: null, reload() {} }),
  WaitingTools: 'waiting-tools',
  AvailableOn: 'available-on',
  mcpLogins: () => [],
  useRemoveElsewhere: () => ({ before: async () => {} }),
  RemoveElsewhere: 'remove-elsewhere',
}))
vi.mock('../src/settings/AppSettings', () => ({
  useAppSettings: () => ({ preferences: {} }),
  useOptionalAppSettings: () => ({ preferences: {} }),
}))

import { SkillsSection } from '../src/connectors/SkillsSection'
import { BuiltInConnectors } from '../src/connectors/BuiltInConnectors'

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

it('a failed install from a skill source keeps the dialog open with the reason', async () => {
  const section = () => render(SkillsSection, { onOpenConnectors() {}, onTaken() {} })
  state.invoke.mockImplementation(async (method: string) => {
    if (method === 'skills.stage') throw new Error('Repository not found')
    if (method === 'learning.get') return { skills: [] }
    return []
  })
  menuItem(section(), 'source').onSelect()
  const open = find(section(), named('AddSkillSource'))
  expect(open).toBeDefined()
  ;(open!.props.onSubmit as (...args: string[]) => void)('acme/skils', '')
  await vi.waitFor(() => expect(find(section(), named('AddSkillSource'))?.props.error).toBe('Repository not found'))

  // Cancelling closes it and clears the reason, so the page does not keep a stale error.
  ;(find(section(), named('AddSkillSource'))!.props.onCancel as () => void)()
  const after = section()
  expect(find(after, named('AddSkillSource'))).toBeUndefined()
})

const linear = (credentials: { id: string; state: string }[] = []) => ({
  id: 'b1',
  name: 'linear',
  label: 'Linear',
  description: '',
  enabled: true,
  slots: [],
  credentials,
  mcpConnections: [],
  skills: [],
  accounts: [],
})
const page = () => render(BuiltInConnectors, { onTaken() {} })

/** The card of one added connector, opened from its row as a click would. */
function openCard(credentials: { id: string; state: string }[]) {
  // The section's first states hold what is added and offered, as its load would have set them.
  state.values[0] = [linear(credentials)]
  state.values[1] = []
  ;(find(page(), (element) => typeof element.props.onOpen === 'function')!.props.onOpen as () => void)()
  const detail = find(page(), named('ConnectorDetail'))!
  return (detail.type as (props: Props) => ReactNode)(detail.props)
}
const texts = (tree: ReactNode) =>
  [...walk(tree)].flatMap((element) => [element.props.children].flat().filter((child) => typeof child === 'string'))

it('says a service switched on is waiting for its key until the key is saved, not that agents have it', () => {
  const waiting = texts(openCard([{ id: 'key', state: 'missing' }]))
  expect(waiting).toContain('Waiting for its key')
  expect(waiting).not.toContain('Agents use it in new turns.')
  state.values = []
  const ready = texts(openCard([{ id: 'key', state: 'saved' }]))
  expect(ready).toContain('On')
  expect(ready).toContain('Agents use it in new turns.')
})

describe('signing in to a service built into Ramu', () => {
  /** Presses Sign in on Linear's listing and returns once its card is open. */
  async function trySignIn() {
    let added: unknown[] = []
    state.invoke.mockImplementation(async (method: string) => {
      if (method === 'connectors.add') return (added = [linear([{ id: 'key', state: 'missing' }])])[0]
      if (method === 'connectors.list') return added
      if (method === 'connectors.remove') return (added = [])
      return []
    })
    state.values[0] = []
    state.values[1] = [{ name: 'linear', label: 'Linear', description: '', keywords: [], added: false }]
    // Its row only shows what the service is; Sign in on that card is what adds it.
    ;(find(page(), (element) => typeof element.props.onOpen === 'function')!.props.onOpen as () => void)()
    await vi.waitFor(() => expect(find(page(), named('CatalogDetail'))).toBeDefined())
    expect(state.invoke).not.toHaveBeenCalledWith('connectors.add', 'linear')
    ;(find(page(), named('CatalogDetail'))!.props.onAction as () => void)()
    await vi.waitFor(() => expect(find(page(), named('ConnectorDetail'))).toBeDefined())
  }

  it('opens on its sign-in without listing it as added, and closing before a key is saved takes it out', async () => {
    await trySignIn()
    // Still offered to sign in to, not shown among what is set up or waiting for setup.
    expect(find(page(), (element) => element.props.label === 'Needs setup')).toBeUndefined()
    ;(find(page(), named('ConnectorDetail'))!.props.onClose as () => void)()
    await vi.waitFor(() => expect(state.invoke).toHaveBeenCalledWith('connectors.remove', 'b1'))
  })

  it('keeps it once its browser sign-in has started, which finishes after the card closes', async () => {
    await trySignIn()
    ;(find(page(), named('ConnectorDetail'))!.props.onSignInStarted as () => void)()
    ;(find(page(), named('ConnectorDetail'))!.props.onClose as () => void)()
    expect(state.invoke).not.toHaveBeenCalledWith('connectors.remove', 'b1')
  })
})
