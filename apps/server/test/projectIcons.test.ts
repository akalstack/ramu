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
const found = async (root: string) => (await detectProjectIcons(root))[0]?.path ?? null

describe('detecting a project icon', () => {
  it('finds nothing in a folder without icons', async () => {
    const root = tempDir()
    put(root, 'README.md', '# hi')
    expect(await found(root)).toBeNull()
    expect(await found(join(root, 'missing'))).toBeNull()
  })

  it('prefers the project root, then public, and a favicon over a logo, SVG over PNG', async () => {
    const root = tempDir()
    put(root, 'assets/logo.png', png())
    expect(await found(root)).toBe('assets/logo.png')
    put(root, 'public/favicon.png', png())
    expect(await found(root)).toBe('public/favicon.png')
    put(root, 'public/favicon.svg', svg())
    expect(await found(root)).toBe('public/favicon.svg')
    put(root, 'favicon.ico', Buffer.from([0, 0, 1, 0, 1, 0, 16, 16]))
    expect(await found(root)).toBe('favicon.ico')
  })

  it('skips wide wordmarks and files over the size bound', async () => {
    const root = tempDir()
    put(root, 'public/logo.svg', svg(400, 80))
    put(root, 'public/icon.png', png(64, 64, DETECT_MAX_BYTES))
    put(root, 'assets/icon.png', png(512, 512))
    expect(await found(root)).toBe('assets/icon.png')
  })

  it('skips SVG that could run script', async () => {
    const root = tempDir()
    put(root, 'favicon.svg', '<svg viewBox="0 0 10 10" onload="alert(1)"></svg>')
    put(root, 'public/icon.svg', svg())
    expect(await found(root)).toBe('public/icon.svg')
  })

  it('never follows a link out of the project', async () => {
    const root = tempDir()
    const outside = tempDir()
    put(outside, 'favicon.svg', svg())
    symlinkSync(join(outside, 'favicon.svg'), join(root, 'favicon.svg'))
    symlinkSync(outside, join(root, 'public'))
    expect(await found(root)).toBeNull()
    // A link that stays inside the project is fine.
    put(root, 'brand/mark.svg', svg())
    symlinkSync(join(root, 'brand/mark.svg'), join(root, 'icon.svg'))
    expect(await found(root)).toBe('icon.svg')
  })

  it("finds a monorepo app's icon and an Expo app.json icon", async () => {
    const root = tempDir()
    put(root, 'apps/web/public/favicon.svg', svg())
    expect(await found(root)).toBe('apps/web/public/favicon.svg')
    put(root, 'app.json', JSON.stringify({ expo: { icon: './art/appicon.png' } }))
    put(root, 'art/appicon.png', png(1024, 1024))
    expect(await found(root)).toBe('art/appicon.png')
  })

  it('lists several candidates, best first', async () => {
    const root = tempDir()
    put(root, 'public/favicon.svg', svg())
    put(root, 'public/logo.png', png())
    expect((await detectProjectIcons(root, 5)).map((entry) => entry.path)).toEqual([
      'public/favicon.svg',
      'public/logo.png',
    ])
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

  it('keeps a detection until something it looked at changes', async () => {
    const { folder, icons, tick } = setup()
    put(folder, 'public/logo.png', png())
    expect(await icons.info('p1')).toMatchObject({ source: 'detected', path: 'public/logo.png' })
    // A better icon in a folder it looked through shows once the detection is checked again.
    put(folder, 'public/favicon.svg', svg())
    expect(await icons.info('p1')).toMatchObject({ path: 'public/logo.png' })
    tick()
    const svgInfo = await icons.info('p1')
    expect(svgInfo).toMatchObject({ source: 'detected', path: 'public/favicon.svg' })
    // Nothing changed: the same answer, and the same key, so devices keep the image they have.
    tick()
    expect(await icons.info('p1')).toEqual(svgInfo)
    // The icon file itself changing gives a new key.
    put(folder, 'public/favicon.svg', svg(48, 48) + ' ')
    tick()
    const changed = await icons.info('p1')
    expect(changed).toMatchObject({ path: 'public/favicon.svg' })
    expect(changed.key).not.toBe(svgInfo.key)
    expect((await icons.image('p1'))?.key).toBe(changed.key)
    // Removed: the next best one is found again.
    rmSync(join(folder, 'public', 'favicon.svg'))
    tick()
    expect(await icons.info('p1')).toMatchObject({ path: 'public/logo.png' })
  })

  it('looks again at once when the project moves to another folder', async () => {
    const first = tempDir()
    const second = tempDir()
    put(first, 'favicon.svg', svg())
    put(second, 'public/icon.png', png())
    let folder = first
    const icons = new ProjectIcons(
      () => join(tempDir(), 'project-icons'),
      () => folder,
      { get: <T>(_key: string, fallback: T) => fallback, set: () => {} },
      () => 1000,
    )
    expect(await icons.info('p1')).toMatchObject({ path: 'favicon.svg' })
    folder = second
    expect(await icons.info('p1')).toMatchObject({ path: 'public/icon.png' })
  })

  it('shows the detected icon, then initials, then a chosen image, and resets to detected', async () => {
    const { folder, dir, icons: i2, tick } = setup()
    expect(await i2.info('p1')).toEqual({ source: 'none', key: '' })
    put(folder, 'public/favicon.svg', svg())
    // What was found is trusted for a short while, then the folder is looked at again.
    expect((await i2.info('p1')).source).toBe('none')
    tick()
    const info = await i2.info('p1')
    expect(info).toMatchObject({ source: 'detected', path: 'public/favicon.svg', mime: 'image/svg+xml' })
    expect((await i2.image('p1'))?.src.startsWith('data:image/svg+xml;base64,')).toBe(true)

    expect(await i2.set('p1', { kind: 'initials' })).toEqual({ source: 'initials', key: '' })
    expect(await i2.image('p1')).toBeNull()

    const uploaded = await i2.set('p1', { kind: 'upload', mime: 'image/png', data: png().toString('base64') })
    expect(uploaded.source).toBe('custom')
    expect((await i2.image('p1'))?.src.startsWith('data:image/png;base64,')).toBe(true)
    const again = await i2.set('p1', { kind: 'upload', mime: 'image/png', data: png(32, 32).toString('base64') })
    expect(again.key).not.toBe(uploaded.key)

    tick()
    expect((await i2.set('p1', { kind: 'detected' })).source).toBe('detected')
    expect(existsSync(join(dir, 'p1.icon'))).toBe(false)
  })

  it('copies an image from the project, so moving the file keeps the icon', async () => {
    const { folder, icons } = setup()
    put(folder, 'design/mark.png', png())
    expect((await icons.set('p1', { kind: 'file', path: 'design/mark.png' })).source).toBe('custom')
    rmSync(join(folder, 'design'), { recursive: true })
    expect((await icons.info('p1')).source).toBe('custom')
  })

  it('refuses images that are too large, not images, of another type, or outside the project', async () => {
    const { folder, icons } = setup()
    const big = png(64, 64, PROJECT_ICON_MAX_BYTES).toString('base64')
    await expect(icons.set('p1', { kind: 'upload', mime: 'image/png', data: big })).rejects.toThrow(/too large/)
    await expect(
      icons.set('p1', { kind: 'upload', mime: 'image/png', data: Buffer.from('hello').toString('base64') }),
    ).rejects.toThrow(/PNG, JPEG/)
    await expect(
      icons.set('p1', { kind: 'upload', mime: 'image/jpeg', data: png().toString('base64') }),
    ).rejects.toThrow(/PNG, JPEG/)
    await expect(icons.set('p1', { kind: 'upload', mime: 'image/png', data: 'not base64!' })).rejects.toThrow()
    const outside = tempDir()
    put(outside, 'secret.png', png())
    await expect(icons.set('p1', { kind: 'file', path: join(outside, 'secret.png') })).rejects.toThrow(
      /inside the repository/,
    )
    await expect(icons.set('p1', { kind: 'file', path: '../secret.png' })).rejects.toThrow(/inside the repository/)
    symlinkSync(join(outside, 'secret.png'), join(folder, 'link.png'))
    await expect(icons.set('p1', { kind: 'file', path: 'link.png' })).rejects.toThrow(/inside the repository/)
    expect((await icons.info('p1')).source).toBe('none')
  })

  it("forgets a removed project's choice and its copy", async () => {
    const { dir, icons } = setup()
    await icons.set('p1', { kind: 'upload', mime: 'image/png', data: png().toString('base64') })
    icons.forget('p1')
    expect(existsSync(join(dir, 'p1.icon'))).toBe(false)
    expect((await icons.info('p1')).source).toBe('none')
  })
})
