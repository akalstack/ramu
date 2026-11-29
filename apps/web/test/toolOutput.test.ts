import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { beforeEach, expect, it, vi } from 'vitest'
import { withoutToolPictures } from '@ramu/shared/chat/toolPictures'
import type { AgentEvent } from '@ramu/shared/types'

const hooks = vi.hoisted(() => ({
  slots: [] as { value: unknown }[],
  cursor: 0,
  deps: undefined as unknown[] | undefined,
  run: undefined as undefined | (() => void),
  invoke: vi.fn(),
}))
vi.mock('react', async () => ({
  ...(await vi.importActual<typeof import('react')>('react')),
  useState: (initial: unknown) => {
    const slot = (hooks.slots[hooks.cursor++] ??= { value: initial })
    const set = (next: unknown) =>
      void (slot.value = typeof next === 'function' ? (next as (value: unknown) => unknown)(slot.value) : next)
    return [slot.value, set]
  },
  useEffect: (effect: () => void, deps: unknown[]) => {
    if (hooks.deps?.every((dep, index) => Object.is(dep, deps[index]))) return
    hooks.deps = deps
    hooks.run = effect
  },
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ invoke: hooks.invoke }) }))
import { FullText } from '../src/chat/FullText'

const whole = 'line '.repeat(1000)
const brief = withoutToolPictures('s', 3, {
  kind: 'tool-result',
  toolUseId: 'call',
  summary: 'Done',
  isError: false,
  content: [{ type: 'text', text: whole }],
} as AgentEvent)
const item = brief.kind === 'tool-result' ? brief.content?.[0] : undefined

beforeEach(() => {
  hooks.slots = []
  hooks.deps = undefined
  hooks.run = undefined
  hooks.invoke.mockReset()
})

/** Draws it, runs what it asked to run, and draws it again with the answer. */
async function show(): Promise<ReactNode> {
  if (item?.type !== 'text') throw new Error('expected text')
  const draw = () => {
    hooks.cursor = 0
    return FullText({ text: item.text, more: item.more!, children: (text) => text })
  }
  draw()
  const run = hooks.run
  hooks.run = undefined
  run?.()
  await new Promise((resolve) => setTimeout(resolve))
  return draw()
}

const parts = (node: ReactNode): ReactNode[] =>
  Array.isArray(node)
    ? node.flatMap(parts)
    : isValidElement(node)
      ? [node, ...parts((node as ReactElement<{ children?: ReactNode }>).props.children)]
      : [node]

it('reads the whole of a long output once its row is open', async () => {
  hooks.invoke.mockResolvedValue(whole)
  expect(await show()).toBe(whole)
  expect(hooks.invoke).toHaveBeenCalledExactlyOnceWith('agent.toolText', {
    sessionId: 's',
    seq: 3,
    index: 0,
    toolUseId: 'call',
  })
})

it('keeps the start when the host cannot give the rest, and tries again when asked', async () => {
  hooks.invoke.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(whole)
  const failed = parts(await show())
  expect(failed).toContain(`${whole.slice(0, 1000)}…`)
  expect(failed).toContain('The rest of this output could not be loaded.')
  const retry = failed.find(
    (node): node is ReactElement<{ onClick: () => void }> =>
      isValidElement<{ onClick?: () => void }>(node) && !!node.props.onClick,
  )
  retry!.props.onClick()
  expect(await show()).toBe(whole)
  expect(hooks.invoke).toHaveBeenCalledTimes(2)
})
