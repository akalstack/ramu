import { describe, expect, it } from 'vitest'
import { escapePlace, pickedPlace, placeFor, shownPlace } from '../src/lib/listDetail'
import { besideColumn, hasRoom, listRange, listWidth } from '../src/workspace/paneSizes'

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
