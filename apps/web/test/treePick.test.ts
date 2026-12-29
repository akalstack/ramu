// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import type { KeyboardEvent } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import type { DirEntry } from '@ramu/shared/types'
import { useTreePick } from '../src/sidebar/explorer/treePick'

afterEach(cleanup)

const entry = (path: string, kind: 'file' | 'dir' = 'file'): DirEntry => ({
  name: path.slice(path.lastIndexOf('/') + 1),
  path,
  kind,
})
const listed: Record<string, DirEntry[]> = {
  'tmp/out': [entry('tmp/out/logs', 'dir'), entry('tmp/out/a.md'), entry('tmp/out/b.md')],
  'tmp/out/logs': [entry('tmp/out/logs/run.log')],
}
const plain = { metaKey: false, ctrlKey: false, shiftKey: false }
const press = (key: string, held = {}) =>
  ({ key, ...plain, ...held, preventDefault: vi.fn() }) as unknown as KeyboardEvent
const tree = () => {
  const toggle = vi.fn()
  const { result } = renderHook(() =>
    useTreePick({
      repoId: 'host-files',
      root: 'tmp/out',
      entriesOf: (dir) => listed[dir],
      open: new Set(['tmp/out', 'tmp/out/logs']),
      toggle,
    }),
  )
  return { pick: result, toggle }
}

it('picks a run of rows with ⇧ and adds or takes off one with ⌘, under a heading that is not the root', () => {
  const { pick } = tree()
  act(() => void pick.current.pickRow(entry('tmp/out/logs/run.log'), plain))
  act(() => void expect(pick.current.pickRow(entry('tmp/out/b.md'), { ...plain, shiftKey: true })).toBe(true))
  expect(pick.current.picked).toEqual(['tmp/out/logs/run.log', 'tmp/out/a.md', 'tmp/out/b.md'])
  act(() => void pick.current.pickRow(entry('tmp/out/a.md'), { ...plain, metaKey: true }))
  expect(pick.current.pickedEntries.map((item) => item.name)).toEqual(['run.log', 'b.md'])
})

it('keeps the picked rows for a menu or a drag of one of them, and picks another row alone', () => {
  const { pick } = tree()
  act(() => pick.current.onPickKey(press('a', { metaKey: true })) as unknown as void)
  expect(pick.current.picked).toHaveLength(4)
  act(() => pick.current.pickForMenu(entry('tmp/out/a.md')))
  expect(pick.current.picked).toHaveLength(4)
  act(() => void expect(pick.current.pickForDrag(entry('tmp/out/a.md'))).toHaveLength(4))
  act(() => pick.current.pick(['tmp/out/b.md']))
  act(() => pick.current.pickForMenu(entry('tmp/out/a.md')))
  expect(pick.current.picked).toEqual(['tmp/out/a.md'])
})

it('moves with the arrows, and stops at the heading', () => {
  const { pick, toggle } = tree()
  act(() => void pick.current.onPickKey(press('ArrowDown')))
  expect(pick.current.picked).toEqual(['tmp/out/logs'])
  act(() => void pick.current.onPickKey(press('ArrowDown')))
  act(() => void pick.current.onPickKey(press('ArrowDown', { shiftKey: true })))
  expect(pick.current.picked).toEqual(['tmp/out/logs/run.log', 'tmp/out/a.md'])
  act(() => pick.current.pick(['tmp/out/logs/run.log']))
  act(() => void pick.current.onPickKey(press('ArrowLeft')))
  expect(pick.current.picked).toEqual(['tmp/out/logs'])
  act(() => pick.current.pick(['tmp/out/a.md']))
  act(() => void pick.current.onPickKey(press('ArrowLeft')))
  expect(pick.current.picked).toEqual(['tmp/out/a.md'])
  act(() => pick.current.pick(['tmp/out/logs']))
  act(() => void pick.current.onPickKey(press('ArrowLeft')))
  expect(toggle).toHaveBeenCalledWith('tmp/out/logs')
})
