import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { LATEST_BUTTON_BAND_CLASS, ScrollToLatestButton } from '../src/views/agent/components/ScrollToLatestButton'
const state = vi.hoisted(() => ({ props: {} as Record<string, unknown> }))
vi.mock('../src/i18n', () => ({ useLanguage: () => {}, t: (text: string) => text }))
vi.mock('@/components/desktop-button', () => ({
  Button: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => {
    state.props = props
    return createElement('button', { 'aria-label': props['aria-label'] as string }, children)
  },
}))
const render = (props: { working: boolean; active: boolean; onClick?: () => void }) =>
  renderToStaticMarkup(createElement(ScrollToLatestButton, { onClick: () => {}, ...props }))

it('shows a labelled arrow while idle and away from the end', () => {
  const html = render({ working: false, active: true })
  expect(html).toContain('aria-label="Scroll to latest"')
  expect(html).toContain('<svg')
  expect(state.props['data-active']).toBe(true)
  expect(state.props.inert).toBe(false)
})
it('keeps the scroll action labelled while showing activity in the same inherited color', () => {
  const html = render({ working: true, active: true })
  expect(state.props['aria-label']).toBe('Agent is working. Scroll to latest')
  expect(html.match(/<i/g)).toHaveLength(3)
  expect(html).toContain('bg-current')
  expect(html).not.toContain('opacity-60')
})
it('cannot be reached while the reader is at the end', () => {
  render({ working: false, active: false })
  expect(state.props['data-active']).toBe(false)
  expect(state.props.inert).toBe(true)
  expect(state.props.tabIndex).toBe(-1)
})
it('lets go of focus and scrolls when pressed', () => {
  const onClick = vi.fn()
  const blur = vi.fn()
  render({ working: false, active: true, onClick })
  ;(state.props.onClick as (event: { currentTarget: { blur: () => void } }) => void)({ currentTarget: { blur } })
  expect(blur).toHaveBeenCalled()
  expect(onClick).toHaveBeenCalled()
})
it('rests in a strip the transcript ends above, so it never covers a line', () => {
  render({ working: false, active: true })
  const classes = String(state.props.className).split(/\s+/)
  const px = (pattern: RegExp) => Number(classes.find((name) => pattern.test(name))?.match(pattern)?.[1])
  const band = Number(LATEST_BUTTON_BAND_CLASS.match(/^mb-(\d+)$/)?.[1]) * 4
  const bottom = px(/^bottom-\[(\d+)px\]$/)
  const size = px(/^size-\[(\d+)px\]$/)
  expect(bottom + size).toBeLessThan(band)
  // The list takes the space above the strip rather than the whole frame.
  const list = readFileSync(new URL('../src/views/agent/components/TranscriptList.tsx', import.meta.url), 'utf8')
  expect(list).toMatch(/className=\{`w-full flex-1 [^`]*\$\{LATEST_BUTTON_BAND_CLASS\}/)
  expect(list).not.toMatch(/className=\{`size-full[^`]*\$\{place\.viewport\}/)
})
