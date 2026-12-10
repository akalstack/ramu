import { expect, it } from 'vitest'
import { routeStale } from '../src/chat/routeStale'

it('keeps a routed send alive while the box clears or the next message is typed', () => {
  const place: { projectId: string | null; auto: boolean; selected: string } = {
    projectId: null,
    auto: true,
    selected: 'mac',
  }
  expect(routeStale(place, { ...place }, true)).toBe(false)
})

it('drops a routed send when the destination or host changes', () => {
  const place: { projectId: string | null; auto: boolean; selected: string } = {
    projectId: null,
    auto: true,
    selected: 'mac',
  }
  expect(routeStale(place, { ...place, selected: 'studio' }, true)).toBe(true)
  expect(routeStale(place, { ...place, projectId: 'ramu' }, true)).toBe(true)
})

it('treats every change as stale when nothing is being sent', () => {
  const place: { projectId: string | null; auto: boolean; selected: string } = {
    projectId: null,
    auto: true,
    selected: 'mac',
  }
  expect(routeStale(place, { ...place }, false)).toBe(true)
})
