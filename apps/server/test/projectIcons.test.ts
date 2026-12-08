import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { PROJECT_ICON_MAX_BYTES } from '@ramu/shared/projectIcon'
import { DETECT_MAX_BYTES, detectProjectIcons, ProjectIcons } from '../src/workspace/projectIcons'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-icons-'))
  made.push(dir)
  return dir
}

const svg = (w = 32, h = 32) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><rect/></svg>`
/** A PNG header with the given size: enough for detection, which reads only the signature and the IHDR size. */
const png = (w = 64, h = 64, pad = 0) => {
  const bytes = Buffer.alloc(33 + pad)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes)
  bytes.writeUInt32BE(13, 8)
  bytes.write('IHDR', 12, 'latin1')
  bytes.writeUInt32BE(w, 16)
  bytes.writeUInt32BE(h, 20)
  return bytes
}
const put = (root: string, path: string, content: string | Buffer) => {
  mkdirSync(join(root, path, '..'), { recursive: true })
  writeFileSync(join(root, path), content)
}
const found = (root: string) => detectProjectIcons(root)[0]?.path ?? null

describe('detecting a project icon', () => {
  it('finds nothing in a folder without icons', () => {
    const root = tempDir()
    put(root, 'README.md', '# hi')
    expect(found(root)).toBeNull()
    expect(found(join(root, 'missing'))).toBeNull()
  })

  it('prefers the project root, then public, and a favicon over a logo, SVG over PNG', () => {
    const root = tempDir()
    put(root, 'assets/logo.png', png())
    expect(found(root)).toBe('assets/logo.png')
    put(root, 'public/favicon.png', png())
    expect(found(root)).toBe('public/favicon.png')
    put(root, 'public/favicon.svg', svg())
    expect(found(root)).toBe('public/favicon.svg')
    put(root, 'favicon.ico', Buffer.from([0, 0, 1, 0, 1, 0, 16, 16]))
    expect(found(root)).toBe('favicon.ico')
  })

  it('skips wide wordmarks and files over the size bound', () => {
    const root = tempDir()
    put(root, 'public/logo.svg', svg(400, 80))
    put(root, 'public/icon.png', png(64, 64, DETECT_MAX_BYTES))
    put(root, 'assets/icon.png', png(512, 512))
    expect(found(root)).toBe('assets/icon.png')
  })

  it('skips SVG that could run script', () => {
    const root = tempDir()
    put(root, 'favicon.svg', '<svg viewBox="0 0 10 10" onload="alert(1)"></svg>')
    put(root, 'public/icon.svg', svg())
    expect(found(root)).toBe('public/icon.svg')
  })

  it('never follows a link out of the project', () => {
    const root = tempDir()
    const outside = tempDir()
    put(outside, 'favicon.svg', svg())
    symlinkSync(join(outside, 'favicon.svg'), join(root, 'favicon.svg'))
    symlinkSync(outside, join(root, 'public'))
    expect(found(root)).toBeNull()
    // A link that stays inside the project is fine.
    put(root, 'brand/mark.svg', svg())
    symlinkSync(join(root, 'brand/mark.svg'), join(root, 'icon.svg'))
    expect(found(root)).toBe('icon.svg')
  })

  it("finds a monorepo app's icon and an Expo app.json icon", () => {
    const root = tempDir()
    put(root, 'apps/web/public/favicon.svg', svg())
    expect(found(root)).toBe('apps/web/public/favicon.svg')
    put(root, 'app.json', JSON.stringify({ expo: { icon: './art/appicon.png' } }))
    put(root, 'art/appicon.png', png(1024, 1024))
    expect(found(root)).toBe('art/appicon.png')
  })

  it('lists several candidates, best first', () => {
    const root = tempDir()
    put(root, 'public/favicon.svg', svg())
    put(root, 'public/logo.png', png())
    expect(detectProjectIcons(root, 5).map((entry) => entry.path)).toEqual(['public/favicon.svg', 'public/logo.png'])
  })
})

describe('changing a project icon', () => {
  const setup = () => {
    const folder = tempDir()
    const dir = join(tempDir(), 'project-icons')
    const state = new Map<string, unknown>()
    let now = 1000
    const icons = new ProjectIcons(
      () => dir,
      (id) => (id === 'p1' ? folder : null),
      {
        get: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
        set: (key, value) => void state.set(key, value),
      },
      () => now,
    )
    return { folder, dir, icons, tick: () => (now += 30_000) }
  }

  it('shows the detected icon, then initials, then a chosen image, and resets to detected', () => {
    const { folder, dir, icons: i2, tick } = setup()
    expect(i2.info('p1')).toEqual({ source: 'none', key: '' })
    put(folder, 'public/favicon.svg', svg())
    // What was found is trusted for a short while, then the folder is looked at again.
    expect(i2.info('p1').source).toBe('none')
    tick()
    const info = i2.info('p1')
    expect(info).toMatchObject({ source: 'detected', path: 'public/favicon.svg', mime: 'image/svg+xml' })
    expect(i2.image('p1')?.src.startsWith('data:image/svg+xml;base64,')).toBe(true)

    expect(i2.set('p1', { kind: 'initials' })).toEqual({ source: 'initials', key: '' })
    expect(i2.image('p1')).toBeNull()

    const uploaded = i2.set('p1', { kind: 'upload', mime: 'image/png', data: png().toString('base64') })
    expect(uploaded.source).toBe('custom')
    expect(i2.image('p1')?.src.startsWith('data:image/png;base64,')).toBe(true)
    const again = i2.set('p1', { kind: 'upload', mime: 'image/png', data: png(32, 32).toString('base64') })
    expect(again.key).not.toBe(uploaded.key)

    tick()
    expect(i2.set('p1', { kind: 'detected' }).source).toBe('detected')
    expect(existsSync(join(dir, 'p1.icon'))).toBe(false)
  })

  it('copies an image from the project, so moving the file keeps the icon', () => {
    const { folder, icons } = setup()
    put(folder, 'design/mark.png', png())
    expect(icons.set('p1', { kind: 'file', path: 'design/mark.png' }).source).toBe('custom')
    rmSync(join(folder, 'design'), { recursive: true })
    expect(icons.info('p1').source).toBe('custom')
  })

  it('refuses images that are too large, not images, of another type, or outside the project', () => {
    const { folder, icons } = setup()
    const big = png(64, 64, PROJECT_ICON_MAX_BYTES).toString('base64')
    expect(() => icons.set('p1', { kind: 'upload', mime: 'image/png', data: big })).toThrow(/too large/)
    expect(() =>
      icons.set('p1', { kind: 'upload', mime: 'image/png', data: Buffer.from('hello').toString('base64') }),
    ).toThrow(/PNG, JPEG/)
    expect(() => icons.set('p1', { kind: 'upload', mime: 'image/jpeg', data: png().toString('base64') })).toThrow(
      /PNG, JPEG/,
    )
    expect(() => icons.set('p1', { kind: 'upload', mime: 'image/png', data: 'not base64!' })).toThrow()
    const outside = tempDir()
    put(outside, 'secret.png', png())
    expect(() => icons.set('p1', { kind: 'file', path: join(outside, 'secret.png') })).toThrow(/inside the project/)
    expect(() => icons.set('p1', { kind: 'file', path: '../secret.png' })).toThrow(/inside the project/)
    symlinkSync(join(outside, 'secret.png'), join(folder, 'link.png'))
    expect(() => icons.set('p1', { kind: 'file', path: 'link.png' })).toThrow(/inside the project/)
    expect(icons.info('p1').source).toBe('none')
  })

  it("forgets a removed project's choice and its copy", () => {
    const { dir, icons } = setup()
    icons.set('p1', { kind: 'upload', mime: 'image/png', data: png().toString('base64') })
    icons.forget('p1')
    expect(existsSync(join(dir, 'p1.icon'))).toBe(false)
    expect(icons.info('p1').source).toBe('none')
  })
})
