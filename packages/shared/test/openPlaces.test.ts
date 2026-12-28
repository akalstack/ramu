import { expect, it } from 'vitest'
import { OPEN_PLACES, openPlaces, openSection, type FilledPlace } from '../src/chat/openPlaces'

const nothing = new Set<FilledPlace>()
const thread = { threads: false, files: true, git: true, browser: true, session: true, has: nothing }
const used = ['files', 'terminal', 'browser', 'computer', 'device', 'aside']

it('lists a thread’s own places, and what it made once there is some', () => {
  expect(openPlaces(thread)).toEqual(['changes', 'sources', ...used])
  const has = new Set<FilledPlace>(['routines', 'agents', 'pulls', 'outputs'])
  expect(openPlaces({ ...thread, has })).toEqual([
    'pulls',
    'changes',
    'outputs',
    'agents',
    'routines',
    'sources',
    ...used,
  ])
})

it('leads a project with its threads', () => {
  expect(openPlaces({ ...thread, threads: true, has: new Set(['pulls', 'outputs', 'agents', 'routines']) })).toEqual(
    OPEN_PLACES,
  )
})

it('leaves out files, commands and screens on a view-only device, whose host refuses them', () => {
  expect(openPlaces({ ...thread, files: false, browser: false, has: new Set(['pulls']) })).toEqual([
    'pulls',
    'sources',
    'aside',
  ])
})

it('has only the checkout before a conversation starts', () => {
  expect(openPlaces({ ...thread, session: false })).toEqual(['changes', 'files', 'terminal', 'browser'])
})

it('has no Changes in a folder without Git', () => {
  expect(openPlaces({ ...thread, git: false })).toEqual(['sources', ...used])
})

it('keeps what the work made apart from what it works with', () => {
  const sections = OPEN_PLACES.map(openSection)
  expect(sections).toEqual([...sections].sort((a, b) => (a === b ? 0 : a === 'made' ? -1 : 1)))
  expect(openSection('sources')).toBe('made')
  expect(openSection('device')).toBe('used')
})
