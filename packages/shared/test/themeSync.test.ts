import { describe, expect, it } from 'vitest'
import { randomBytes } from 'node:crypto'
import type { BackupSlotInfo } from '../src/account'
import { fromBase64, newBackupKey, pictureId } from '../src/accountCrypto'
import { DEFAULT_THEME, type RamuTheme } from '../src/theme'
import {
  EMPTY_LIBRARY,
  isThemeSyncSlot,
  mergeLibraries,
  syncThemeLibrary,
  type SlotTransport,
  type SyncedLibrary,
} from '../src/themeSync'

const random = (length: number) => new Uint8Array(randomBytes(length))
const theme = (id: string, name = id): RamuTheme => ({ ...DEFAULT_THEME, id, name })
const library = (themes: [string, number][], removed: [string, number][] = []): SyncedLibrary => ({
  themes: themes.map(([id, at]) => ({ theme: theme(id), at })),
  removed: removed.map(([id, at]) => ({ id, at })),
  pictures: {},
})

/** The account service as the devices see it: slots with their newest version first. */
function account() {
  const slots = new Map<string, { label: Uint8Array; versions: Uint8Array[] }>()
  const transport: SlotTransport = {
    list: async () =>
      [...slots.entries()].map(([slot, entry]): BackupSlotInfo => ({
        slot,
        kind: 'host',
        label: Buffer.from(entry.label).toString('base64'),
        versions: entry.versions.map((_, index) => ({ id: String(index), size: 0, createdAt: 0 })).reverse(),
      })),
    get: async (slot, version) => slots.get(slot)!.versions[Number(version)]!,
    put: async (slot, sealed, label) => {
      const entry = slots.get(slot) ?? { label, versions: [] }
      entry.versions.push(sealed)
      slots.set(slot, entry)
    },
  }
  return { slots, transport }
}

describe('theme library sync', () => {
  it('keeps the newer copy of a theme and honors removals made after it was kept', () => {
    const merged = mergeLibraries(
      library([
        ['a', 1],
        ['b', 5],
      ]),
      library(
        [['a', 3]],
        [
          ['b', 4],
          ['c', 9],
        ],
      ),
    )
    expect(merged.themes.map((entry) => [entry.theme.id, entry.at])).toEqual([
      ['b', 5],
      ['a', 3],
    ])
    expect(mergeLibraries(library([['b', 2]]), library([], [['b', 4]])).themes).toEqual([])
  })

  it('merges in either order to the same library', () => {
    const one = library(
      [
        ['a', 1],
        ['b', 2],
      ],
      [['c', 3]],
    )
    const two = library([
      ['c', 1],
      ['b', 4],
    ])
    expect(mergeLibraries(one, two)).toEqual(mergeLibraries(two, one))
  })

  it('carries themes and their pictures between two devices through sealed slots only', async () => {
    const key = newBackupKey(random)
    const { slots, transport } = account()
    const bytes = random(400 * 1024)
    const id = pictureId(bytes)
    const pictured: RamuTheme = { ...theme('pictured'), icons: { Plus: { image: id, mode: 'color' } } }

    const first = await syncThemeLibrary(
      transport,
      key,
      random,
      { ...EMPTY_LIBRARY, themes: [{ theme: pictured, at: 1 }] },
      { has: (wanted) => wanted === id, bytes: (wanted) => (wanted === id ? bytes : null) },
    )
    expect(first.library.pictures[id]).toEqual({ parts: 3 })
    // Nothing on the service names a theme or a picture.
    for (const [slot, entry] of slots) {
      expect(slot).not.toContain(id)
      expect(Buffer.from(entry.versions[0]!).includes(Buffer.from('pictured'))).toBe(false)
      expect(isThemeSyncSlot(key, slot, entry.label)).toBe(true)
    }

    const second = await syncThemeLibrary(transport, key, random, EMPTY_LIBRARY, {
      has: () => false,
      bytes: () => null,
    })
    expect(second.library.themes.map((entry) => entry.theme.id)).toEqual(['pictured'])
    expect(Buffer.from(second.arrived[id]!).equals(Buffer.from(bytes))).toBe(true)

    // A round with nothing new uploads nothing.
    const uploads = [...slots.values()].reduce((total, entry) => total + entry.versions.length, 0)
    await syncThemeLibrary(transport, key, random, second.library, {
      has: (wanted) => wanted === id,
      bytes: (wanted) => (wanted === id ? bytes : null),
    })
    expect([...slots.values()].reduce((total, entry) => total + entry.versions.length, 0)).toBe(uploads)
  })

  it('tells settings backups apart from theme slots', () => {
    const key = newBackupKey(random)
    expect(isThemeSyncSlot(key, 'slot', fromBase64('AAAA'))).toBe(false)
  })
})
