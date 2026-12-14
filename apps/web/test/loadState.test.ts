import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { mountFake } from './fakeDom'
import { useLoadState } from '../src/lib/useLoadState'

vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
const { LoadingLine } = await import('../src/components/loading-line')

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

it('shows nothing for a quick first load, and says it is loading only once it lasts about 300 ms', () => {
  const dom = mountFake()
  dom.render(createElement(Probe, { hasData: false, loading: true }))
  expect(latest()).toMatchObject({ state: 'first-load', slow: false, refreshing: false })
  wait(299)
  expect(latest().slow).toBe(false)
  wait(1)
  expect(latest().slow).toBe(true)
  // The data arrives: the line goes at once.
  dom.render(createElement(Probe, { hasData: true, loading: false }))
  expect(latest()).toMatchObject({ state: 'ready', slow: false })
  dom.unmount()
})

it('never says it is loading again for a refresh of known data', () => {
  const dom = mountFake()
  dom.render(createElement(Probe, { hasData: true, loading: true }))
  wait(5_000)
  expect(seen.every((load) => !load.slow && load.state === 'ready')).toBe(true)
  expect(latest().refreshing).toBe(true)
  dom.unmount()
})

it('starts the delay over for the next first load', () => {
  const dom = mountFake()
  dom.render(createElement(Probe, { hasData: false, loading: true }))
  wait(400)
  dom.render(createElement(Probe, { hasData: false, loading: false }))
  expect(latest()).toMatchObject({ state: 'empty', slow: false })
  dom.render(createElement(Probe, { hasData: false, loading: true }))
  expect(latest().slow).toBe(false)
  wait(300)
  expect(latest().slow).toBe(true)
  dom.unmount()
})

it('shows the loading line only after the delay', () => {
  const dom = mountFake()
  dom.render(createElement(LoadingLine, { label: 'Loading threads…' }))
  expect(dom.text()).toBe('')
  wait(300)
  expect(dom.text()).toBe('Loading threads…')
  dom.unmount()
})
