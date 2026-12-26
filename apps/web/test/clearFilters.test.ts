// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { ClearFilters, ToolbarFilter } from '../src/components/page-header'
import { SearchField } from '../src/components/search-field'
import { clearFiltersOnScreen } from '../src/lib/clearFilters'

afterEach(cleanup)

it('offers to clear every filter once more than one narrows the list', () => {
  const onClear = vi.fn()
  const { rerender } = render(createElement(ClearFilters, { count: 1, onClear }))
  expect(screen.queryByRole('button')).toBeNull()
  rerender(createElement(ClearFilters, { count: 2, onClear }))
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(onClear).toHaveBeenCalledOnce()
})

it('clears by shortcut the filters on screen, not those of a page kept behind it', () => {
  const shown = vi.fn()
  const hidden = vi.fn()
  const filter = (clearLabel: string, onClear: () => void) =>
    createElement(ToolbarFilter, { chosen: true, clearLabel, onClear, children: null })
  render(createElement('div', null, filter('Shown', shown), createElement('section', null, filter('Hidden', hidden))))
  // jsdom lays nothing out, so what is visible is said here.
  for (const button of screen.getAllByRole('button'))
    button.checkVisibility = () => button.getAttribute('aria-label') === 'Shown'
  clearFiltersOnScreen()
  expect(shown).toHaveBeenCalledOnce()
  expect(hidden).not.toHaveBeenCalled()
})

it('clears a search by shortcut too, and keeps the keyboard in its field', () => {
  const onChange = vi.fn()
  render(createElement(SearchField, { value: 'pump', onChange, label: 'Search' }))
  screen.getByRole('button').checkVisibility = () => true
  screen.getByRole('textbox').focus()
  clearFiltersOnScreen()
  expect(onChange).toHaveBeenCalledWith('')
  expect(document.activeElement).toBe(screen.getByRole('textbox'))
})
