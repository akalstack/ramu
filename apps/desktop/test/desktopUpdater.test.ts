import { afterEach, expect, it, vi } from 'vitest'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import type { AppUpdateStatus } from '@ramu/shared/updates'

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (...args: any[]) => void>(),
  app: { isPackaged: true, getVersion: () => '0.2.0', relaunch: vi.fn(), quit: vi.fn() },
  updater: { on: vi.fn(), setFeedURL: vi.fn(), checkForUpdates: vi.fn(), quitAndInstall: vi.fn() },
}))
vi.mock('electron', () => ({ app: mocks.app, autoUpdater: mocks.updater }))
vi.mock('node:child_process', () => ({ spawnSync: () => ({ status: 0, stderr: 'TeamIdentifier=ABCDEFGHIJ' }) }))
import { DesktopUpdater, appImageStaging, updateMethod, type UpdateMethod } from '../src/main/desktopUpdater'
let directory = '',
  service: DesktopUpdater | undefined
const platform = process.platform
afterEach(() => {
  service?.close()
  service = undefined
  if (directory) rmSync(directory, { recursive: true, force: true })
  Object.defineProperty(process, 'platform', { value: platform })
  vi.clearAllMocks()
  mocks.handlers.clear()
})
const make = () => {
  Object.defineProperty(process, 'platform', { value: 'darwin' })
  directory = mkdtempSync(join(tmpdir(), 'ramu-native-updater-'))
  mocks.updater.on.mockImplementation((name, callback) => {
    mocks.handlers.set(name, callback)
  })
  service = new DesktopUpdater(directory, vi.fn())
  return service
}
const status = (version: string): AppUpdateStatus => ({
  currentVersion: '0.1.0',
  phase: 'ready',
  checkedAt: null,
  error: null,
  downloadedBytes: 3,
  release: {
    version,
    notesUrl: `https://github.com/akalstack/ramu/releases/tag/v${version}`,
    publishedAt: '2026-10-12T00:00:00Z',
    assetName: 'darwin-arm64-Ramu.zip',
    assetUrl: 'https://github.com/akalstack/ramu/releases/download/v0.3.0/Ramu.zip',
    checksumsUrl: 'https://github.com/akalstack/ramu/releases/download/v0.3.0/SHA256SUMS.txt',
    size: 3,
  },
})
it('never downgrades a newer app just because its retained daemon has an older version', async () => {
  await make().prepare(status('0.1.5'))
  expect(mocks.updater.checkForUpdates).not.toHaveBeenCalled()
  expect(mocks.updater.quitAndInstall).not.toHaveBeenCalled()
})
it('prepares the native update but only installs after an explicit user restart action', async () => {
  const updater = make()
  mkdirSync(join(directory, 'app-updates'))
  writeFileSync(join(directory, 'app-updates', 'darwin-arm64-Ramu.zip'), 'zip')
  await updater.prepare(status('0.3.0'))
  expect(mocks.updater.checkForUpdates).toHaveBeenCalledOnce()
  const feed = (await fetch(mocks.updater.setFeedURL.mock.calls[0]![0].url).then((response) => response.json())) as {
    name: string
    url: string
  }
  expect(feed.name).toBe('Ramu 0.3.0')
  expect(await fetch(feed.url).then((response) => response.text())).toBe('zip')
  mocks.handlers.get('update-downloaded')!()
  expect(updater.ready).toBe(true)
  expect(mocks.updater.quitAndInstall).not.toHaveBeenCalled()
  // The window-close quit has to stand aside before the windows close, or macOS installs without relaunching.
  expect(updater.installing).toBe(false)
  mocks.updater.quitAndInstall.mockImplementationOnce(() => expect(updater.installing).toBe(true))
  updater.install()
  expect(mocks.updater.quitAndInstall).toHaveBeenCalledOnce()
  // An install that fails after the windows closed starts Ramu again, once.
  mocks.handlers.get('error')!(new Error('signature') as never)
  expect(updater.installing).toBe(false)
  expect(mocks.app.relaunch).toHaveBeenCalledWith({ args: expect.arrayContaining(['--update-failed']) })
  expect(mocks.app.quit).toHaveBeenCalledOnce()
})
const staged = (name: string, body: string, version = '0.3.0'): AppUpdateStatus => {
  mkdirSync(join(directory, 'app-updates'), { recursive: true })
  writeFileSync(join(directory, 'app-updates', name), body)
  const base = status(version)
  return {
    ...base,
    release: {
      ...base.release!,
      assetName: name,
      size: body.length,
      sha256: createHash('sha256').update(body).digest('hex'),
    },
  }
}
const withMethod = (method: UpdateMethod) => {
  directory = mkdtempSync(join(tmpdir(), 'ramu-native-updater-'))
  mocks.updater.on.mockImplementation((name, callback) => {
    mocks.handlers.set(name, callback)
  })
  service = new DesktopUpdater(directory, vi.fn(), method)
  return service
}
it('picks how this app installs updates from its platform and where it runs', () => {
  const machine = { packaged: true, appImage: undefined, signed: () => true, exists: () => true, writable: () => true }
  const mac = '/Applications/Ramu.app/Contents/MacOS/Ramu'
  expect(updateMethod({ ...machine, platform: 'darwin', execPath: mac })).toEqual({ kind: 'zip', supported: true })
  expect(updateMethod({ ...machine, signed: () => false, platform: 'darwin', execPath: mac }).supported).toBe(false)
  const windows = 'C:\\Users\\a\\AppData\\Local\\ramu\\app-1.2.0\\Ramu.exe'
  const exists = vi.fn(() => true)
  expect(updateMethod({ ...machine, exists, platform: 'win32', execPath: windows })).toEqual({
    kind: 'squirrel',
    supported: true,
  })
  expect(exists).toHaveBeenCalledWith('C:\\Users\\a\\AppData\\Local\\ramu\\Update.exe')
  // Unpacked from a ZIP, Windows has no Squirrel to install with.
  expect(updateMethod({ ...machine, exists: () => false, platform: 'win32', execPath: windows }).supported).toBe(false)
  const appImage = '/home/a/Apps/Ramu.AppImage',
    mount = '/tmp/.mount_RamuX/Ramu'
  expect(updateMethod({ ...machine, appImage, platform: 'linux', execPath: mount })).toEqual({
    kind: 'appimage',
    supported: true,
    appImage,
  })
  // An AppImage in a folder this user cannot write to cannot replace itself.
  expect(
    updateMethod({ ...machine, appImage, writable: () => false, platform: 'linux', execPath: mount }).supported,
  ).toBe(false)
  expect(updateMethod({ ...machine, platform: 'linux', execPath: '/usr/lib/ramu/Ramu' })).toEqual({
    kind: 'package',
    supported: false,
  })
  // A Flatpak runs from /app, and `flatpak update` brings each release.
  expect(updateMethod({ ...machine, platform: 'linux', execPath: '/app/ramu/Ramu' })).toEqual({
    kind: 'package',
    supported: false,
  })
  expect(updateMethod({ ...machine, platform: 'linux', execPath: '/home/a/Ramu-linux-x64/Ramu' })).toEqual({
    kind: 'zip',
    supported: false,
  })
  expect(updateMethod({ ...machine, packaged: false, platform: 'win32', execPath: windows }).supported).toBe(false)
})
it('feeds Squirrel.Windows a release index for the verified package, and nothing else', async () => {
  const updater = withMethod({ kind: 'squirrel', supported: true })
  const body = 'nupkg-bytes'
  await updater.prepare(staged('win32-x64-ramu-0.3.0-full.nupkg', body))
  expect(updater.error).toBeNull()
  expect(mocks.updater.checkForUpdates).toHaveBeenCalledOnce()
  const url: string = mocks.updater.setFeedURL.mock.calls[0]![0].url
  const sha1 = createHash('sha1').update(body).digest('hex').toUpperCase()
  // Squirrel asks for RELEASES with its own query, then for the package by the name the index gives.
  expect(await fetch(`${url}/RELEASES?id=ramu&localVersion=0.2.0&arch=amd64`).then((r) => r.text())).toBe(
    `${sha1} ramu-0.3.0-full.nupkg ${body.length}`,
  )
  expect(await fetch(`${url}/ramu-0.3.0-full.nupkg`).then((r) => r.text())).toBe(body)
  expect((await fetch(`${url}/win32-x64-ramu-0.3.0-full.nupkg`)).status).toBe(404)
  expect((await fetch(`${url.replace(/\/[^/]+$/, '/other')}/RELEASES`)).status).toBe(404)
  mocks.handlers.get('update-downloaded')!()
  updater.install()
  expect(mocks.updater.quitAndInstall).toHaveBeenCalledOnce()
})
it('refuses a staged package that no longer matches the release checksum', async () => {
  const updater = withMethod({ kind: 'squirrel', supported: true })
  const release = staged('win32-x64-ramu-0.3.0-full.nupkg', 'nupkg-bytes')
  writeFileSync(join(directory, 'app-updates', 'win32-x64-ramu-0.3.0-full.nupkg'), 'tampered!!!')
  await updater.prepare(release)
  expect(updater.error).toMatch(/checksum/)
  expect(mocks.updater.setFeedURL).not.toHaveBeenCalled()
  expect(() => updater.install()).toThrow()
})
it('stages a verified AppImage beside the running one and swaps it in only on restart', async () => {
  const apps = mkdtempSync(join(tmpdir(), 'ramu-appimage-'))
  try {
    const appImage = join(apps, 'Ramu.AppImage')
    writeFileSync(appImage, 'old app')
    const updater = withMethod({ kind: 'appimage', supported: true, appImage })
    await updater.prepare(staged('linux-x64-Ramu-0.3.0-x64.AppImage', 'new app'))
    expect(updater.error).toBeNull()
    expect(updater.ready).toBe(true)
    const staging = appImageStaging(appImage)
    expect(staging).toBe(join(apps, '.Ramu.AppImage.update'))
    expect(statSync(staging).mode & 0o777).toBe(0o755)
    expect(readFileSync(appImage, 'utf8')).toBe('old app')
    updater.install()
    expect(readFileSync(appImage, 'utf8')).toBe('new app')
    expect(existsSync(staging)).toBe(false)
    expect(mocks.app.relaunch).toHaveBeenCalledWith({ execPath: appImage, args: [] })
    expect(mocks.app.quit).toHaveBeenCalledOnce()
    expect(mocks.updater.quitAndInstall).not.toHaveBeenCalled()
  } finally {
    rmSync(apps, { recursive: true, force: true })
  }
})
it('leaves the AppImage alone when the new one does not match its checksum', async () => {
  const apps = mkdtempSync(join(tmpdir(), 'ramu-appimage-'))
  try {
    const appImage = join(apps, 'Ramu.AppImage')
    writeFileSync(appImage, 'old app')
    const updater = withMethod({ kind: 'appimage', supported: true, appImage })
    const release = staged('linux-x64-Ramu-0.3.0-x64.AppImage', 'new app')
    await updater.prepare({ ...release, release: { ...release.release!, sha256: 'f'.repeat(64) } })
    expect(updater.error).toMatch(/checksum/)
    expect(updater.ready).toBe(false)
    expect(existsSync(appImageStaging(appImage))).toBe(false)
    expect(readFileSync(appImage, 'utf8')).toBe('old app')
  } finally {
    rmSync(apps, { recursive: true, force: true })
  }
})
it('ignores a staged file of another kind, as an older service may still offer', async () => {
  const updater = withMethod({ kind: 'squirrel', supported: true })
  await updater.prepare(staged('darwin-arm64-Ramu.zip', 'zip'))
  expect(mocks.updater.setFeedURL).not.toHaveBeenCalled()
  expect(updater.error).toBeNull()
})
