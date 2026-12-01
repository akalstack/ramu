import { describe, expect, it, vi } from 'vitest'
import { copyLinkItems, editMenuItems } from '../src/main/editMenu'

const editFlags = {
  canUndo: false,
  canRedo: false,
  canCut: false,
  canCopy: true,
  canPaste: true,
  canDelete: false,
  canSelectAll: true,
  canEditRichly: false,
}

it('copies a web link as it is, and offers nothing for what is not one', () => {
  const copy = vi.fn()
  const [item] = copyLinkItems('https://example.com/a?b=1#c', copy)
  expect(item?.label).toBe('Copy link')
  ;(item!.click as () => void)()
  expect(copy).toHaveBeenCalledExactlyOnceWith('https://example.com/a?b=1#c')
  expect(copyLinkItems('', copy)).toEqual([])
  expect(copyLinkItems('file:///etc/hosts', copy)).toEqual([])
})

describe('native text context menu', () => {
  it('leaves unselected app surfaces to their own menus', () => {
    expect(editMenuItems({ isEditable: false, selectionText: '', editFlags })).toEqual([])
  })
  it('offers only copy for a transcript selection', () => {
    expect(editMenuItems({ isEditable: false, selectionText: 'Selected reply', editFlags })).toEqual([
      { role: 'copy', enabled: true },
    ])
  })
  it('uses editing capabilities so an empty field still offers paste', () => {
    const items = editMenuItems({ isEditable: true, selectionText: '', editFlags })
    expect(items.find((item) => item.role === 'paste')?.enabled).toBe(true)
    expect(items.find((item) => item.role === 'cut')?.enabled).toBe(false)
    expect(items.find((item) => item.role === 'undo')?.enabled).toBe(false)
    expect(items.find((item) => item.role === 'selectAll')?.enabled).toBe(true)
  })
})
