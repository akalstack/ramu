import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { setupChecksum, wingetManifests } from './winget.mjs'

const SHA = 'ab'.repeat(32)
const SUMS = `${'cd'.repeat(32)}  darwin-arm64-Ramu.zip\n${SHA}  win32-x64-Ramu-Setup.exe\n`

test('reads the setup program’s checksum, upper-cased as winget writes it, and refuses a release without one', () => {
  assert.equal(setupChecksum(SUMS), SHA.toUpperCase())
  assert.throws(() => setupChecksum(`${SHA}  darwin-arm64-Ramu.zip\n`), /No win32-x64-Ramu-Setup\.exe checksum/)
  assert.throws(() => setupChecksum('not-a-sum  win32-x64-Ramu-Setup.exe\n'), /checksum/)
})

test('writes the version, installer and locale manifests where winget-pkgs keeps them', () => {
  const files = wingetManifests('v1.2.0-beta.3', SHA.toUpperCase())
  const dir = 'manifests/a/Akalstack/Ramu/1.2.0-beta.3'
  assert.deepEqual(Object.keys(files).sort(), [
    `${dir}/Akalstack.Ramu.installer.yaml`,
    `${dir}/Akalstack.Ramu.locale.en-US.yaml`,
    `${dir}/Akalstack.Ramu.yaml`,
  ])
  for (const contents of Object.values(files)) {
    assert.match(contents, /^PackageIdentifier: Akalstack\.Ramu$/m)
    assert.match(contents, /^PackageVersion: 1\.2\.0-beta\.3$/m)
    assert.match(contents, /^ManifestVersion: 1\.10\.0$/m)
  }
  const installer = files[`${dir}/Akalstack.Ramu.installer.yaml`]
  assert.ok(
    installer.includes(
      '    InstallerUrl: https://github.com/akalstack/ramu/releases/download/v1.2.0-beta.3/win32-x64-Ramu-Setup.exe\n' +
        `    InstallerSha256: ${SHA.toUpperCase()}\n`,
    ),
  )
  assert.match(installer, /^Scope: user$/m)
  assert.match(installer, /^ProductCode: ramu$/m)
  assert.match(installer, /^ {2}Silent: --silent$/m)
  assert.match(
    files[`${dir}/Akalstack.Ramu.locale.en-US.yaml`],
    /^ReleaseNotesUrl: .*\/releases\/tag\/v1\.2\.0-beta\.3$/m,
  )
  assert.throws(() => wingetManifests('v1.2', SHA), /Use a version/)
})

test('the command line writes the manifests from checksums on disk', () => {
  const root = mkdtempSync(join(tmpdir(), 'ramu-winget-'))
  try {
    writeFileSync(join(root, 'SHA256SUMS-win32-x64.txt'), SUMS)
    execFileSync(process.execPath, [join(import.meta.dirname, 'winget.mjs'), 'v1.2.0', join(root, 'out')], {
      env: { ...process.env, RAMU_WINGET_SUMS: root },
    })
    const dir = join(root, 'out', 'manifests', 'a', 'Akalstack', 'Ramu', '1.2.0')
    assert.equal(readdirSync(dir).length, 3)
    assert.match(readFileSync(join(dir, 'Akalstack.Ramu.installer.yaml'), 'utf8'), new RegExp(SHA.toUpperCase()))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
