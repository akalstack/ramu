import { expect, it, vi } from 'vitest'

vi.mock('../src/deviceStorage', () => ({ deviceStorage: {} }))
import { hostOrders, orderGroups, projectGroups } from '../src/sidebar/projectsByHost'

const project = (id: string, repository?: string) => ({ id, name: id, root: null, createdAt: 0, repository })

const hosts = (groups: ReturnType<typeof projectGroups>) =>
  groups.map((group) => [group.name, group.members.map((member) => `${member.host}/${member.project.id}`)])

it('lists every host’s projects once, merging a repository several hosts have into the first host’s place', () => {
  const groups = projectGroups([
    { host: 'mini', projects: [project('ramu', 'github.com/a/ramu'), project('notes')] },
    { host: 'mac', projects: [project('only', 'github.com/a/only'), project('ramu-mac', 'github.com/a/ramu')] },
  ])
  expect(hosts(groups)).toEqual([
    ['ramu', ['mini/ramu', 'mac/ramu-mac']],
    ['notes', ['mini/notes']],
    ['only', ['mac/only']],
  ])
})

it('keeps projects without a remote apart even when their IDs match on two hosts', () => {
  const groups = projectGroups([
    { host: 'mini', projects: [project('scratch')] },
    { host: 'mac', projects: [project('scratch')] },
  ])
  expect(hosts(groups)).toEqual([
    ['scratch', ['mini/scratch']],
    ['scratch', ['mac/scratch']],
  ])
})

it('keeps the order dropped on this device, with projects not placed yet after it, and each host follows it', () => {
  const groups = projectGroups([
    { host: 'mini', projects: [project('ramu', 'github.com/a/ramu'), project('notes')] },
    { host: 'mac', projects: [project('only'), project('ramu-mac', 'github.com/a/ramu'), project('new')] },
  ])
  const ordered = orderGroups(groups, ['host:mac:only', groups[0]!.key, 'gone'])
  expect(hosts(ordered).map(([name]) => name)).toEqual(['only', 'ramu', 'notes', 'new'])
  expect([...hostOrders(ordered)]).toEqual([
    ['mac', ['only', 'ramu-mac', 'new']],
    ['mini', ['ramu', 'notes']],
  ])
})
