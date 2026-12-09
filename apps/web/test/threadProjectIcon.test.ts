import { expect, it } from 'vitest'
import { NO_PROJECT, type Project } from '@ramu/shared/types'
import { threadProjectIcon } from '../src/sidebar/projects/threadLists'

const projects = [{ id: 'p1', name: 'Ramu' }] as Project[]

it('names the project whose icon a row shows', () => {
  expect(threadProjectIcon(projects, 'p1')).toEqual({ id: 'p1', name: 'Ramu' })
})

it('shows no icon for a thread outside any project or in an unknown one', () => {
  expect(threadProjectIcon(projects, NO_PROJECT)).toBeUndefined()
  expect(threadProjectIcon(projects, 'gone')).toBeUndefined()
})
