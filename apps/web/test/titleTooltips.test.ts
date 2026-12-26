import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Button } from '../src/components/desktop-button'
import { Row } from '../src/components/list-row'
import { isTruncated, popupRow, tipSide, tipText } from '../src/lib/titleTip'

interface Box {
  scrollWidth: number
  clientWidth: number
  scrollHeight?: number
  clientHeight?: number
}

/** An element with the sizes a laid-out page would report: the test env has no layout. */
function element(text: string, own: Box, children: Box[] = []): HTMLElement {
  const sized = (box: Box) => ({ scrollHeight: 16, clientHeight: 16, ...box })
  return {
    ...sized(own),
    innerText: text,
    textContent: text,
    querySelectorAll: () => children.map(sized),
  } as unknown as HTMLElement
}

const fits = { scrollWidth: 120, clientWidth: 120 }
const cut = { scrollWidth: 260, clientWidth: 120 }

const titles = (html: string) => html.match(/\stitle="[^"]*"/g) ?? []

describe('tipText', () => {
  it('shows nothing when the title only repeats text that is fully visible', () => {
    expect(tipText(element('Fix login redirect', fits), 'Fix login redirect')).toBeNull()
    expect(tipText(element('  Open\n thread ', fits), 'open thread')).toBeNull()
  })

  it('shows the full text only while it is truncated', () => {
    expect(tipText(element('A very long thread title', cut), 'A very long thread title')).toBe(
      'A very long thread title',
    )
    // An ellipsis on a child span (a row's title inside the row) counts too.
    expect(tipText(element('src/app/main.ts', fits, [cut]), 'src/app/main.ts')).toBe('src/app/main.ts')
    // A line clamp cuts text vertically.
    const clamped = element('Long note', { ...fits, scrollHeight: 48, clientHeight: 32 })
    expect(tipText(clamped, 'Long note')).toBe('Long note')
  })

  it('keeps a tip that adds what the control does not show', () => {
    expect(tipText(element('New thread', fits), 'New thread (⌘N)')).toBe('New thread (⌘N)')
    expect(tipText(element('Push', fits), 'Nothing to push')).toBe('Nothing to push')
  })

  it('reads a name laid out in two parts, as a middle cut is, as the whole name', () => {
    expect(
      tipText(element('ramu/goal-prompt-crea\nte-only-when-asked', fits), 'ramu/goal-prompt-create-only-when-asked'),
    ).toBeNull()
  })

  it('always shows the label of a control with no visible text', () => {
    expect(tipText(element('', fits), 'Refresh')).toBe('Refresh')
  })

  it('ignores an empty title', () => {
    expect(tipText(element('Save', fits), '  ')).toBeNull()
    expect(tipText(element('Save', fits), null)).toBeNull()
  })

  it('treats a one-pixel rounding difference as fitting', () => {
    expect(isTruncated(element('x', { scrollWidth: 121, clientWidth: 120 }))).toBe(false)
  })
})

describe('popupRow', () => {
  const target = (row: object | null) => ({ closest: () => row }) as unknown as Element

  it('finds a row only inside a picker or menu', () => {
    const listed = { closest: () => ({}) }
    expect(popupRow(target(listed))).toBe(listed)
    expect(popupRow(target({ closest: () => null }))).toBeNull()
    expect(popupRow(target(null))).toBeNull()
  })
})

describe('one tooltip per control', () => {
  it('gives an icon-only button its label as its only tooltip', () => {
    const html = renderToStaticMarkup(createElement(Button, { size: 'icon-xs', 'aria-label': 'Refresh' }))
    expect(titles(html)).toEqual([' title="Refresh"'])
    expect(html).not.toContain('data-slot="tooltip')
  })

  it('keeps an icon-only button’s own title, such as one that adds a shortcut, instead of adding another', () => {
    const html = renderToStaticMarkup(
      createElement(Button, { size: 'icon-xs', 'aria-label': 'New thread', title: 'New thread (⌘N)' }),
    )
    expect(titles(html)).toEqual([' title="New thread (⌘N)"'])
  })

  it('gives a button with visible text no tooltip of its own', () => {
    const html = renderToStaticMarkup(createElement(Button, { variant: 'secondary' }, 'Save'))
    expect(titles(html)).toEqual([])
  })

  it('puts a row’s title on its text, not on the row, so it shows only while cut off', () => {
    const html = renderToStaticMarkup(
      createElement(Row, { title: 'Fix login', tooltip: 'Fix login', onClick: () => {} }),
    )
    expect(titles(html)).toEqual([' title="Fix login"'])
    expect(html).toMatch(/<span class="row-title[^"]*" title="Fix login">/)
  })

  it('shows a row’s details once, on the row, without a second title on its text', () => {
    const html = renderToStaticMarkup(
      createElement(Row, { title: 'Fix login', tooltip: 'Claude · running', onClick: () => {} }),
    )
    expect(titles(html)).toEqual([' title="Claude · running"'])
  })
})

describe('where a tip hangs', () => {
  const free = { bottom: 'free', right: 'free', left: 'free', top: 'free' } as const

  it('hangs below, also over a row of buttons', () => {
    expect(tipSide(free, true)).toBe('bottom')
    expect(tipSide({ ...free, bottom: 'control' }, true)).toBe('bottom')
  })

  it('goes to a side with nothing in use when a field is below', () => {
    expect(tipSide({ ...free, bottom: 'field' }, true)).toBe('right')
    expect(tipSide({ ...free, bottom: 'field', right: 'control' }, false)).toBe('left')
  })

  it('stays away with no such side, unless it is the only name the control has', () => {
    const none = { bottom: 'field', right: 'control', left: 'control', top: 'control' } as const
    expect(tipSide(none, true)).toBeNull()
    expect(tipSide(none, false)).toBe('bottom')
  })
})
