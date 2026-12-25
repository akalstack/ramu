import { describe, expect, it } from 'vitest'
import {
  activePullRequestView,
  deletePullRequestView,
  MAX_PULL_REQUEST_VIEWS,
  parsePullRequestViews,
  savePullRequestView,
  type PullRequestSavedView,
} from '../src/pullRequestViews'

const view = (id: string, name: string, extra: Partial<PullRequestSavedView> = {}): PullRequestSavedView => ({
  id,
  name,
  filter: 'open',
  repo: '',
  search: '',
  sort: 'updated',
  grouping: 'needs',
  hideDrafts: false,
  ...extra,
})

describe('saved pull request views', () => {
  it('reads back what was kept, dropping what is not a view and filling what an older one lacks', () => {
    expect(
      parsePullRequestViews([
        { id: 'a', name: '  My   reviews ', filter: 'review', sort: 'bogus' },
        { id: 'b', name: '' },
        { name: 'no id' },
        'nonsense',
      ]),
    ).toEqual([view('a', 'My reviews', { filter: 'review' })])
    expect(parsePullRequestViews(null)).toEqual([])
  })

  it('keeps a view saved on the old Needs you tab, as All open, with the rest of what it holds', () => {
    const old = {
      ...view('a', 'Mine in web', { repo: 'p/web', sort: 'oldest', hideDrafts: true }),
      filter: 'needs-you',
    }
    const [read] = parsePullRequestViews([old])
    expect(read).toEqual({ ...old, filter: 'open' })
    const { id: _id, name: _name, ...shown } = read!
    expect(activePullRequestView([read!], shown)?.id).toBe('a')
  })

  it('adds a view, replaces one by id in place, and replaces another of the same name', () => {
    let views = savePullRequestView([], view('a', 'Mine'))
    views = savePullRequestView(views, view('b', 'Reviews', { filter: 'review' }))
    views = savePullRequestView(views, view('a', 'Mine, oldest first', { sort: 'oldest' }))
    expect(views.map((entry) => [entry.id, entry.name])).toEqual([
      ['a', 'Mine, oldest first'],
      ['b', 'Reviews'],
    ])
    views = savePullRequestView(views, view('c', 'reviews', { filter: 'closed' }))
    expect(views.map((entry) => entry.id)).toEqual(['a', 'c'])
    expect(deletePullRequestView(views, 'a').map((entry) => entry.id)).toEqual(['c'])
  })

  it('refuses an unnamed view and more views than it keeps', () => {
    expect(() => savePullRequestView([], view('a', '   '))).toThrow('Name the view.')
    const full = Array.from({ length: MAX_PULL_REQUEST_VIEWS }, (_, i) => view(`v${i}`, `View ${i}`))
    expect(() => savePullRequestView(full, view('new', 'One more'))).toThrow('at most')
    expect(savePullRequestView(full, view('v1', 'Renamed'))[1]!.name).toBe('Renamed')
  })

  it('names the view the list shows, only when every choice matches', () => {
    const views = [view('a', 'Needs me'), view('b', 'Closed in web', { filter: 'closed', repo: 'p/web' })]
    const { id: _id, name: _name, ...state } = views[0]!
    expect(activePullRequestView(views, { ...state, search: '  ' })?.id).toBe('a')
    expect(activePullRequestView(views, { ...state, sort: 'oldest' })).toBeNull()
    expect(activePullRequestView(views, { ...state, filter: 'closed', repo: 'p/web' })?.id).toBe('b')
  })
})
