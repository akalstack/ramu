import { describe, expect, it } from 'vitest'
import { mediaKind, mediaTypeOfName } from '../src/mediaFile'

describe('mediaKind', () => {
  it('knows every type the desktop previews, by name', () => {
    for (const [name, kind] of [
      ['a.PNG', 'image'],
      ['a.webp', 'image'],
      ['doc.pdf', 'pdf'],
      ['song.mp3', 'audio'],
      ['voice.m4a', 'audio'],
      ['clip.mov', 'video'],
      ['clip.webm', 'video'],
      ['scene.glb', 'model'],
      ['scene.gltf', 'model'],
    ] as const)
      expect(mediaKind(name), name).toBe(kind)
  })

  it('prefers the type an attachment carries, and falls back to the name for a generic one', () => {
    expect(mediaKind('recording', 'video/mp4')).toBe('video')
    expect(mediaKind('report', 'application/pdf')).toBe('pdf')
    expect(mediaKind('clip.mp4', 'application/octet-stream')).toBe('video')
  })

  it('says null for files that are not media', () => {
    for (const name of ['notes.txt', 'archive.zip', 'Makefile', 'src/a.ts']) expect(mediaKind(name)).toBeNull()
    expect(mediaKind('data.bin', 'application/zip')).toBeNull()
    expect(mediaTypeOfName('x.unknown')).toBeNull()
  })
})
