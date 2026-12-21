import { expect, it, vi } from 'vitest'

vi.mock('../src/deviceStorage', () => ({ deviceStorage: {} }))
const { foldProject, projectFolded } = await import('../src/navigation/projectFolds')

const storage = (saved: Record<string, string> = {}) => {
  const values = new Map(Object.entries(saved))
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  }
}
const mac = { host: 'local', projectId: 'p1' }
const mini = { host: 'mini', projectId: 'p9' }
const group = 'repository:github.com/acme/garden'

it('carries over the fold a host’s project had on its own, until the group is opened', () => {
  const store = storage({ 'ramu.project-folded:mini\np9': '1' })
  expect(projectFolded(group, [mac, mini], store)).toBe(true)
  expect(projectFolded(group, [mac], store)).toBe(false)
  foldProject(group, [mac, mini], false, store)
  expect(projectFolded(group, [mac, mini], store)).toBe(false)
})

it('keeps the fold when a host stops or starts naming its repository', () => {
  const store = storage()
  foldProject(group, [mac, mini], true, store)
  expect(projectFolded(group, [mac], store)).toBe(true)
  expect(projectFolded('host:mini:p9', [mini], store)).toBe(true)
  expect(projectFolded('host:mini:other', [{ host: 'mini', projectId: 'other' }], store)).toBe(false)
})

it('saves under one key the desktop accepts, and reads past a damaged value', () => {
  const store = storage({ 'ramu.project-folds': 'nonsense' })
  expect(projectFolded(group, [mac], store)).toBe(false)
  foldProject(`${group}/ü+x`, [mac], true, store)
  expect([...store.values.keys()]).toEqual(['ramu.project-folds'])
  for (let index = 0; index < 500; index++) foldProject(`host:x:${index}`, [], true, store)
  expect(Object.keys(JSON.parse(store.values.get('ramu.project-folds')!) as object)).toHaveLength(400)
  expect(projectFolded('host:x:499', [], store)).toBe(true)
})
