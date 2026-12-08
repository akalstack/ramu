import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { FINISH_LINES, finishLineHelp } from '@ramu/shared/ship'
import type { Dropdown } from '../src/Menu'

const state = vi.hoisted(() => ({ dropdowns: [] as ComponentProps<typeof Dropdown>[] }))
vi.mock('../src/i18n', () => ({ useLanguage: () => {}, t: (text: string) => text }))
vi.mock('../src/Menu', () => ({
  Dropdown: (props: ComponentProps<typeof Dropdown>) => {
    state.dropdowns.push(props)
    return createElement('select', { 'aria-label': props.label })
  },
}))
import { FinishLineField } from '../src/live/FinishLineField'

beforeEach(() => {
  state.dropdowns = []
})

const t = (text: string) => text

it('lists each finish line once, marks the suggested one inline and puts the label above the control', () => {
  const html = renderToStaticMarkup(
    createElement(FinishLineField, {
      value: 'merged',
      marked: 'review',
      markLabel: 'Suggested',
      allowed: ['pull-request', 'review', 'merged'],
      description: [finishLineHelp('merged', { autoMerge: false, push: false }, t)],
      onChange: () => {},
    }),
  )
  const options = state.dropdowns[0]!.options
  expect(options.map((option) => option.value)).toEqual([...FINISH_LINES])
  expect(options.filter((option) => option.tag)).toEqual([
    expect.objectContaining({ value: 'review', label: 'Approved pull request (you merge)', tag: 'Suggested' }),
  ])
  expect(options.some((option) => option.label.startsWith('Suggested'))).toBe(false)
  // Lines past the repository's limit stay listed but can't be picked.
  expect(options.filter((option) => option.disabled).map((option) => option.value)).toEqual(['main', 'preview', 'live'])
  expect(html.indexOf('Finish line</span>')).toBeLessThan(html.indexOf('<select'))
  expect(html).toContain('Once it is approved and its checks pass, Ramu asks you to merge it.')
})

it('describes the line picked, not the one saved', () => {
  renderToStaticMarkup(
    createElement(FinishLineField, {
      value: 'main',
      marked: 'main',
      markLabel: 'Recommended',
      allowed: [...FINISH_LINES],
      description: [finishLineHelp('main', { autoMerge: false, push: true }, t)],
      onChange: () => {},
    }),
  )
  const field = state.dropdowns[0]!
  expect(field.value).toBe('main')
  expect(field.options.find((option) => option.value === 'main')).toMatchObject({
    label: 'Land on main (no PR)',
    tag: 'Recommended',
  })
})
