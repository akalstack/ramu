// Runs scripts/install.sh against a fake release on disk, with the system tools it would change (codesign, sudo, apt-get
// and the rest) replaced by stand-ins that record their calls, so each check runs as on a real computer.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { spawnSync, execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const script = join(import.meta.dirname, 'install.sh')
const skip = process.platform === 'win32' && 'needs a POSIX shell'
const sha = (text) => createHash('sha256').update(text).digest('hex')

// Real tools the script may use; everything else on the PATH is a stand-in, so the computer running the test never
// decides which package manager is found.
const REAL = ['sh', 'awk', 'cut', 'mktemp', 'rm', 'mkdir', 'mv', 'chmod', 'cat', 'cp', 'curl', 'shasum', 'sha256sum']

const FAKES = {
  uname: `[ "$1" = -s ] && echo "$FAKE_OS" || echo "$FAKE_ARCH"`,
  sysctl: `echo "\${FAKE_TRANSLATED:-0}"`,
  id: `echo "\${FAKE_UID:-501}"`,
  // Unpacks the "zip" by placing its text inside Ramu.app, so the test can tell which download was installed.
  ditto: `mkdir -p "$4/Ramu.app" && cp "$3" "$4/Ramu.app/payload"`,
  codesign: `case "$1" in --verify) exit "\${FAKE_BAD_SIGNATURE:-0}" ;; -dv) echo "TeamIdentifier=\${FAKE_TEAM:-CZ63H443SZ}" >&2 ;; esac`,
  spctl: `exit "\${FAKE_NOT_NOTARIZED:-0}"`,
  pgrep: `[ -n "\${FAKE_RUNNING:-}" ]`,
  sudo: `"$@"`,
  install: '',
  'apt-get': '',
  dpkg: '',
  dnf: '',
  pacman: '',
  yay: '',
  // \`brew list --cask ramu\` succeeds when Homebrew installed the app; \`flatpak remote-info\` when Flathub has Ramu.
  brew: `[ "$1" != list ] || [ -n "\${FAKE_BREW_HAS_RAMU:-}" ]`,
  flatpak: `[ "$1" != remote-info ] || [ -n "\${FAKE_ON_FLATHUB:-}" ]`,
}

function setup(t, { fakes = Object.keys(FAKES) } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'ramu-install-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const bin = join(root, 'bin'),
    log = join(root, 'calls.log')
  mkdirSync(bin)
  for (const name of REAL) {
    const path = spawnSync('sh', ['-c', `command -v ${name}`], { encoding: 'utf8' }).stdout.trim()
    if (path) symlinkSync(path, join(bin, name))
  }
  for (const name of fakes) {
    writeFileSync(join(bin, name), `#!/bin/sh\necho "${name} $*" >> "$FAKE_LOG"\n${FAKES[name]}\n`)
    chmodSync(join(bin, name), 0o755)
  }
  const releases = join(root, 'releases'),
    site = join(root, 'site')
  mkdirSync(site)
  writeFileSync(join(site, 'ramu.gpg'), 'key')
  writeFileSync(join(site, 'ramu.sources'), 'sources')
  writeFileSync(join(site, 'ramu.repo'), 'repo')
  const release = (tag, files) => {
    const dir = join(releases, 'download', tag)
    mkdirSync(dir, { recursive: true })
    const sums = {}
    for (const [platform, name, contents, listed = contents] of files) {
      writeFileSync(join(dir, name), contents)
      sums[platform] = `${sums[platform] ?? ''}${sha(listed)}  ${name}\n`
    }
    for (const [platform, text] of Object.entries(sums)) writeFileSync(join(dir, `SHA256SUMS-${platform}.txt`), text)
  }
  const run = (env) =>
    spawnSync(join(bin, 'sh'), [script], {
      encoding: 'utf8',
      env: {
        PATH: bin,
        HOME: join(root, 'home'),
        FAKE_LOG: log,
        RAMU_RELEASES_URL: pathToFileURL(releases).href,
        RAMU_SITE_URL: pathToFileURL(site).href,
        ...env,
      },
    })
  const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [])
  return { root, release, run, calls }
}

const MAC_ZIP = (arch) => `darwin-${arch}-Ramu-darwin-${arch}-1.2.0-beta.3.zip`
const mac = { FAKE_OS: 'Darwin', FAKE_ARCH: 'arm64', RAMU_VERSION: 'v1.2.0-beta.3' }

