import { expect, it } from 'vitest'
import { hasNoTrash, trashFiles } from '../src/workspace/trashFiles'

it('returns what stayed, and asks a host without a trash only once', async () => {
  expect(await trashFiles('mac', ['a', 'b'], async () => ({ left: ['b'] }))).toEqual(['b'])
  expect(hasNoTrash('mac')).toBe(false)
  expect(await trashFiles('server', ['a'], async (paths) => ({ left: paths, none: true }))).toEqual(['a'])
  expect(hasNoTrash('server')).toBe(true)
})

it('treats a service from before the trash as one without, and passes other failures on', async () => {
  const failing = (message: string) => async () => {
    throw new Error(message)
  }
  expect(await trashFiles('older', ['a'], failing('Unknown method files.trash'))).toEqual(['a'])
  expect(hasNoTrash('older')).toBe(true)
  await expect(trashFiles('busy', ['a'], failing('An agent is working here'))).rejects.toThrow('working here')
  expect(hasNoTrash('busy')).toBe(false)
})
