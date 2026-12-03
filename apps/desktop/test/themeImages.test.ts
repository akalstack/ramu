import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ThemeImages } from '../src/main/themeImages'

const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13])
const dataUrl = (type: string, bytes: Buffer) => `data:image/${type};base64,${bytes.toString('base64')}`
const dirs: string[] = []
const store = () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-theme-images-'))
  dirs.push(dir)
  return { dir, images: new ThemeImages(join(dir, 'images')) }
}
afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })))

describe('ThemeImages', () => {
  it('names a picture by the hash of its bytes and reads it back', () => {
    const { images } = store()
    const id = images.save(dataUrl('png', PNG))
    expect(id).toBe(createHash('sha256').update(PNG).digest('hex'))
    expect(images.read(id)).toBe(dataUrl('png', PNG))
    expect(images.save(dataUrl('png', PNG))).toBe(id)
  })

  it('refuses bytes that are not the picture kind they claim, and other data', () => {
    const { images, dir } = store()
    expect(() => images.save(dataUrl('jpeg', PNG))).toThrow()
    expect(() => images.save(dataUrl('svg+xml', Buffer.from('<svg/>')))).toThrow()
    expect(() => images.save('file:///etc/passwd')).toThrow()
    expect(readdirSync(dir)).toEqual([])
  })

  it('keeps SVG icons, which are only ever drawn as images', () => {
    const { images } = store()
    const svg = Buffer.from('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h1"/></svg>')
    const id = images.save(dataUrl('svg+xml', svg))
    expect(images.read(id)).toBe(dataUrl('svg+xml', svg))
    expect(() => images.save(dataUrl('svg+xml', Buffer.from('<html></html>')))).toThrow()
  })

  it('reads nothing for ids that are not hashes', () => {
    const { images } = store()
    expect(images.read('../../secret')).toBeNull()
    expect(images.read('a'.repeat(64))).toBeNull()
  })
})
