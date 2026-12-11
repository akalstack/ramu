import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { mountFake } from './fakeDom'
import { useLoadState } from '../src/lib/useLoadState'

vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
const { ContentSkeleton } = await import('../src/components/content-skeleton')

type Input = Parameters<typeof useLoadState>[0]
let seen: ReturnType<typeof useLoadState>[] = []
function Probe(input: Input) {
  seen.push(useLoadState(input))
  return null
}
const latest = () => seen.at(-1)!
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms))

beforeEach(() => {
  vi.useFakeTimers()
  seen = []
})
afterEach(() => vi.useRealTimers())

it('shows nothing for a quick first load, and a skeleton only once it lasts about 300 ms', () => {
  const dom = mountFake()
  dom.render(createElement(Probe, { hasData: false, loading: true }))
  expect(latest()).toMatchObject({ state: 'first-load', skeleton: false, refreshing: false })
  wait(299)
  expect(latest().skeleton).toBe(false)
  wait(1)
  expect(latest().skeleton).toBe(true)
  // The data arrives: the skeleton goes at once.
  dom.render(createElement(Probe, { hasData: true, loading: false }))
  expect(latest()).toMatchObject({ state: 'ready', skeleton: false })
  dom.unmount()
})

it('never brings a skeleton back for a refresh of known data', () => {
  const dom = mountFake()
  dom.render(createElement(Probe, { hasData: true, loading: true }))
  wait(5_000)
  expect(seen.every((load) => !load.skeleton && load.state === 'ready')).toBe(true)
  expect(latest().refreshing).toBe(true)
  dom.unmount()
})

it('starts the delay over for the next first load', () => {
  const dom = mountFake()
  dom.render(createElement(Probe, { hasData: false, loading: true }))
  wait(400)
  dom.render(createElement(Probe, { hasData: false, loading: false }))
  expect(latest()).toMatchObject({ state: 'empty', skeleton: false })
  dom.render(createElement(Probe, { hasData: false, loading: true }))
  expect(latest().skeleton).toBe(false)
  wait(300)
  expect(latest().skeleton).toBe(true)
  dom.unmount()
})

it('draws the placeholder bars only after the delay, saying it loads all along', () => {
  const dom = mountFake()
  dom.render(createElement(ContentSkeleton, { rows: 2, label: 'Loading threads…' }))
  expect(dom.text()).toBe('')
  wait(300)
  expect(dom.text()).toBe('Loading threads…')
  dom.unmount()
})
