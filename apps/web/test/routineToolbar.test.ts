// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement, useRef } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ROUTINE_VIEW, type RoutineView } from '@ramu/shared/routineList'
import type { Routine, RoutineRun } from '@ramu/shared/types'
import { useSlashSearch } from '../src/lib/useSlashSearch'
import { listedRoutines, RoutineToolbar } from '../src/routines/RoutineTools'

beforeEach(() => {
  Element.prototype.checkVisibility = () => true
})
afterEach(cleanup)

const routine = (id: string, projectId: string, state: Routine['state'] = 'active') =>
  ({ id, name: id, prompt: 'Work', projectId, state, rule: { kind: 'daily', time: '09:00' } }) as Routine
const entries = listedRoutines(
  'mac',
  [routine('Triage', 'p1'), routine('Backup', 'p2', 'paused')],
  [{ id: 'r', routineId: 'Backup', status: 'failed', dueAt: 1 } as RoutineRun],
  (id) => ({ p1: 'api', p2: 'web' })[id],
)
const toolbar = (view: Partial<RoutineView>, onChange = vi.fn()) => {
  render(createElement(RoutineToolbar, { entries, view: { ...ROUTINE_VIEW, ...view }, onChange }))
  return onChange
}

it('searches, and offers only the filters its routines differ in', () => {
  const onChange = toolbar({})
  fireEvent.change(screen.getByRole('textbox', { name: 'Search routines' }), { target: { value: 'back' } })
  expect(onChange).toHaveBeenCalledWith({ ...ROUTINE_VIEW, query: 'back' })
  expect(screen.getByRole('button', { name: /State/ })).toBeTruthy()
  expect(screen.getByRole('button', { name: /Repository/ })).toBeTruthy()
  // All are agent runs on a schedule, on one host.
  for (const name of [/Kind/, /Started by/, /Hosts/]) expect(screen.queryByRole('button', { name })).toBeNull()
})

it('clears one filter or all of them, and keeps the order', () => {
  const view: RoutineView = { ...ROUTINE_VIEW, state: 'paused', project: 'web', sort: 'name' }
  const onChange = toolbar(view)
  fireEvent.click(screen.getByRole('button', { name: 'Clear State filter' }))
  expect(onChange).toHaveBeenLastCalledWith({ ...view, state: '' })
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(onChange).toHaveBeenLastCalledWith({ ...ROUTINE_VIEW, sort: 'name' })
})

it('moves to the search on / from anywhere on the page, but not while typing', () => {
  const Page = () => {
    const page = useRef<HTMLDivElement>(null)
    const search = useRef<HTMLDivElement>(null)
    useSlashSearch(page, search)
    return createElement(
      'div',
      { ref: page },
      createElement(RoutineToolbar, { entries, view: ROUTINE_VIEW, onChange: vi.fn(), searchRef: search }),
      createElement('textarea', { 'aria-label': 'Note' }),
    )
  }
  render(createElement(Page))
  const field = screen.getByRole('textbox', { name: 'Search routines' })
  screen.getByRole('textbox', { name: 'Note' }).focus()
  fireEvent.keyDown(document.activeElement!, { key: '/' })
  expect(document.activeElement).not.toBe(field)
  screen.getByRole('textbox', { name: 'Note' }).blur()
  fireEvent.keyDown(document.body, { key: '/' })
  expect(document.activeElement).toBe(field)
})
