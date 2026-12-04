// Points packaging/flatpak at one release: the ZIP URL and checksum for each architecture in the manifest, and the
// release at the top of the AppStream metainfo. Flathub's external data checker makes the same change in the Flathub
// repository for each new release; this is for the first submission and for checking a release by hand.
//
// Usage: node scripts/release/flatpak.mjs <tag> [YYYY-MM-DD]
// Needs gh. RAMU_FLATPAK_SUMS=<dir> reads SHA256SUMS-linux-<arch>.txt already on disk instead of downloading them.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { versionOf } from './release.mjs'

export const APP_ID = 'dev.getramu.Ramu'
export const ARCHES = { x86_64: 'x64', aarch64: 'arm64' }
const dir = join(import.meta.dirname, '..', '..', 'packaging', 'flatpak')

/** The release's Linux ZIP for one architecture, as release.yml names it. */
export const zipName = (arch, version) => `linux-${arch}-Ramu-linux-${arch}-${version}.zip`

/** The ZIP's checksum from the release's SHA256SUMS-linux-<arch>.txt. */
export function zipChecksum(sums, arch, version) {
  const name = zipName(arch, version)
  const sha = sums
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .find(([, file]) => file === name)?.[0]
  if (!/^[0-9a-f]{64}$/.test(sha ?? '')) throw new Error(`No ${name} checksum in SHA256SUMS-linux-${arch}.txt`)
  return sha
}

/** The manifest with each architecture's archive source pointed at `tag`. */
export function pointManifest(manifest, tag, checksums, repo = 'akalstack/ramu') {
  const version = versionOf(tag)
  let next = manifest
  for (const [flatpakArch, arch] of Object.entries(ARCHES)) {
    const source = new RegExp(
      `(only-arches: \\[${flatpakArch}\\]\\n(?:\\s+[a-z-]+: .*\\n)*?\\s+url: )\\S+(\\n\\s+sha256: )[0-9a-f]{64}`,
    )
    if (!source.test(next)) throw new Error(`The manifest has no ${flatpakArch} archive source`)
    next = next.replace(
      source,
      `$1https://github.com/${repo}/releases/download/v${version}/${zipName(arch, version)}$2${checksums[arch]}`,
    )
  }
  return next
}

/** The metainfo with `tag` as its newest release; a release already listed is left as it is. */
export function addRelease(metainfo, tag, date, repo = 'akalstack/ramu') {
  const version = versionOf(tag)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Use a date such as 2026-12-03')
  if (metainfo.includes(`<release version="${version}"`)) return metainfo
  const type = version.includes('-') ? 'development' : 'stable'
  const release =
    `    <release version="${version}" date="${date}" type="${type}">\n` +
    `      <url type="details">https://github.com/${repo}/releases/tag/v${version}</url>\n` +
    `    </release>\n`
  if (!metainfo.includes('  <releases>\n')) throw new Error('The metainfo has no <releases>')
  return metainfo.replace('  <releases>\n', `  <releases>\n${release}`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [tag, date = new Date().toISOString().slice(0, 10)] = process.argv.slice(2)
  if (!tag) {
    console.error('Usage: node scripts/release/flatpak.mjs <tag> [YYYY-MM-DD]')
    process.exit(2)
  }
  const repo = process.env.RAMU_RELEASE_REPO || 'akalstack/ramu'
  const version = versionOf(tag)
  const checksums = {}
  for (const arch of Object.values(ARCHES)) {
    const file = `SHA256SUMS-linux-${arch}.txt`
    const sums = process.env.RAMU_FLATPAK_SUMS
      ? readFileSync(join(process.env.RAMU_FLATPAK_SUMS, file), 'utf8')
      : execFileSync('gh', ['release', 'download', tag, '--repo', repo, '--pattern', file, '--output', '-'], {
          encoding: 'utf8',
        })
    checksums[arch] = zipChecksum(sums, arch, version)
  }
  const root = process.env.RAMU_FLATPAK_DIR || dir
  const manifest = join(root, `${APP_ID}.yml`)
  const metainfo = join(root, `${APP_ID}.metainfo.xml`)
  writeFileSync(manifest, pointManifest(readFileSync(manifest, 'utf8'), tag, checksums, repo))
  writeFileSync(metainfo, addRelease(readFileSync(metainfo, 'utf8'), tag, date, repo))
  console.log(`${APP_ID} now installs Ramu ${version}`)
}
