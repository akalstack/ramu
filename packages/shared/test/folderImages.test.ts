import { describe, expect, it, vi } from 'vitest'
import { sortEntries } from '../src/workspace/explorer'
import { createImageLoader, folderImages, imagesAround, keepPlace } from '../src/workspace/folderImages'

describe('the pictures a folder steps through', () => {
  it('keeps the order the explorer shows, and only the images of that folder', () => {
    const shown = sortEntries(
      ['art/b.png', 'art/notes.md', 'art/A.jpg', 'art/.hidden.gif', 'art/clip.mp4', 'art/c.svg'].map((path) => ({
        name: path.slice(4),
        path,
        kind: 'file' as const,
      })),
    ).map((entry) => entry.path)
    expect(folderImages([...shown, 'art/old/d.png', 'e.png'], 'art/b.png')).toEqual(
      shown.filter((path) => /\.(png|jpg|gif|svg)$/.test(path)),
    )
    // A list the explorer does not sort by name, such as the scratchpad's newest first, stays as it is.
    expect(folderImages(['z.png', 'a.png', 'sub/b.png', 'run.log'], 'a.png')).toEqual(['z.png', 'a.png'])
  })

  it('reads the picture on screen and its neighbours, with none past the ends', () => {
    const images = ['a.png', 'b.png', 'c.png', 'd.png']
    expect(imagesAround(images, 'a.png')).toEqual(['a.png', 'b.png'])
    expect(imagesAround(images, 'c.png')).toEqual(['c.png', 'd.png', 'b.png'])
    expect(imagesAround(images, 'd.png')).toEqual(['d.png', 'c.png'])
    expect(imagesAround([], 'a.png')).toEqual(['a.png'])
  })

  it('holds the place of a picture that is deleted or renamed while it is on screen', () => {
    const before = ['a.png', 'b.png', 'c.png']
    expect(keepPlace(before, ['a.png', 'c.png'], 'b.png')).toEqual(before)
    expect(keepPlace(before, ['b.png', 'c.png'], 'a.png')).toEqual(before)
    expect(keepPlace(before, ['a.png', 'c.png', 'z.png'], 'b.png')).toEqual(['a.png', 'b.png', 'c.png', 'z.png'])
    // Once stepped away from, it is gone.
    expect(keepPlace(before, ['a.png', 'c.png'], 'c.png')).toEqual(['a.png', 'c.png'])
  })
})

describe('reading the pictures', () => {
  const setup = () => {
    const reads = new Map<string, { resolve(value: string): void; reject(error: Error): void; signal: AbortSignal }>()
    const read = vi.fn(
      (path: string, signal: AbortSignal) =>
        new Promise<string>((resolve, reject) => reads.set(path, { resolve, reject, signal })),
    )
    const loader = createImageLoader(read, () => {})
    const finish = async (path: string) => {
      reads.get(path)!.resolve(`bytes of ${path}`)
      await Promise.resolve()
    }
    return { loader, read, reads, finish, asked: () => read.mock.calls.map(([path]) => path) }
  }

  it('reads the neighbours after the picture on screen, and lets go of the rest', async () => {
    const { loader, reads, finish, asked } = setup()
    loader.want(['b', 'c', 'a'])
    expect(asked()).toEqual(['b'])
    await finish('b')
    expect(asked()).toEqual(['b', 'c', 'a'])
    loader.want(['f', 'g', 'e'])
    expect(loader.get('b')).toBeUndefined()
    expect(reads.get('c')!.signal.aborted).toBe(true)
  })

  it('never has more than two reads going, however fast the steps', async () => {
    const { loader, finish, asked } = setup()
    for (const path of ['a', 'b', 'c', 'd']) loader.want([path])
    expect(asked()).toEqual(['a', 'b'])
    await finish('a')
    expect(asked()).toEqual(['a', 'b', 'd'])
  })

  it('reads a changed file again, and a failed neighbour once it is looked at', async () => {
    const { loader, reads, finish, asked } = setup()
    loader.want(['a', 'b'])
    await finish('a')
    reads.get('b')!.reject(new Error('lost'))
    await Promise.resolve()
    loader.refresh('a')
    expect(loader.get('a')).toEqual({ value: 'bytes of a' })
    loader.want(['b', 'a'])
    expect(asked()).toEqual(['a', 'b', 'a', 'b'])
  })
})
