import { describe, expect, it } from 'vitest'
import { isGroupNamed, projectGroupDetails, projectGroupOf, projectGroups } from '../src/projectGroups'

const repository = 'github.com/acme/garden'
const on = (host: string, id: string, name: string, own: { repository?: string; root?: string } = {}) => ({
  host,
  project: { id, name, ...own },
})
const hostName = (host: string) => ({ mac: 'Desk', mini: 'Attic' })[host] ?? host
const ids = (groups: ReturnType<typeof projectGroups>) =>
  groups.map((group) => group.members.map((member) => `${member.host}:${member.project.id}`))

describe('projectGroups', () => {
  it('lists one repository on several hosts once, whatever each host calls it', () => {
    const groups = projectGroups([
      on('mac', 'p1', 'garden', { repository }),
      on('mini', 'p9', 'garden-app', { repository }),
    ])
    expect(ids(groups)).toEqual([['mac:p1', 'mini:p9']])
    expect(groups[0]!.name).toBe('garden')
    // A filter saved under the other host's name still means it.
    expect(isGroupNamed(groups[0]!, 'garden-app')).toBe(true)
    expect(projectGroupOf(groups)('mini', 'p9')).toBe(groups[0])
    expect(projectGroupOf(groups)('mac', 'p9')).toBeUndefined()
    expect(projectGroupDetails(groups, hostName).size).toBe(0)
  })

  it('never joins projects by name alone, such as when a host does not say its repository', () => {
    const groups = projectGroups([on('mac', 'p1', 'garden', { repository }), on('mini', 'p1', 'garden')])
    expect(ids(groups)).toEqual([['mac:p1'], ['mini:p1']])
    expect([...projectGroupDetails(groups, hostName).values()]).toEqual(['Desk', 'Attic'])
  })

  it('keeps several projects of one repository on a host apart, each with its namesake elsewhere', () => {
    const groups = projectGroups([
      on('mac', 'web', 'web', { repository }),
      on('mac', 'api', 'api', { repository }),
      on('mini', 'w', 'Web', { repository }),
    ])
    expect(ids(groups)).toEqual([['mac:web', 'mini:w'], ['mac:api']])
  })
})

it('tells groups of one name apart by host, then repository, then folder', () => {
  const details = (...placed: ReturnType<typeof on>[]) => [
    ...projectGroupDetails(projectGroups(placed), hostName).values(),
  ]
  const other = 'github.com/other/garden'
  expect(details(on('mac', 'a', 'garden', { repository }), on('mini', 'b', 'garden', { repository: other }))).toEqual([
    'Desk',
    'Attic',
  ])
  expect(details(on('mac', 'a', 'garden', { repository }), on('mac', 'b', 'garden', { repository: other }))).toEqual([
    repository,
    other,
  ])
  expect(
    details(on('mac', 'a', 'garden', { root: '/a/garden' }), on('mac', 'b', 'garden', { root: '/b/garden' })),
  ).toEqual(['/a/garden', '/b/garden'])
  // One of them is on both hosts, so the hosts alone would not tell which is which.
  expect(
    details(
      on('mac', 'a', 'garden', { repository, root: '/a/garden' }),
      on('mini', 'a', 'garden', { repository, root: '/a/garden' }),
      on('mini', 'b', 'garden', { root: '/b/garden' }),
    ),
  ).toEqual(['Desk, Attic · /a/garden', 'Attic · /b/garden'])
})
