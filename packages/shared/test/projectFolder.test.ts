import { expect, it } from 'vitest'
import { folderProblem, folderSizeText, keptText, restoredText, trashKeepText } from '../src/projectFolder'

const say = (text: string, values: Record<string, string | number> = {}) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key]))

it('says how much a folder holds and how long the trash keeps it', () => {
  expect(folderSizeText({ files: 1, bytes: 2 * 1024 ** 2 }, say)).toBe('1 file, 2 MB')
  expect(folderSizeText({ files: 5000, bytes: 3 * 1024 ** 2, more: true }, say)).toBe('more than 5000 files, 3 MB')
  expect(trashKeepText(30, say)).toBe('You can restore it from Storage for 30 days.')
  expect(trashKeepText(1, say)).toBe('You can restore it from Storage for 1 day.')
  expect(trashKeepText(0, say)).toBe('You can restore it from Storage until Ramu’s trash is emptied.')
})

it('says why a folder stays, with what keeps it when that has a name', () => {
  expect(keptText({ name: 'Taxes', kept: 'command', by: 'vite' }, say)).toBe(
    'Its folder “Taxes” stays: vite is running in it.',
  )
  expect(keptText({ name: 'Taxes', kept: 'command' }, say)).toBe(
    'Its folder “Taxes” stays: a command is running in it.',
  )
})

it('reports a failed move with the path, and a folder that stayed against the choice', () => {
  const outcome = { path: '/r/Taxes', name: 'Taxes' }
  expect(folderProblem({ ...outcome, state: 'failed', error: 'EACCES' }, undefined, say)).toBe(
    'The folder could not be moved to the trash and is still at /r/Taxes: EACCES',
  )
  expect(folderProblem({ ...outcome, state: 'kept', kept: 'thread', by: 'Helper' }, 'trash', say)).toBe(
    'Its folder “Taxes” stays: Helper works in it.',
  )
  expect(folderProblem({ ...outcome, state: 'kept' }, 'keep', say)).toBeNull()
  expect(folderProblem({ ...outcome, state: 'trashed', stepId: 's' }, 'trash', say)).toBeNull()
  // An older host answers nothing.
  expect(folderProblem(undefined, 'trash', say)).toBeNull()
})

it('says where a restored folder is, or what is in its way', () => {
  expect(restoredText({ state: 'restored', path: '/r/Taxes' }, say)).toBe('Folder restored to /r/Taxes')
  expect(restoredText({ state: 'taken', path: '/r/Taxes' }, say)).toContain('something else is at /r/Taxes now')
})
