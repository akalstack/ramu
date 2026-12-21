import { describe, expect, it } from 'vitest'
import { projectGroupKey, repositoryIdentity, sameProjectOn } from '../src/repositoryIdentity'

describe('repositoryIdentity', () => {
  it('names one repository the same way however it was cloned', () => {
    const same = [
      'git@github.com:Akalstack/Ramu.git',
      'https://github.com/akalstack/ramu',
      'https://token@github.com/akalstack/ramu.git/',
      'ssh://git@github.com:22/akalstack/ramu.git',
      '  git://github.com/akalstack/ramu.git  ',
    ]
    for (const remote of same) expect(repositoryIdentity(remote)).toBe('github.com/akalstack/ramu')
    expect(repositoryIdentity('git@gitlab.example.com:group/sub/app.git')).toBe('gitlab.example.com/group/sub/app')
  })

  it('says nothing for a remote that names no host', () => {
    for (const remote of ['', '/srv/git/app.git', '../app', 'file:///srv/git/app.git', 'origin'])
      expect(repositoryIdentity(remote)).toBeNull()
  })
})

describe('projectGroupKey', () => {
  it('puts one repository’s projects together across hosts and leaves the rest under their host', () => {
    const repository = 'github.com/akalstack/ramu'
    expect(projectGroupKey('a', { id: 'p1', repository })).toBe(projectGroupKey('b', { id: 'p9', repository }))
    expect(projectGroupKey('a', { id: 'p1' })).not.toBe(projectGroupKey('b', { id: 'p1' }))
    expect(projectGroupKey('a', { id: 'p1', repository: null })).toBe('host:a:p1')
  })
})

it('finds the same project on another host by its repository, else by a name only one project has', () => {
  const there = [
    { id: 'b:ramu', name: 'ramu-fork', repository: 'github.com/akalstack/ramu' },
    { id: 'b:notes', name: 'notes' },
    { id: 'b:site-1', name: 'site' },
    { id: 'b:site-2', name: 'site' },
  ]
  expect(sameProjectOn({ name: 'ramu', repository: 'github.com/akalstack/ramu' }, there)?.id).toBe('b:ramu')
  // Of several there of that repository, the one of its name.
  const second = { id: 'b:second', name: 'ramu', repository: 'github.com/akalstack/ramu' }
  expect(sameProjectOn({ name: 'ramu', repository: second.repository }, [...there, second])?.id).toBe('b:second')
  expect(sameProjectOn({ name: 'notes' }, there)?.id).toBe('b:notes')
  // Two projects share the name, so neither is picked for the person.
  expect(sameProjectOn({ name: 'site' }, there)).toBeUndefined()
  expect(sameProjectOn({ name: 'elsewhere', repository: 'github.com/me/elsewhere' }, there)).toBeUndefined()
  expect(sameProjectOn(undefined, there)).toBeUndefined()
})
