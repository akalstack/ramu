import { describe, expect, it, vi } from 'vitest'
import { artifactMenuEntries } from '../src/pages/artifactMenuEntries'

vi.mock('../src/ipc', () => ({ copyText: vi.fn() }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))

const facts = { platform: 'desktop' as const, surface: 'list' as const, viewOnly: false, pinned: false }
const nothing = () => {}
const all = {
  open: nothing,
  settings: nothing,
  rename: nothing,
  pin: nothing,
  share: nothing,
  duplicate: nothing,
  delete: nothing,
}

describe('the desktop artifact menu', () => {
  it('draws the shared menu, groups divided and Delete last', () => {
    const select = vi.fn()
    const entries = artifactMenuEntries(facts, { ...all, delete: select })
    expect(entries.map((entry) => ('label' in entry ? entry.label : '—'))).toEqual([
      'Open',
      '—',
      'Artifact settings…',
      'Rename…',
      'Pin to top',
      '—',
      'Copy link',
      'Duplicate',
      '—',
      'Delete artifact…',
    ])
    const last = entries.at(-1)
    expect(last).toMatchObject({ danger: true })
    if (last && 'onSelect' in last) last.onSelect?.()
    expect(select).toHaveBeenCalled()
  })

  it('has no Delete on a view-only device', () => {
    const entries = artifactMenuEntries({ ...facts, viewOnly: true }, all)
    expect(entries.map((entry) => entry.key)).not.toContain('delete')
  })
})
