import { beforeEach, expect, it, vi } from 'vitest'
import { DEFAULT_APP_PREFERENCES } from '@ramu/shared/types'
const state = vi.hoisted(() => ({
  cursor: 0,
  slots: [] as any[],
  host: 'a',
  viewer: false,
  invoke: vi.fn(),
  notify: vi.fn(),
}))
vi.mock('react', async () => ({
  ...(await vi.importActual<typeof import('react')>('react')),
  useContext: () => ({ primaryId: state.host, targets: [{ viewOnly: state.viewer }] }),
  useState: (value: unknown) => {
    const index = state.cursor++
    if (!(index in state.slots)) state.slots[index] = value
    return [
      state.slots[index],
      (next: unknown) => {
        state.slots[index] = typeof next === 'function' ? next(state.slots[index]) : next
      },
    ]
  },
}))
vi.mock('../src/settings/SettingsScope', async () => ({
  SettingsScopeContext: (await import('react')).createContext(null),
  useSettingsInvoke: () => state.invoke,
}))
vi.mock('../src/models/ModelSets', () => ({ useModelSets: () => ({}) }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: state.notify }))
vi.mock('../src/i18n', () => ({ t: (text: string) => text }))
vi.mock('../src/Menu', () => ({ Dropdown: 'Dropdown' }))
vi.mock('../src/settings/ModelChoice', () => ({ ModelChoice: 'ModelChoice' }))
vi.mock('@/components/settings-row', () => ({ SettingsGroupTitle: 'h4', SettingsRow: 'div', SettingsLabel: 'label' }))
vi.mock('@/components/desktop-button', () => ({ Button: 'Button' }))
vi.mock('@/components/ui/switch', () => ({ Switch: 'Switch' }))
import { LearningSettings } from '../src/settings/IntelligenceSettings'
type Node = { type?: unknown; props: Record<string, any> }
const nodes = (value: unknown): Node[] =>
  !value || typeof value !== 'object'
    ? []
    : [
        value as Node,
        ...[(value as Node).props?.children, (value as Node).props?.actions].flat(Infinity).flatMap(nodes),
      ]
const RenderLearning = (memory: boolean) => {
  state.cursor = 0
  return LearningSettings({ value: DEFAULT_APP_PREFERENCES.intelligence, onChange() {}, memory })
}
const tidy = (memory = true) =>
  nodes(RenderLearning(memory)).find(
    (node) => node.type === 'Button' && ['Tidy up now', 'Tidying up…'].includes(node.props.children),
  )!
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve()
}
beforeEach(() => {
  state.slots = []
  state.host = 'a'
  state.viewer = false
  state.invoke.mockReset().mockResolvedValue(undefined)
  state.notify.mockReset()
})

it('cleans up memory with one press, and says when it could not', async () => {
  let finish!: () => void
  state.invoke.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)))
  tidy().props.onClick()
  expect(tidy().props).toMatchObject({ children: 'Tidying up…', disabled: true })
  finish()
  await flush()
  expect(state.invoke.mock.calls).toEqual([['memory.dream']])
  expect(tidy().props.children).toBe('Tidy up now')
  state.invoke.mockRejectedValueOnce(new Error('offline'))
  tidy().props.onClick()
  await flush()
  expect(state.notify).toHaveBeenCalledWith('offline', 'Memory')
})

it('leaves it off for viewers, and without shared memory', () => {
  expect(tidy(false).props.disabled).toBe(true)
  state.viewer = true
  expect(tidy().props.disabled).toBe(true)
})
