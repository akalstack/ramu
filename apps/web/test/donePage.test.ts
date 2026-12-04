import { expect, it } from 'vitest'
import { DONE_PAGE } from '@ramu/shared/doneThreads'
import { DONE_PREVIEW, donePage } from '../src/sidebar/projects/OlderDoneRow'

it('previews the newest few finished threads, offering more only when there are more', () => {
  expect(donePage(3, 0, -1)).toEqual({ start: 0, end: DONE_PREVIEW, newer: false, older: false })
  expect(donePage(DONE_PREVIEW + 1, 0, -1).older).toBe(true)
  expect(donePage(2, 40, -1).older).toBe(true)
})

it('shows one page of finished threads at a time instead of every loaded one', () => {
  expect(donePage(80, 0, 1)).toEqual({ start: DONE_PAGE, end: 2 * DONE_PAGE, newer: true, older: true })
  expect(donePage(2 * DONE_PAGE, 0, 1).older).toBe(false)
  expect(donePage(2 * DONE_PAGE, 7, 1).older).toBe(true)
})

it('starts a list without a preview on a full page, with nothing newer before it', () => {
  expect(donePage(30, 0, 0, false)).toEqual({ start: 0, end: DONE_PAGE, newer: false, older: true })
  expect(donePage(30, 0, 1, false).newer).toBe(true)
})
