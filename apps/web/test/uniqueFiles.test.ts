import { expect, it } from 'vitest'
import { uniqueFiles } from '../src/composer/uniqueFiles'

const shot = (name: string, bytes = 'png', lastModified = 1_796_968_811_427) =>
  new File([bytes], name, { type: 'image/png', lastModified })

it('keeps one of a screenshot that a drop lists several times over', () => {
  // What Chromium hands the page for one macOS screenshot thumbnail: one path, the extras renamed "(n)".
  const files = [
    shot('Screenshot 2026-12-11 at 12.51.14.png'),
    shot('Screenshot 2026-12-11 at 12.51.14 (1).png'),
    shot('Screenshot 2026-12-11 at 12.51.14 (2).png'),
    shot('Screenshot 2026-12-11 at 12.51.14 (3).png'),
  ]
  const path = '/Users/me/Desktop/Screenshot 2026-12-11 at 12.51.14.png'
  expect(uniqueFiles(files, () => path)).toEqual([files[0]])
})

it('tells copies without a path apart from different files by name, size, type and time', () => {
  const files = [shot('Shot.png'), shot('Shot (1).png'), shot('Shot.png', 'other bytes'), shot('Other.png')]
  expect(uniqueFiles(files, () => '').map((file) => file.name)).toEqual(['Shot.png', 'Shot.png', 'Other.png'])
})

it('keeps different files that share a name but sit in different folders', () => {
  const files = [shot('notes.png'), shot('notes.png')]
  const paths = new Map(files.map((file, index) => [file, `/folder-${index}/notes.png`]))
  expect(uniqueFiles(files, (file) => paths.get(file)!)).toEqual(files)
})
