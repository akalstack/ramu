import { expect, it } from 'vitest'
import { parseDocSource } from '../src/artifactSource'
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
