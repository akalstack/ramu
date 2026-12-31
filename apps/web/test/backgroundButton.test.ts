// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { OpenMemory } from '@ramu/shared/chat/openFolds'
import { createShownSteps } from '@ramu/shared/chat/shownSteps'
import type { ThreadHold } from '@ramu/shared/types'
import { BackgroundButton } from '../src/views/agent/components/BackgroundButton'
import { ToolGroup } from '../src/views/agent/components/ToolGroup'
import { TurnStatus } from '../src/views/agent/components/TurnStatus'
import { OpenRows } from '../src/views/agent/lib/openRows'
import { ShownRows } from '../src/views/agent/lib/shownSteps'
import { createTurnClock } from '../src/views/agent/lib/turnClock'
import { moveToBackground } from '../src/views/agent/lib/moveToBackground'

const state = vi.hoisted(() => ({ hold: undefined as unknown }))
vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => `t:${text}` }))
vi.mock('../src/chat/CommandOutput', () => ({ CommandOutput: () => null }))
vi.mock('../src/workspace/workspace', () => ({ useHostTask: () => ({ hold: state.hold }) }))
vi.mock('../src/chat/AgentContentView', () => ({ AgentContentView: () => null, AgentRead: () => null }))
vi.mock('../src/chat/ToolText', () => ({ ToolAsked: () => null, ToolPrinted: () => null, ToolSays: () => null }))

// The group's scroller measures its fade, which jsdom cannot animate.
Element.prototype.getAnimations = () => []
globalThis.matchMedia = (() => ({
  matches: true,
  addEventListener() {},
  removeEventListener() {},
})) as unknown as typeof matchMedia
globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

afterEach(() => {
  cleanup()
  state.hold = undefined
})

const moveButton = () => screen.getByRole('button', { name: /Run in background|Moving to background/ })
const group = (onBackground?: (toolUseId: string) => void) =>
  render(
    createElement(ToolGroup, {
      tools: [{ kind: 'tool-use', toolUseId: 'bash', name: 'Bash', summary: 'pnpm dev' }],
      results: new Map(),
      cwd: '',
      active: true,
      onBackground,
    }),
  )

it('moves the row’s own command, and only when the thread can', () => {
  const onBackground = vi.fn()
  group(onBackground)
  fireEvent.click(moveButton())
  expect(onBackground).toHaveBeenCalledExactlyOnceWith('bash')
  cleanup()
  group()
  expect(screen.queryByText('t:Run in background')).toBeNull()
})

it('offers nothing for a command still waiting for room on the host', () => {
  state.hold = {
    kind: 'command',
    running: 1,
    limit: 1,
    commands: [{ toolUseId: 'bash', ahead: 0, command: 'pnpm test' }],
  } as unknown as ThreadHold
  group(vi.fn())
  expect(screen.queryByText('t:Run in background')).toBeNull()
})

it('says it is moving in place until the call answers, ignoring a second press', async () => {
  let answer = () => {}
  const onBackground = vi.fn(() => new Promise<void>((resolve) => (answer = resolve)))
  render(createElement(BackgroundButton, { onBackground }))
  const button = moveButton()
  fireEvent.click(button)
  fireEvent.click(button)
  expect(onBackground).toHaveBeenCalledOnce()
  expect(button.getAttribute('aria-busy')).toBe('true')
  expect(screen.getByText('t:Moving to background…').className).not.toContain('invisible')
  // The label at rest keeps its place unseen, so the button does not change width.
  expect(screen.getByText('t:Run in background').className).toContain('invisible')
  answer()
  await waitFor(() => expect(button.getAttribute('aria-busy')).toBeNull())
})

it('asks the host for that call and says a refusal in the person’s language', async () => {
  const invoke = vi.fn().mockResolvedValueOnce(true)
  await moveToBackground(invoke, 's', 'toolu_1')
  expect(invoke).toHaveBeenCalledWith('agent.backgroundTool', 's', 'toolu_1')
  invoke.mockRejectedValueOnce(new Error('This command can’t be moved to the background. It may have just finished.'))
  await expect(moveToBackground(invoke, 's', 'toolu_1')).rejects.toThrow(
    't:This command can’t be moved to the background. It may have just finished.',
  )
})

it('with tool calls hidden, the end line names the call and offers the button only while no row of it is there', () => {
  const folds = new OpenMemory()
  const draw = (tools: string[], open: boolean, listed = false, messageLast = false) =>
    createElement(
      OpenRows.Provider,
      { value: folds },
      createElement(
        ShownRows.Provider,
        { value: rows },
        open
          ? createElement(ToolGroup, {
              tools: tools.map((id) => ({
                kind: 'tool-use' as const,
                toolUseId: id,
                name: 'Bash',
                summary: `run ${id}`,
              })),
              results: new Map([['first', { kind: 'tool-result', toolUseId: 'first', summary: '' }]]) as never,
              cwd: '',
              active: true,
              onBackground: vi.fn(),
              listed,
            })
          : null,
        createElement(
          'footer',
          null,
          createElement(TurnStatus, {
            state: { call: 'Run tests', messageLast },
            clock: { ...createTurnClock(), shown: () => true },
            since: null,
            stepsKey: 'turn-1',
            icon: createElement('i', { id: 'mark' }),
            callId: 'bash',
            onBackground: vi.fn(),
          }),
        ),
      ),
    )
  const rows = createShownSteps()
  const view = render(draw(['first', 'bash'], false))
  const line = () => {
    const end = view.container.querySelector('footer')!
    return {
      call: end.textContent!.includes('Run tests'),
      icon: !!end.querySelector('#mark'),
      button: end.textContent!.includes('Run in background'),
      height: end.firstElementChild!.className.split(' ').includes('h-6'),
    }
  }
  const buttons = () => screen.getAllByRole('button', { name: /Run in background/ }).length
  expect(line()).toEqual({ call: true, icon: true, button: true, height: true })
  // Under a headline that is closed there is no row of the call, so the line keeps its words with the button.
  act(() => folds.set('turn-1', true))
  view.rerender(draw(['first', 'bash'], true))
  expect(line()).toEqual({ call: true, icon: true, button: true, height: true })
  // Listed one by one, the call has its row, which carries both.
  view.rerender(draw(['first', 'bash'], true, true))
  expect(line()).toEqual({ call: false, icon: false, button: false, height: true })
  expect(buttons()).toBe(1)
  expect(view.container.querySelector('.tool-group-label')).toBeNull()
  // Under a message sent since, the line says it again.
  view.rerender(draw(['first', 'bash'], true, true, true))
  expect(line()).toEqual({ call: true, icon: true, button: true, height: true })
  act(() => folds.set('turn-1', false))
  view.rerender(draw(['first', 'bash'], false))
  expect(line()).toEqual({ call: true, icon: true, button: true, height: true })
  expect(buttons()).toBe(1)
})
