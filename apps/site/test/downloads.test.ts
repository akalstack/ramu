import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  DOWNLOADS,
  downloadUrl,
  fetchReleases,
  hasStableDownloads,
  latestRelease,
  suggestDownload,
  type Release,
} from '../src/lib/downloads.ts'

// The asset names v0.1.0-alpha.1 was published with.
const ALPHA = [
  'darwin-arm64-Ramu-0.1.0-alpha.1-arm64.dmg',
  'darwin-arm64-Ramu-darwin-arm64-0.1.0-alpha.1.zip',
  'darwin-x64-Ramu-0.1.0-alpha.1-x64.dmg',
  'darwin-x64-Ramu-darwin-x64-0.1.0-alpha.1.zip',
  'linux-arm64-Ramu-0.1.0-alpha.1-arm64.AppImage',
  'linux-arm64-ramu-0.1.0.alpha.1-1.arm64.rpm',
  'linux-arm64-Ramu-linux-arm64-0.1.0-alpha.1.zip',
  'linux-arm64-ramu_0.1.0.alpha.1_arm64.deb',
  'linux-x64-Ramu-0.1.0-alpha.1-x64.AppImage',
  'linux-x64-ramu-0.1.0.alpha.1-1.x86_64.rpm',
  'linux-x64-Ramu-linux-x64-0.1.0-alpha.1.zip',
  'linux-x64-ramu_0.1.0.alpha.1_amd64.deb',
  'SHA256SUMS-darwin-arm64.txt',
  'win32-x64-ramu-0.1.0-alpha1-full.nupkg',
  'win32-x64-Ramu-Setup.exe',
  'win32-x64-RELEASES',
]
const release = (tag: string, names: string[], draft = false): Release => ({
  tag_name: tag,
  html_url: `https://github.test/releases/tag/${tag}`,
  draft,
  // As release.yml publishes them: GitHub's flag on alphas only.
  prerelease: tag.includes('-alpha'),
  assets: names.map((name) => ({ name, browser_download_url: `https://github.test/${tag}/${name}` })),
})

test('every download matches exactly one installer of the published release, never a ZIP or checksum', () => {
  for (const download of DOWNLOADS) {
    const matches = ALPHA.filter((name) => download.asset.test(name))
    assert.equal(matches.length, 1, download.id)
    assert.doesNotMatch(matches[0]!, /\.zip$|\.nupkg$|RELEASES|SHA256/)
  }
})

test('a download comes from the newest stable release that has it, skipping drafts', () => {
  const releases = [
    release(
      'v0.2.0-alpha.1',
      ALPHA.map((name) => name.replaceAll('0.1.0', '0.2.0')),
      true,
    ),
    release('v0.1.1', ['darwin-arm64-Ramu-0.1.1-arm64.dmg']),
    release('v0.1.0-alpha.1', ALPHA),
  ]
  assert.equal(downloadUrl('mac-arm64', releases), 'https://github.test/v0.1.1/darwin-arm64-Ramu-0.1.1-arm64.dmg')
  assert.equal(
    downloadUrl('linux-x64-deb', releases),
    'https://github.test/v0.1.0-alpha.1/linux-x64-ramu_0.1.0.alpha.1_amd64.deb',
  )
  assert.equal(downloadUrl('windows-x64', releases), 'https://github.test/v0.1.0-alpha.1/win32-x64-Ramu-Setup.exe')
  assert.equal(downloadUrl('windows-arm64', releases), null)
  assert.equal(downloadUrl('mac-x64', []), null)
})