test('installs the verified Mac app over the old one and keeps no copy behind', { skip }, (t) => {
  const { root, release, run } = setup(t)
  release('v1.2.0-beta.3', [['darwin-arm64', MAC_ZIP('arm64'), 'new app']])
  const apps = join(root, 'Applications')
  mkdirSync(join(apps, 'Ramu.app'), { recursive: true })
  writeFileSync(join(apps, 'Ramu.app', 'payload'), 'old app')
  const result = run({ ...mac, RAMU_APP_DIR: apps })
  assert.equal(result.status, 0, result.stderr)
  assert.equal(readFileSync(join(apps, 'Ramu.app', 'payload'), 'utf8'), 'new app')
  assert.deepEqual(execFileSync('ls', ['-A', apps], { encoding: 'utf8' }).trim(), 'Ramu.app')
})

for (const [why, env, files, message] of [
  ['a download that fails its checksum', {}, [['darwin-arm64', MAC_ZIP('arm64'), 'tampered', 'new app']], /checksum/],
  ['an app whose signature does not verify', { FAKE_BAD_SIGNATURE: '1' }, null, /signature/],
  ['an app signed by another team', { FAKE_TEAM: 'SOMEONE' }, null, /not Ramu's/],
  ['an app macOS does not accept as notarized', { FAKE_NOT_NOTARIZED: '1' }, null, /notarized/],
  ['a running app', { FAKE_RUNNING: '1' }, null, /Quit it/],
]) {
  test(`leaves the installed Mac app alone for ${why}`, { skip }, (t) => {
    const { root, release, run } = setup(t)
    release('v1.2.0-beta.3', files ?? [['darwin-arm64', MAC_ZIP('arm64'), 'new app']])
    const apps = join(root, 'Applications')
    mkdirSync(join(apps, 'Ramu.app'), { recursive: true })
    writeFileSync(join(apps, 'Ramu.app', 'payload'), 'old app')
    const result = run({ ...mac, ...env, RAMU_APP_DIR: apps })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, message)
    assert.equal(readFileSync(join(apps, 'Ramu.app', 'payload'), 'utf8'), 'old app')
  })
}

test(
  'downloads the Apple silicon app from a shell running under Rosetta, and the Intel app on Intel',
  { skip },
  (t) => {
    const { root, release, run } = setup(t)
    release('v1.2.0-beta.3', [
      ['darwin-arm64', MAC_ZIP('arm64'), 'arm app'],
      ['darwin-x64', MAC_ZIP('x64'), 'intel app'],
    ])
    const apps = join(root, 'Applications')
    assert.equal(run({ ...mac, FAKE_ARCH: 'x86_64', FAKE_TRANSLATED: '1', RAMU_APP_DIR: apps }).status, 0)
    assert.equal(readFileSync(join(apps, 'Ramu.app', 'payload'), 'utf8'), 'arm app')
    assert.equal(run({ ...mac, FAKE_ARCH: 'x86_64', RAMU_APP_DIR: apps }).status, 0)
    assert.equal(readFileSync(join(apps, 'Ramu.app', 'payload'), 'utf8'), 'intel app')
  },
)

test('refuses a version that is not a release tag before downloading anything', { skip }, (t) => {
  const { run, calls } = setup(t)
  for (const version of ['1.2', 'v1.2.0/../../x', 'v1.2.0;rm -rf ~', 'latest']) {
    const result = run({ ...mac, RAMU_VERSION: version })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /not a release tag/)
  }
  assert.deepEqual(
    calls().filter((call) => !/^(uname|sysctl)/.test(call)),
    [],
  )
})

test('installs the Homebrew cask on a Mac with Homebrew, and the checked ZIP when asked to', { skip }, (t) => {
  const { root, release, run, calls } = setup(t)
  const result = run({ FAKE_OS: 'Darwin', FAKE_ARCH: 'arm64', FAKE_BREW_HAS_RAMU: '1' })
  assert.equal(result.status, 0, result.stderr)
  assert.ok(calls().includes('brew install --cask akalstack/tap/ramu'))
  assert.ok(!calls().some((call) => call.startsWith('ditto')))

  release('v1.2.0-beta.3', [['darwin-arm64', MAC_ZIP('arm64'), 'new app']])
  const apps = join(root, 'Applications')
  assert.equal(run({ ...mac, RAMU_INSTALL: 'zip', RAMU_APP_DIR: apps }).status, 0)
  assert.equal(readFileSync(join(apps, 'Ramu.app', 'payload'), 'utf8'), 'new app')
  assert.equal(calls().filter((call) => call.startsWith('brew install')).length, 1)
  assert.match(run({ ...mac, RAMU_INSTALL: 'pkg' }).stderr, /brew or zip/)
})

