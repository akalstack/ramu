import { describe, expect, it } from 'vitest'
import { escapePlace, pickedPlace, placeFor, sharedPlace, shownPlace } from '../src/lib/listDetail'
import {
  BESIDE_ITEMS,
  BESIDE_PULL_REQUEST,
  besideColumn,
  besideThreadList,
  CHAT_MIN,
  hasRoom,
  listRange,
  listWidth,
  toolsRoom,
} from '../src/workspace/paneSizes'

describe('a list and its detail where only one fits', () => {
  it('starts at the detail, or at the list when there is nothing else to show', () => {
    expect(placeFor('file:a', false).open).toBe(false)
    expect(placeFor('explorer', true).open).toBe(true)
  })

  it('goes to the file picked, back to the list on Escape, and then to the file again', () => {
    const list = placeFor('explorer', true)
    const file = placeFor('file:a', false, pickedPlace(list))
    expect(file.open).toBe(false)
    const back = escapePlace(file, false)!
    expect(back.open).toBe(true)
    const again = escapePlace(back, false)!
    expect(again.open).toBe(false)
    // Nothing of its own is left, so Escape goes on to what it did before.
    expect(escapePlace(again, false)).toBeNull()
  })

  it('closes the list on the file already shown', () => {
    const open = shownPlace(placeFor('file:a', false), true)
    expect(pickedPlace(open)).toMatchObject({ detail: 'file:a', open: false, picked: true })
  })

  it('has no way back from a tab that was not picked in the list', () => {
    const file = placeFor('file:a', false, pickedPlace(placeFor('explorer', true)))
    expect(escapePlace(placeFor('file:b', false, file), false)).toBeNull()
    // Files has nothing under its list to go to.
    expect(escapePlace(placeFor('explorer', true), true)).toBeNull()
  })
})

describe('a page of items', () => {
  it('shows both with room, and with room for one the item the person chose', () => {
    expect(sharedPlace(false, true, true)).toBe('list')
    expect(sharedPlace(true, true, false)).toBe('both')
    expect(sharedPlace(true, false, true)).toBe('detail')
    // Routines shows its first one beside the list by itself; alone, that would hide the list nobody left.
    expect(sharedPlace(true, false, false)).toBe('list')
  })

  it('leaves the open item its room from the width both show at', () => {
    for (const pane of ['items', 'beside'] as const)
      for (const keeps of [BESIDE_ITEMS, BESIDE_PULL_REQUEST]) {
        const { min } = listRange(pane)
        for (let width = min + keeps; width < 2600; width += 7)
          expect(Math.min(listWidth(pane, width), width - keeps)).toBeGreaterThanOrEqual(min)
      }
  })

  it('splits only where both sides read well, at each width a panel or page is likely to have', () => {
    const splits = (pane: 'items' | 'beside', keeps: number) =>
      [380, 480, 630, 820, 1100].filter((width) => hasRoom(undefined, width, listRange(pane).min + keeps))
    // Beside a project: its pull requests, its routines and its threads.
    expect(splits('beside', BESIDE_PULL_REQUEST)).toEqual([820, 1100])
    expect(splits('beside', BESIDE_ITEMS)).toEqual([820, 1100])
    expect(splits('beside', besideThreadList(null))).toEqual([820, 1100])
    // The pages of their own, whose list is wider.
    expect(splits('items', BESIDE_PULL_REQUEST)).toEqual([1100])
    expect(splits('items', BESIDE_ITEMS)).toEqual([820, 1100])
  })

  it('goes over to one of the two just under the limit, and comes back a little past it', () => {
    const limit = listRange('beside').min + BESIDE_PULL_REQUEST
    expect(limit).toBe(820)
    expect(hasRoom(true, limit, limit)).toBe(true)
    expect(hasRoom(true, limit - 1, limit)).toBe(false)
    expect(hasRoom(false, limit + 23, limit)).toBe(false)
    expect(hasRoom(false, limit + 24, limit)).toBe(true)
  })

  it('keeps the search readable beside its filters, and asks for nothing without any', () => {
    expect(toolsRoom(0)).toBe(0)
    expect(toolsRoom(200) - 200).toBeGreaterThanOrEqual(160)
  })
})

describe('the threads of a project beside the open one', () => {
  it('keeps its rows readable in what the conversation, and the thread’s own panel, leave', () => {
    expect(besideThreadList(null)).toBe(CHAT_MIN)
    for (const panel of [null, 'compact', 'wide'] as const) {
      const keeps = besideThreadList(panel)
      expect(keeps).toBeGreaterThanOrEqual(CHAT_MIN)
      for (let width = listRange('beside').min + keeps; width < 2600; width += 7)
        expect(Math.min(listWidth('beside', width), width - keeps)).toBeGreaterThanOrEqual(listRange('beside').min)
    }
  })
})

describe('where both start to fit', () => {
  const views = [{ kind: 'file' }, { kind: 'diff' }, { kind: 'scm' }, { kind: 'explorer' }] as const

  it('never lets the list lie over the detail', () => {
    for (const view of views) {
      const limit = besideColumn(view) + listRange('files').min
      for (let width = limit; width < 2000; width += 7) {
        const list = Math.min(listWidth('files', width), width - besideColumn(view))
        expect(list).toBeGreaterThanOrEqual(listRange('files').min)
        expect(width - list).toBeGreaterThanOrEqual(besideColumn(view))
      }
    }
  })

  it('does not flip back and forth around the limit', () => {
    const limit = besideColumn({ kind: 'file' }) + listRange('files').min
    let had = hasRoom(undefined, limit, limit)
    const answers = [limit - 1, limit, limit + 5, limit - 2, limit + 10, limit + 24].map(
      (width) => (had = hasRoom(had, width, limit)),
    )
    expect(answers).toEqual([false, false, false, false, false, true])
  })

  it('gives an open file and its list one panel sooner than a diff', () => {
    expect(besideColumn({ kind: 'file' })).toBeLessThan(besideColumn({ kind: 'diff' }))
  })
})
