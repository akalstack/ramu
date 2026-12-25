// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { createElement, Fragment, type ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import type { TranscriptRow } from '../src/views/agent/lib/transcriptRows'

interface ListProps {
  data: TranscriptRow[]
  keyExtractor: (row: TranscriptRow) => string
  renderItem: (item: { item: TranscriptRow; index: number }) => ReactNode
}
const state = vi.hoisted(() => ({ lists: [] as unknown[] }))
vi.mock('../src/workspace/panelMotion', () => ({ scrollMotion: () => 'auto', reducedMotion: () => true }))
vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
// The virtualized list itself needs a real page; what it is given is what is checked here.
vi.mock('@legendapp/list/react', () => ({
  LegendList: (props: ListProps) => {
    state.lists.push(props)
    return createElement(
      Fragment,
      null,
      props.data.map((item, index) =>
        createElement(Fragment, { key: props.keyExtractor(item) }, props.renderItem({ item, index })),
      ),
    )
  },
}))
vi.mock('../src/views/agent/components/ScrollToLatestButton', () => ({
  TRANSCRIPT_END_SPACE_CLASS: '',
  ScrollToLatestButton: () => null,
}))
const { TranscriptList } = await import('../src/views/agent/components/TranscriptList')

afterEach(cleanup)

const rows = (...texts: [string, string][]): TranscriptRow[] =>
  texts.map(([key, text]) => ({ key, render: () => text }))
const list = (data: TranscriptRow[]) =>
  createElement(TranscriptList, {
    rows: data,
    header: null,
    initial: undefined,
    everything: false,
    pinned: null,
    working: false,
  })
const last = () => state.lists.at(-1) as ListProps

it('gives the list new data only when a row comes or goes, and draws what the rows say now', async () => {
  const view = render(list(rows(['a', 'Question'], ['b', 'Ans'])))
  const first = last()
  await act(async () => view.rerender(list(rows(['a', 'Question'], ['b', 'Answer']))))
  expect(last().data).toBe(first.data)
  expect(last().renderItem).toBe(first.renderItem)
  expect(view.container.textContent).toBe('QuestionAnswer')
  await act(async () => view.rerender(list(rows(['a', 'Question'], ['b', 'Answer'], ['c', 'Next']))))
  expect(last().data).not.toBe(first.data)
  expect(view.container.textContent).toBe('QuestionAnswerNext')
})

it('names its rows with a function of its own, as the list keeps what it drew for as long as that function lives', () => {
  render(list(rows(['a', 'One'])))
  const one = last().keyExtractor
  render(list(rows(['a', 'Two'])))
  expect(last().keyExtractor).not.toBe(one)
})