test('adds the signed APT repository with sudo on Debian and Ubuntu', { skip }, (t) => {
  const { run, calls } = setup(t)
  const result = run({ FAKE_OS: 'Linux', FAKE_ARCH: 'x86_64' })
  assert.equal(result.status, 0, result.stderr)
  const steps = calls().filter((call) => call.startsWith('sudo '))
  assert.equal(steps.length, 4)
  assert.match(steps[0], /^sudo install -m 644 \S+\/ramu\.gpg \/usr\/share\/keyrings\/ramu\.gpg$/)
  assert.match(steps[1], /^sudo install -m 644 \S+\/ramu\.sources \/etc\/apt\/sources\.list\.d\/ramu\.sources$/)
  assert.deepEqual(steps.slice(2), ['sudo apt-get update', 'sudo apt-get install -y ramu'])
})

test('adds the DNF repository on Fedora, without sudo as root', { skip }, (t) => {
  const { run, calls } = setup(t, { fakes: ['uname', 'id', 'sudo', 'install', 'dnf'] })
  const result = run({ FAKE_OS: 'Linux', FAKE_ARCH: 'aarch64', FAKE_UID: '0' })
  assert.equal(result.status, 0, result.stderr)
  const steps = calls().filter((call) => /^(sudo|install|dnf) /.test(call))
  assert.match(steps[0], /^install -m 644 \S+\/ramu\.repo \/etc\/yum\.repos\.d\/ramu\.repo$/)
  assert.deepEqual(steps.slice(1), ['dnf install -y ramu'])
})

test('installs ramu-bin with an AUR helper on Arch', { skip }, (t) => {
  const { run, calls } = setup(t, { fakes: ['uname', 'id', 'pacman', 'yay'] })
  const result = run({ FAKE_OS: 'Linux', FAKE_ARCH: 'x86_64' })
  assert.equal(result.status, 0, result.stderr)
  assert.ok(calls().includes('yay -S --needed --noconfirm ramu-bin'))
})

test('installs from Flathub when no system package manager fits and Flathub has Ramu', { skip }, (t) => {
  const { run, calls } = setup(t, { fakes: ['uname', 'id', 'flatpak'] })
  const result = run({ FAKE_OS: 'Linux', FAKE_ARCH: 'x86_64', FAKE_ON_FLATHUB: '1' })
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(
    calls().filter((call) => /^flatpak (remote-add|install)/.test(call)),
    [
      'flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo',
      'flatpak install --user --noninteractive flathub dev.getramu.Ramu',
    ],
  )
})

test('falls back to the verified AppImage, and picks it for a pinned version', { skip }, (t) => {
  const { root, release, run, calls } = setup(t, { fakes: ['uname', 'id', 'flatpak'] })
  release('v1.2.0-beta.3', [['linux-arm64', 'linux-arm64-Ramu-1.2.0-beta.3-arm64.AppImage', 'appimage']])
  const bin = join(root, 'apps')
  const result = run({ FAKE_OS: 'Linux', FAKE_ARCH: 'aarch64', RAMU_VERSION: '1.2.0-beta.3', RAMU_BIN_DIR: bin })
  assert.equal(result.status, 0, result.stderr)
  assert.equal(readFileSync(join(bin, 'Ramu.AppImage'), 'utf8'), 'appimage')
  assert.equal(statSync(join(bin, 'Ramu.AppImage')).mode & 0o777, 0o755)
  assert.match(result.stderr, /FUSE 2/)
  assert.ok(!calls().some((call) => call.startsWith('flatpak install')))
  // Flathub does not list Ramu yet: the AppImage it is.
  const latest = run({ FAKE_OS: 'Linux', FAKE_ARCH: 'aarch64', RAMU_INSTALL: 'auto', RAMU_BIN_DIR: bin })
  assert.ok(calls().some((call) => call.startsWith('flatpak remote-info')))
  assert.ok(!calls().some((call) => call.startsWith('flatpak install')))
  assert.notEqual(latest.status, 0) // the fake release has no "latest" to resolve
})

test('names the setup program on Windows and refuses unknown systems and CPUs', { skip }, (t) => {
  const { run } = setup(t, { fakes: ['uname'] })
  assert.match(run({ FAKE_OS: 'MINGW64_NT-10.0' }).stderr, /setup program/)
  assert.match(run({ FAKE_OS: 'FreeBSD' }).stderr, /unsupported system/)
  assert.match(run({ FAKE_OS: 'Linux', FAKE_ARCH: 'riscv64' }).stderr, /unsupported Linux CPU/)
  assert.match(run({ FAKE_OS: 'Linux', FAKE_ARCH: 'x86_64', RAMU_INSTALL: 'snap' }).stderr, /aur, flatpak or appimage/)
})
