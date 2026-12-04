import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { APP_ID, addRelease, pointManifest, zipChecksum, zipName } from './flatpak.mjs'

const root = join(import.meta.dirname, '..', '..')
const dir = join(root, 'packaging', 'flatpak')
const read = (name) => readFileSync(join(dir, name), 'utf8')
const manifest = read(`${APP_ID}.yml`)
const metainfo = read(`${APP_ID}.metainfo.xml`)
const X64 = 'a1'.repeat(32)
const ARM = 'b2'.repeat(32)

test('reads each ZIP’s checksum and refuses a release without one', () => {
  const sums = `${X64}  ${zipName('x64', '1.2.0')}\n${'c3'.repeat(32)}  linux-x64-Ramu-1.2.0-x64.AppImage\n`
  assert.equal(zipChecksum(sums, 'x64', '1.2.0'), X64)
  assert.throws(() => zipChecksum(sums, 'arm64', '1.2.0'), /No linux-arm64-Ramu-linux-arm64-1\.2\.0\.zip checksum/)
})

test('points both architectures at the release and leaves the rest of the manifest alone', () => {
  const next = pointManifest(manifest, 'v1.2.0-beta.3', { x64: X64, arm64: ARM })
  const base = 'https://github.com/akalstack/ramu/releases/download/v1.2.0-beta.3'
  assert.ok(next.includes(`url: ${base}/linux-x64-Ramu-linux-x64-1.2.0-beta.3.zip\n        sha256: ${X64}\n`))
  assert.ok(next.includes(`url: ${base}/linux-arm64-Ramu-linux-arm64-1.2.0-beta.3.zip\n        sha256: ${ARM}\n`))
  const unchanged = (text) => text.replace(/^\s+(url: https:\/\/github\.com\/\S+\.zip|sha256: \S+)$/gm, '')
  assert.equal(unchanged(next), unchanged(manifest))
  assert.throws(() => pointManifest('app-id: x\n', 'v1.2.0', { x64: X64, arm64: ARM }), /no x86_64 archive source/)
})

test('adds a release to the metainfo once, as development for a prerelease', () => {
  const next = addRelease(metainfo, 'v1.2.0-beta.3', '2026-12-24')
  assert.match(next, /<releases>\n {4}<release version="1\.2\.0-beta\.3" date="2026-12-24" type="development">/)
  assert.equal(addRelease(next, 'v1.2.0-beta.3', '2026-12-25'), next)
  assert.match(addRelease(metainfo, 'v1.2.0', '2026-12-24'), /version="1\.2\.0" date="2026-12-24" type="stable"/)
  assert.throws(() => addRelease(metainfo, 'v1.2.0', '24/12/2026'), /Use a date/)
})

test('the checker finds the same ZIPs the manifest names', () => {
  for (const [flatpakArch, arch] of [
    ['x86_64', 'x64'],
    ['aarch64', 'arm64'],
  ]) {
    const source = manifest.slice(manifest.indexOf(`only-arches: [${flatpakArch}]`))
    const url = /url: (\S+)/.exec(source)[1]
    const version = /\/download\/v([^/]+)\//.exec(url)[1]
    assert.equal(url.split('/').pop(), zipName(arch, version))
    // The url-query, evaluated for this version the way jq would.
    const query = /url-query: '(.+)'/.exec(source)[1]
    const built = query
      .split(' + ')
      .map((part) => (part === '$version' ? version : JSON.parse(part)))
      .join('')
    assert.equal(built, url)
  }
  assert.equal(manifest.match(/is-main-source: true/g).length, 1)
})

test('the manifest, desktop entry and metainfo agree, and the icon is Ramu’s', () => {
  assert.match(manifest, new RegExp(`^app-id: ${APP_ID}$`, 'm'))
  const command = /^command: (\S+)$/m.exec(manifest)[1]
  const desktop = read(`${APP_ID}.desktop`)
  assert.match(desktop, new RegExp(`^Exec=${command} %U$`, 'm'))
  assert.match(desktop, new RegExp(`^Icon=${APP_ID}$`, 'm'))
  assert.match(desktop, /^MimeType=x-scheme-handler\/ramu;$/m)
  assert.match(metainfo, new RegExp(`<id>${APP_ID}</id>`))
  assert.match(metainfo, new RegExp(`<launchable type="desktop-id">${APP_ID}\\.desktop</launchable>`))
  assert.equal(read(`${APP_ID}.svg`), readFileSync(join(root, 'assets', 'icon.svg'), 'utf8'))
  // Every file the build installs is one of its sources.
  for (const [, file] of manifest.matchAll(/install -Dm\d+ (\S+) /g))
    assert.match(manifest, new RegExp(`path: ${file.replace('.', '\\.')}\\n`))
})

test('the command line points a copy of packaging/flatpak at a release from checksums on disk', () => {
  const work = mkdtempSync(join(tmpdir(), 'ramu-flatpak-'))
  try {
    cpSync(dir, join(work, 'flatpak'), { recursive: true })
    writeFileSync(join(work, 'SHA256SUMS-linux-x64.txt'), `${X64}  ${zipName('x64', '1.2.0')}\n`)
    writeFileSync(join(work, 'SHA256SUMS-linux-arm64.txt'), `${ARM}  ${zipName('arm64', '1.2.0')}\n`)
    execFileSync(process.execPath, [join(import.meta.dirname, 'flatpak.mjs'), 'v1.2.0', '2026-12-24'], {
      env: { ...process.env, RAMU_FLATPAK_SUMS: work, RAMU_FLATPAK_DIR: join(work, 'flatpak') },
    })
    assert.match(readFileSync(join(work, 'flatpak', `${APP_ID}.yml`), 'utf8'), new RegExp(`sha256: ${ARM}`))
    assert.match(readFileSync(join(work, 'flatpak', `${APP_ID}.metainfo.xml`), 'utf8'), /version="1\.2\.0"/)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
})
