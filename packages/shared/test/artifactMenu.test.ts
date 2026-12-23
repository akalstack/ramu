import { describe, expect, it } from 'vitest'
import { artifactMenu, deleteArtifactFacts, type ArtifactMenuFacts } from '../src/artifactMenu'
import { indonesian } from '../src/locales/id'

const facts = (own: Partial<ArtifactMenuFacts> = {}): ArtifactMenuFacts => ({
  platform: 'phone',
  surface: 'artifact',
  viewOnly: false,
  pinned: false,
  ...own,
})
const actions = (own: Partial<ArtifactMenuFacts> = {}) =>
  artifactMenu(facts(own)).map((group) => group.map((item) => item.action))
const flat = (own: Partial<ArtifactMenuFacts> = {}) => actions(own).flat()

describe('the one artifact menu', () => {
  it('lists a row’s actions, with Delete last and apart', () => {
    for (const platform of ['phone', 'desktop'] as const)
      expect(actions({ platform, surface: 'list' })).toEqual([
        ['open'],
        ['settings', 'rename', 'pin'],
        ['share', 'duplicate'],
        ['delete'],
      ])
    expect(artifactMenu(facts()).at(-1)).toEqual([{ action: 'delete', label: 'Delete artifact…', danger: true }])
  })

  it('keeps the same actions in the same order on the desktop and the phone', () => {
    const everything = { pinned: true, live: 'current' as const }
    const desktop = flat({ ...everything, platform: 'desktop', window: true, app: 'installable' })
    const phone = flat({ ...everything, app: 'installable' })
    const both = (list: string[], other: string[]) => list.filter((action) => other.includes(action))
    expect(both(desktop, phone)).toEqual(both(phone, desktop))
    // What only one has: the desktop's window and installed app, and what its toolbar holds.
    expect(desktop.filter((action) => !phone.includes(action))).toEqual(['window', 'app'])
    expect(phone.filter((action) => !desktop.includes(action))).toEqual(['edit', 'ask'])
  })

  it('offers reordering only for a pinned artifact', () => {
    expect(flat()).not.toContain('pin-earlier')
    expect(flat({ surface: 'list', pinned: true })).toEqual(expect.arrayContaining(['pin-earlier', 'pin-later']))
  })

  it('offers a view-only device and a share link nothing that changes the artifact', () => {
    const changes = ['rename', 'pin', 'duplicate', 'delete', 'publish', 'project', 'edit', 'ask']
    for (const own of [{ viewOnly: true }, { shareLink: true }])
      for (const surface of ['list', 'artifact'] as const)
        for (const platform of ['phone', 'desktop'] as const)
          expect(flat({ ...own, surface, platform }).filter((action) => changes.includes(action))).toEqual([])
    expect(flat({ viewOnly: true })).toEqual(['versions', 'export', 'share'])
    expect(flat({ shareLink: true })).toEqual(['export', 'share'])
  })

  it('has Indonesian for every label and for what deleting takes', () => {
    const labels = (['list', 'artifact'] as const).flatMap((surface) =>
      (['phone', 'desktop'] as const).flatMap((platform) =>
        artifactMenu(
          facts({ surface, platform, pinned: true, live: 'outdated', window: true, app: 'installed' }),
        ).flat(),
      ),
    )
    const missing = [...labels.map((item) => item.label), ...deleteArtifactFacts({ published: {} })].filter(
      (text) => !(text in indonesian),
    )
    expect(missing).toEqual([])
  })

  it('says a published site stays online only when there is one', () => {
    expect(deleteArtifactFacts({})).toHaveLength(1)
    expect(deleteArtifactFacts({ published: { url: 'x' } })[1]).toBe('Its published site stays online.')
  })
})