test('the first download offered follows the visitor’s computer', () => {
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Safari/605.1.15'
  // Safari says Intel on every Mac, so without a hint Apple silicon comes first.
  assert.deepEqual(suggestDownload({ userAgent: mac }), { kind: 'download', id: 'mac-arm64' })
  assert.deepEqual(suggestDownload({ userAgent: mac, platform: 'macOS', architecture: 'x86' }), {
    kind: 'download',
    id: 'mac-x64',
  })
  assert.deepEqual(suggestDownload({ userAgent: 'Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:140.0) Firefox/140.0' }), {
    kind: 'download',
    id: 'linux-x64-deb',
  })
  assert.deepEqual(suggestDownload({ userAgent: 'Mozilla/5.0 (X11; Fedora; Linux aarch64; rv:140.0) Firefox/140.0' }), {
    kind: 'download',
    id: 'linux-arm64-rpm',
  })
  assert.deepEqual(suggestDownload({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/150.0' }), {
    kind: 'download',
    id: 'linux-x64-appimage',
  })
  assert.deepEqual(suggestDownload({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }), {
    kind: 'download',
    id: 'windows-x64',
  })
  assert.deepEqual(suggestDownload({ userAgent: 'Mozilla/5.0 (Linux; Android 16; Pixel 10) Mobile' }), {
    kind: 'phone',
  })
  assert.deepEqual(suggestDownload({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)' }), {
    kind: 'phone',
  })
  assert.equal(suggestDownload({ userAgent: 'curl/8.0' }), null)
})

test('the version the page names is the newest stable release, skipping drafts', () => {
  const releases = [release('v0.3.0', [], true), release('v0.2.0-rc.1', []), release('v0.1.0', [])]
  assert.deepEqual(latestRelease(releases), {
    version: '0.1.0',
    notesUrl: 'https://github.test/releases/tag/v0.1.0',
  })
  assert.equal(latestRelease([]), null)
})

const DMG = 'darwin-arm64-Ramu-1.0.0-arm64.dmg'
const EXE = 'win32-x64-Ramu-Setup.exe'
const from = (tag: string, name: string) => `https://github.test/${tag}/${name}`

test('with only pre-releases, the newest one is served and named', () => {
  const releases = [release('v1.1.0-rc.2', [DMG]), release('v1.1.0-beta.1', [DMG]), release('v0.1.0-alpha.1', [DMG])]
  assert.equal(downloadUrl('mac-arm64', releases), from('v1.1.0-rc.2', DMG))
  assert.equal(latestRelease(releases)?.version, '1.1.0-rc.2')
})

test('a stable release wins over newer pre-releases, and over drafts', () => {
  const releases = [
    release('v1.3.0', [DMG], true),
    release('v1.2.0-rc.1', [DMG]),
    release('v1.2.0-beta.1', [DMG]),
    release('v1.2.0-alpha.1', [DMG]),
    release('v1.1.0', [DMG]),
  ]
  assert.equal(downloadUrl('mac-arm64', releases), from('v1.1.0', DMG))
  assert.equal(latestRelease(releases)?.version, '1.1.0')
})

test('a release GitHub marks as a pre-release is not stable, whatever its tag', () => {
  const releases = [{ ...release('v1.2.0', [DMG]), prerelease: true }, release('v1.1.0', [DMG])]
  assert.equal(downloadUrl('mac-arm64', releases), from('v1.1.0', DMG))
})

test('a file no stable release has comes from the newest pre-release that has it', () => {
  const releases = [release('v1.2.0-beta.1', [DMG, EXE]), release('v1.1.0', [DMG])]
  assert.equal(downloadUrl('windows-x64', releases), from('v1.2.0-beta.1', EXE))
  // An older stable release that has the file still comes first.
  assert.equal(downloadUrl('windows-x64', [...releases, release('v1.0.0', [EXE])]), from('v1.0.0', EXE))
})

test('releases are read page by page until a stable one has every file', async () => {
  const betas = Array.from({ length: 30 }, (_, i) => release(`v1.2.0-beta.${i}`, [DMG]))
  const asked: string[] = []
  const pages = (lists: Release[][]) => async (url: string) => {
    asked.push(new URL(url).searchParams.get('page')!)
    return Response.json(lists[asked.length - 1])
  }
  const found = await fetchReleases(pages([betas, betas, [release('v1.1.0', ALPHA)]]), hasStableDownloads)
  assert.deepEqual(asked, ['1', '2', '3'])
  assert.equal(downloadUrl('mac-arm64', found), from('v1.1.0', 'darwin-arm64-Ramu-0.1.0-alpha.1-arm64.dmg'))

  asked.length = 0
  await fetchReleases(pages([[release('v1.1.0', ALPHA), ...betas.slice(1)], betas]), hasStableDownloads)
  assert.deepEqual(asked, ['1'])

  await assert.rejects(
    fetchReleases(async () => new Response('', { status: 403 }), hasStableDownloads),
    /403/,
  )
})
