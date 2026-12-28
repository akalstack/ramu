import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { ScrollToLatestButton, TRANSCRIPT_END_SPACE_CLASS } from '../src/views/agent/components/ScrollToLatestButton'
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
it('floats over the transcript, see-through, with a hairline border and no shadow', () => {
  render({ working: false, active: true })
  const classes = String(state.props.className).split(/\s+/)
  expect(classes).toContain('bottom-2')
  expect(classes).not.toContain('bottom-[calc(var(--composer-inset,0px)+8px)]')
  expect(classes).toContain('[backdrop-filter:var(--float-blur)]')
  expect(classes).toContain('border')
  expect(classes).not.toContain('shadow-(--shadow-float)')
  expect(classes).not.toContain('bg-raised')
  expect(classes).toContain('data-[active=true]:pointer-events-auto')
})
it('anchors the button above the overlaid composer stack in AgentView so it tracks the dock and column center', () => {
  const view = readFileSync(new URL('../src/views/AgentView.tsx', import.meta.url), 'utf8')
  const dockIndex = view.indexOf('className={COMPOSER_DOCK_CLASS}')
  const slotIndex = view.indexOf('data-scroll-to-latest-slot=""')
  const stackIndex = view.indexOf('<ComposerStack>', dockIndex)
  expect(dockIndex).toBeGreaterThan(-1)
  expect(slotIndex).toBeGreaterThan(dockIndex)
  expect(slotIndex).toBeLessThan(stackIndex)
  expect(view).toContain('jumpSlot={scrollButtonSlot}')
})
it('ends the transcript with the message box’s height and the fade above it, so the last line rests clear', () => {
  const read = (path: string) => readFileSync(new URL(`../src/views/agent/${path}`, import.meta.url), 'utf8')
  const list = read('components/TranscriptList.tsx')
  expect(list).not.toMatch(/className=\{`w-full flex-1 [^`]*\bmb-/)
  expect(list).toContain('ListFooterComponent={<div ref={endSpace} className={TRANSCRIPT_END_SPACE_CLASS} />}')
  const space = Number(
    TRANSCRIPT_END_SPACE_CLASS.match(
      /^h-\[calc\(var\(--composer-inset,0px\)\+var\(--next-pill-room,0px\)\+(\d+)px\)\]$/,
    )?.[1],
  )
  const styles = read('styles.ts')
  const fades = [/--composer-inset,_0px\)_-_(\d+)px\)/, /\[--scroll-fade-b-size:(\d+)px\]/].map((fade) =>
    Number(styles.match(fade)?.[1]),
  )
  for (const fade of fades) expect(fade).toBeLessThanOrEqual(space)
})
