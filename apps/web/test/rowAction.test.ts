// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { Button } from '../src/components/desktop-button'
import { Row } from '../src/components/list-row'

afterEach(cleanup)

const show = (props: Partial<Parameters<typeof Row>[0]> = {}) => {
  const open = vi.fn(),
    act = vi.fn()
  render(
    createElement(Row, {
      lines: 2,
      title: 'A very long title '.repeat(20),
      meta: '3d',
      onClick: open,
      action: createElement(Button, { size: 'icon-xs', 'aria-label': 'Start thread', onClick: act }),
      ...props,
    }),
  )
  return { open, act }
}

it('keeps a row’s button beside the row’s own button, so each press does one thing', () => {
  const { open, act } = show()
  const button = screen.getByRole('button', { name: 'Start thread' })
  expect(button.parentElement!.closest('button')).toBeNull()
  fireEvent.click(button)
  expect(act).toHaveBeenCalledOnce()
  expect(open).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('3d'))
  expect(open).toHaveBeenCalledOnce()
})

it('swaps the time for the button at once and on the same terms, so the two are never drawn together', () => {
  show()
  const time = document.querySelector('.row-meta')!,
    action = document.querySelector('.row-action')!
  const when = (element: Element, look: string) =>
    [...element.classList].filter((name) => name.endsWith(`:${look}`)).map((name) => name.slice(0, -look.length - 1))
  expect(when(time, 'opacity-0')).toEqual(when(action, 'opacity-100'))
  expect(when(action, 'pointer-events-auto')).toEqual(when(action, 'opacity-100'))
  expect(when(time, 'opacity-0').length).toBeGreaterThan(0)
  expect(`${time.className} ${action.className}`).not.toContain('transition')
})

it('holds the button’s width at the end of the line even while there is no time to show', () => {
  show({ meta: '' })
  expect(document.querySelector('.row-meta')!.classList).toContain('min-w-6')
  cleanup()
  // A row without a button gives its time only what it needs.
  show({ action: undefined })
  expect(document.querySelector('.row-meta')!.classList).not.toContain('min-w-6')
})
