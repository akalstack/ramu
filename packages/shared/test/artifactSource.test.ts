import { expect, it } from 'vitest'
import { pageServiceQuery, parseDocSource } from '../src/artifactSource'
import { artifactKind, editableSource } from '../src/artifacts'

it('reads a doc and says what is wrong with one that does not fit', () => {
  expect(parseDocSource('# Plan')).toBe('# Plan')
  expect(() => parseDocSource(undefined)).toThrow('Write the doc as Markdown in source.')
  expect(() => parseDocSource('  ')).toThrow('Write the doc as Markdown in source.')
  expect(() => parseDocSource('x'.repeat(200_001))).toThrow('A doc is at most 200 KB of Markdown.')
})

it('opens each Ramu 1 kind as a Page or a Doc', () => {
  expect(artifactKind('doc')).toBe('doc')
  expect(artifactKind('diagram')).toBe('doc')
  for (const kind of ['page', 'app', 'slides', 'dashboard', 'design', 'motion', 'card', 'podcast', undefined])
    expect(artifactKind(kind)).toBe('page')
})

it('lets the person type into a doc only', () => {
  const files = [{ path: 'document.md', content: '# Plan' }]
  expect(editableSource({ reference: { kind: 'doc' }, files })).toBe('# Plan')
  expect(editableSource({ reference: {}, files })).toBeNull()
})

it('takes a page query to any connector data source, with its own fields and the columns it wants', () => {
  const query = (fields: Record<string, unknown>) => pageServiceQuery.parse({ columns: ['Time', 'Value'], ...fields })
  expect(query({ id: 'grafana', datasource: 'prom', query: { expr: 'sum(up)' } })).toEqual({
    id: 'grafana',
    datasource: 'prom',
    query: { expr: 'sum(up)' },
    columns: ['Time', 'Value'],
  })
  expect(() => query({ id: 'Grafana!' })).toThrow('Name a data source such as grafana.')
  expect(() =>
    query({ id: 'grafana', ...Object.fromEntries(Array.from({ length: 22 }, (_, n) => [`f${n}`, n])) }),
  ).toThrow('at most 20 fields')
})
