// @vitest-environment jsdom
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { OpenMemory } from '@ramu/shared/chat/openFolds'
import { FindingText, unfoldAround } from '../src/chat/unfold'
import { TurnSummary } from '../src/views/agent/components/TurnSummary'
import { OpenRows } from '../src/views/agent/lib/openRows'

// A turn's line with tool calls hidden: its steps are made when it opens, or when Find looks for words they hold.

let root: Root
let box: HTMLElement
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  box = document.body.appendChild(document.createElement('div'))
  root = createRoot(box)
})
afterEach(() => {
  act(() => root.unmount())
  box.remove()
})

const memory = () => new OpenMemory()
const steps = vi.fn<() => ReactNode>(() => createElement('p', {}, 'Ran pnpm test'))
const draw = (folds: OpenMemory, needle = '') =>
  act(() =>
    root.render(
      createElement(
        FindingText.Provider,
        { value: { needle, atOnce: true } },
        createElement(
          OpenRows.Provider,
          { value: folds },
          createElement(TurnSummary, {
            label: 'Worked for 20s',
            memoryKey: 'turn-summary:seq:2',
            holds: () => ['Ran pnpm test'],
            children: steps,
          }),
        ),
      ),
    ),
  )
const line = () => box.querySelector('button')!

it('makes its steps only once it is opened, and stays as the person left it', () => {
  steps.mockClear()
  const folds = memory()
  draw(folds)
  expect(line().getAttribute('aria-expanded')).toBe('false')
  expect(steps).not.toHaveBeenCalled()
  act(() => line().click())
  expect(box.textContent).toContain('Ran pnpm test')
  expect(folds.has('turn-summary:seq:2')).toBe(true)
})

it('lets Find reach the words in it and open it, and draws nothing for words it does not hold', () => {
  steps.mockClear()
  const folds = memory()
  draw(folds, 'nowhere')
  expect(steps).not.toHaveBeenCalled()
  draw(folds, 'pnpm')
  const found = box.querySelector('p')!
  expect(found.closest('[hidden]')).not.toBeNull()
  act(() => void unfoldAround(found))
  expect(line().getAttribute('aria-expanded')).toBe('true')
})

it('keeps an open line as it is when Find starts and ends', () => {
  const folds = memory()
  draw(folds)
  act(() => line().click())
  const step = box.querySelector('p')
  draw(folds, 'pnpm')
  draw(folds)
  expect(box.querySelector('p')).toBe(step)
})
