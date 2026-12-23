// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAppear } from '../src/lib/appear'

const state = vi.hoisted(() => ({ reduced: false }))
vi.mock('../src/workspace/panelMotion', () => ({ reducedMotion: () => state.reduced }))

let end: () => void
const surface = () => {
  const element = document.createElement('div')
  element.getAnimations = () => [{ finished: new Promise<void>((done) => (end = done)) } as unknown as Animation]
  return element
}
/** A surface as a component draws it: its element is there while it is shown. */
const open = (start: { open: boolean; visible?: boolean }) =>
  renderHook(
    (props: { open: boolean; visible?: boolean }) => {
      const appear = useAppear<HTMLDivElement>(props.open, props.visible)
      appear.props.ref.current = appear.shown ? (appear.props.ref.current ?? surface()) : null
      return appear
    },
    { initialProps: start },
  )
const phase = (view: ReturnType<typeof open>) => view.result.current.props['data-appear']

beforeEach(() => {
  state.reduced = false
  Object.defineProperty(document, 'hidden', { configurable: true, value: false })
})
afterEach(() => {
  cleanup()
  document.documentElement.removeAttribute('data-keyboard-action')
})

it('stays while it leaves, out of reach, and is gone after', async () => {
  const view = open({ open: false })
  expect(view.result.current.shown).toBe(false)
  view.rerender({ open: true })
  expect(phase(view)).toBe('arriving')
  view.rerender({ open: false })
  expect(view.result.current).toMatchObject({ shown: true, props: { inert: true, 'data-appear': 'leaving' } })
  await act(async () => end())
  expect(view.result.current.shown).toBe(false)
})

it('opens again from the middle of leaving, and the leave it interrupted does not close it', async () => {
  const view = open({ open: true })
  view.rerender({ open: false })
  const left = end
  view.rerender({ open: true })
  await act(async () => left())
  expect(view.result.current).toMatchObject({ shown: true, props: { inert: false } })
})

it('does not move when the page it is on comes and goes', () => {
  const view = open({ open: true, visible: true })
  expect(phase(view)).toBe('still')
  view.rerender({ open: true, visible: false })
  expect(view.result.current.shown).toBe(false)
  view.rerender({ open: true, visible: true })
  expect(phase(view)).toBe('still')
})

it.each(['Reduce Motion', 'a key press'])('goes at once with %s', (cause) => {
  const view = open({ open: true })
  if (cause === 'Reduce Motion') state.reduced = true
  else document.documentElement.setAttribute('data-keyboard-action', '')
  view.rerender({ open: false })
  expect(view.result.current.shown).toBe(false)
})

it('has no entrance for what a key opened', () => {
  const styles = readFileSync(join(import.meta.dirname, '../src/motion.css'), 'utf8')
  const keyboard = styles.slice(styles.indexOf(':root[data-keyboard-action]'))
  for (const surface of ['[data-appear]', '[data-unfolded]', '.composer-suggestions'])
    expect(keyboard.slice(0, keyboard.indexOf('{'))).toContain(surface)
})
