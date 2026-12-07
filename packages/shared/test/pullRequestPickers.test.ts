import { describe, expect, it } from 'vitest'
import {
  allPickOptions,
  currentPick,
  filterPickOptions,
  labelColor,
  offersPick,
  pickChange,
  pickWrite,
  searchesPeople,
  togglePick,
  withFound,
  withPick,
} from '../src/pullRequestPickers'
import type { PullRequestCandidates } from '../src/types'

const candidates: PullRequestCandidates = {
  reviewers: [
    { login: 'ana', name: 'Ana Lima' },
    { login: 'bo', suggested: true },
    { login: 'acme/core', team: true },
  ],
  assignees: [{ login: 'ana' }],
  labels: [
    { name: 'bug', color: 'D73A4A', description: 'Something is wrong' },
    { name: 'ui', color: 'nope' },
  ],
  milestones: [{ id: '3', title: 'v1.2', dueOn: 1 }],
  current: { reviewers: ['cy'], assignees: [], labels: ['bug'], milestone: null },
}

describe('pull request pickers', () => {
  it('lists suggestions first, keeps chosen names the service did not list, and names people by login', () => {
    const options = allPickOptions('reviewers', candidates, currentPick('reviewers', candidates))
    expect(options.map((option) => option.value)).toEqual(['bo', 'cy', 'ana', 'acme/core'])
    expect(options.find((option) => option.value === 'ana')?.detail).toBe('Ana Lima')
    expect(allPickOptions('milestone', candidates, []).map((option) => option.label)).toEqual(['v1.2'])
  })

  it('adds people a search found past the listed page, once each, and asks the service only about people', () => {
    const found = withFound(candidates, 'reviewers', [{ login: 'ANA' }, { login: 'dee', name: 'Dee Park' }])
    expect(found.reviewers.map((person) => person.login)).toEqual(['ana', 'bo', 'acme/core', 'dee'])
    // What the search found is filtered the same way as what was listed.
    const shown = filterPickOptions('reviewers', allPickOptions('reviewers', found, []), 'park')
    expect(shown.map((option) => option.value)).toEqual(['dee', 'park'])
    expect(withFound(candidates, 'labels', [{ login: 'dee' }])).toBe(candidates)
    expect(withFound({ ...candidates, assignees: null }, 'assignees', [{ login: 'dee' }]).assignees).toBeNull()
    expect(searchesPeople('reviewers', ' @d')).toBe(false)
    expect(searchesPeople('assignees', 'de')).toBe(true)
    expect(searchesPeople('labels', 'bug')).toBe(false)
  })

  it('filters by every typed word, closest first, and offers a name typed by hand where one can be', () => {
    const options = allPickOptions('reviewers', candidates, [])
    // A display name finds its login; what was typed stays offered last, as a login the list may not hold.
    expect(filterPickOptions('reviewers', options, 'lima').map((option) => option.value)).toEqual(['ana', 'lima'])
    expect(filterPickOptions('reviewers', options, 'a').map((option) => option.value)[0]).toBe('ana')
    expect(filterPickOptions('reviewers', options, '@dee').at(-1)).toEqual({ value: 'dee', label: 'dee', custom: true })
    // A name already listed, in any case, is not offered twice; a milestone is never typed by hand.
    expect(filterPickOptions('reviewers', options, 'ANA').some((option) => option.custom)).toBe(false)
    expect(filterPickOptions('milestone', allPickOptions('milestone', candidates, []), 'v9')).toEqual([])
  })

  it('toggles several choices, or one milestone, and turns a change into the write the service takes', () => {
    expect(togglePick('labels', ['bug'], 'ui')).toEqual(['bug', 'ui'])
    expect(togglePick('labels', ['bug', 'ui'], 'BUG')).toEqual(['ui'])
    expect(togglePick('milestone', ['3'], '4')).toEqual(['4'])
    expect(togglePick('milestone', ['3'], '3')).toEqual([])
    expect(pickChange(['Ana'], ['ana', 'bo'])).toEqual({ add: ['bo'], remove: [] })
    expect(pickWrite('reviewers', ['cy'], ['bo'])).toEqual({ kind: 'reviewers', add: ['bo'], remove: ['cy'] })
    expect(pickWrite('labels', ['bug'], [])).toEqual({
      kind: 'update',
      update: { labels: { add: [], remove: ['bug'] } },
    })
    expect(pickWrite('milestone', [], ['3'])).toEqual({ kind: 'update', update: { milestone: '3' } })
    expect(pickWrite('milestone', ['3'], [])).toEqual({ kind: 'update', update: { milestone: null } })
    expect(pickWrite('assignees', ['ana'], ['ANA'])).toBeNull()
  })

  it('shows a change at once, offers only what the service has, and reads label colours safely', () => {
    expect(withPick(candidates, 'milestone', ['3']).current.milestone).toBe('3')
    expect(withPick(candidates, 'labels', []).current.labels).toEqual([])
    const bitbucket = { ...candidates, assignees: null, labels: null, milestones: null }
    expect(offersPick('reviewers', bitbucket)).toBe(true)
    expect(offersPick('labels', bitbucket)).toBe(false)
    expect(labelColor('D73A4A')).toBe('#d73a4a')
    expect(labelColor('nope')).toBeNull()
  })
})
