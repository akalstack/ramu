import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { imageData, saveCopy, saveDownload, suggestedName } from '../src/main/attachmentActions'

let dir: string
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'ramu-save-'))))
afterEach(() => rmSync(dir, { recursive: true, force: true }))

it('takes only a picture as data, never another type or address', () => {
  expect(imageData('data:image/jpeg;base64,aGk=')).toEqual({ bytes: Buffer.from('hi'), extension: 'jpg' })
  for (const bad of ['data:text/html;base64,aGk=', 'https://example.com/a.png', 'file:///etc/hosts', '', null])
    expect(() => imageData(bad)).toThrow('Invalid image')
})

it('suggests a plain file name, whatever name it was given', () => {
  expect(suggestedName('../../.ssh/config')).toBe('config')
  expect(suggestedName('..\\..\\secret.txt')).toBe('secret.txt')
  expect(suggestedName('.bashrc')).toBe('bashrc')
  expect(suggestedName('A chart: sales', 'png')).toBe('A chart sales.png')
  expect(suggestedName('photo.jpeg', 'jpg')).toBe('photo.jpeg')
  expect(suggestedName('', 'png')).toBe('image.png')
})

it('saves a copy over an earlier file and leaves the kept one as it was', async () => {
  const kept = join(dir, 'kept.txt')
  const target = join(dir, 'exported.txt')
  writeFileSync(kept, 'original notes')
  writeFileSync(target, 'earlier')
  await saveCopy(kept, target)
  expect(readFileSync(target, 'utf8')).toBe('original notes')
  expect(readFileSync(kept, 'utf8')).toBe('original notes')
  await expect(saveCopy(join(dir, 'missing'), target)).rejects.toThrow()
  expect(readFileSync(target, 'utf8')).toBe('original notes')
  expect(readdirSync(dir).sort()).toEqual(['exported.txt', 'kept.txt'])
})

it('saves a whole download, and leaves an earlier file as it was when one fails or stops early', async () => {
  const target = join(dir, 'report.pdf')
  await saveDownload('http://host/file', target, async () => new Response('whole file'))
  expect(readFileSync(target, 'utf8')).toBe('whole file')
  writeFileSync(target, 'earlier')
  const refused = async () => new Response('no', { status: 404 })
  await expect(saveDownload('http://host/file', target, refused)).rejects.toThrow('404')
  const cut = async () => new Response('half', { headers: { 'content-length': '10' } })
  await expect(saveDownload('http://host/file', target, cut)).rejects.toThrow('stopped early')
  expect(readFileSync(target, 'utf8')).toBe('earlier')
  expect(existsSync(target) && readdirSync(dir)).toEqual(['report.pdf'])
})
