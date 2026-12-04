import { expect, it } from 'vitest'
import type { Project } from '@ramu/shared/types'
import { projectToOpen } from '../src/work/projectHost'

const sources = [
  { host: 'mini', projects: [{ id: 'p-mini', name: 'shop' } as Project] },
  { host: 'mac', projects: [{ id: 'p-mac', name: 'shop' } as Project, { id: 'b', name: 'blog' } as Project] },
  { host: 'away', projects: [{ id: 'p-away', name: 'docs' } as Project] },
]
const connected = (host: string) => host !== 'away'

it('opens a project filtered in Work on the host on screen when it has it', () => {
  expect(projectToOpen(sources, 'shop', 'mac', connected)).toEqual({ host: 'mac', projectId: 'p-mac' })
})

it('falls back to a connected host that has the project, then to any host that lists it', () => {
  expect(projectToOpen(sources, 'shop', 'away', connected)).toEqual({ host: 'mini', projectId: 'p-mini' })
  expect(projectToOpen(sources, 'docs', 'mac', connected)).toEqual({ host: 'away', projectId: 'p-away' })
})

it('offers nothing for a name no host has', () => {
  expect(projectToOpen(sources, 'gone', 'mac', connected)).toBeUndefined()
})
