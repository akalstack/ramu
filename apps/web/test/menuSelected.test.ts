// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, expect, it } from 'vitest'
import { Menu } from '../src/Menu'

afterEach(cleanup)

it('ticks the chosen item of each separated set, such as a filter and a sort order', async () => {
  const item = (key: string, selected: boolean) => ({ key, label: key, selected })
  render(
    createElement(Menu, {
      label: 'Filter',
      icon: null,
      items: [
        item('All threads', true),
        item('Running', false),
        { key: 'separator', separator: true as const },
        item('Sort automatically', false),
        item('Sort by dragging', true),
      ],
    }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
  await screen.findByRole('menu')
  expect(
    screen
      .getAllByRole('menuitemradio')
      .filter((entry) => entry.getAttribute('aria-checked') === 'true')
      .map((entry) => entry.textContent),
  ).toEqual(['All threads', 'Sort by dragging'])
})

it('ticks every switch that is on, however many stand together', async () => {
  const item = (key: string, checked: boolean) => ({ key, label: key, checked })
  render(
    createElement(Menu, {
      label: 'More actions',
      icon: null,
      items: [item('Split', true), item('Wrap long lines', false), item('Hide whitespace changes', true)],
    }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
  await screen.findByRole('menu')
  const ticks = screen.getAllByRole('menuitemcheckbox').map((entry) => entry.getAttribute('aria-checked'))
  expect(ticks).toEqual(['true', 'false', 'true'])
})
