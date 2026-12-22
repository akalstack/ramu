import { describe, expect, it } from 'vitest'
import { isOldOfficeFile, mediaKind, mediaTypeOfName } from '../src/mediaFile'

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
    expect(mediaKind('report', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')).toBe('word')
    expect(mediaKind('clip.mp4', 'application/octet-stream')).toBe('video')
  })

  it('says null for files that are not media', () => {
    for (const name of ['notes.txt', 'archive.zip', 'Makefile', 'src/a.ts']) expect(mediaKind(name)).toBeNull()
    expect(mediaKind('data.bin', 'application/zip')).toBeNull()
    expect(mediaTypeOfName('x.unknown')).toBeNull()
  })
})

describe('Word and Excel files', () => {
  it('are documents of their own kind, whatever the case of the name', () => {
    for (const name of ['a.docx', 'b.DOCM', 'c.doc']) expect(mediaKind(name), name).toBe('word')
    for (const name of ['a.xlsx', 'b.XLSM', 'c.xls']) expect(mediaKind(name), name).toBe('sheet')
  })
  it('tells the old formats from the ones Ramu can read', () => {
    for (const name of ['a.doc', 'b.XLS']) expect(isOldOfficeFile(name), name).toBe(true)
    for (const name of ['a.docx', 'b.xlsx', 'doc', 'notes.md']) expect(isOldOfficeFile(name), name).toBe(false)
  })
  it('leaves CSV as text', () => expect(mediaKind('a.csv')).toBeNull())
})
