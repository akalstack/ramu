// `ramu up` keeps a command-line host running as a per-user service: a systemd user unit on Linux, a LaunchAgent on
// macOS. Each runs the same `ramu serve` this process was started as, with no shell in between.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const LABEL = 'app.ramu.server'

export type ServiceOutcome = { installed: true; path: string } | { installed: false; reason: string }

const xml = (text: string) =>
  text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]!)
/** systemd splits ExecStart on spaces; quote each word and escape what it treats specially. */
const unitWord = (text: string) => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/%/g, '%%')}"`

export function systemdUnit(node: string, cli: string, dataDir: string | undefined): string {
  const words = [node, cli, 'serve', ...(dataDir ? ['--data-dir', dataDir] : [])]
  return `[Unit]
Description=Ramu workspace server
After=network-online.target

[Service]
ExecStart=${words.map(unitWord).join(' ')}
Restart=on-failure

[Install]
WantedBy=default.target
`
}

export function launchAgent(node: string, cli: string, dataDir: string | undefined): string {
  const args = [node, cli, 'serve', ...(dataDir ? ['--data-dir', dataDir] : [])]
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${args.map((arg) => `    <string>${xml(arg)}</string>`).join('\n')}
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
</dict>
</plist>
`
}

const systemdDir = (env: NodeJS.ProcessEnv, home: string) =>
  join(env.XDG_CONFIG_HOME ?? join(home, '.config'), 'systemd', 'user')

/** The profile an installed service file serves: the folder after `--data-dir`, or null for the default one. */
export function serviceDataDir(platform: NodeJS.Platform, file: string): string | null {
  if (platform === 'darwin') {
    const dir = /<string>--data-dir<\/string>\s*<string>([^<]*)<\/string>/.exec(file)?.[1]
    const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
    return dir === undefined ? null : dir.replace(/&(amp|lt|gt|quot|apos);/g, (_all, name: string) => entities[name]!)
  }
  const dir = /"--data-dir" "((?:[^"\\]|\\.)*)"/.exec(file)?.[1]
  return dir === undefined ? null : dir.replace(/\\(.)/g, '$1').replace(/%%/g, '%')
}

/**
 * The service `ramu up` installed here, when it serves this profile; `dataDir` is the profile this command was given,
 * if any. Null when none is installed, or it serves another profile.
 */
export function installedUserService(
  dataDir: string | undefined,
  system: { platform: NodeJS.Platform; home: string; env: NodeJS.ProcessEnv; read: (path: string) => string } = {
    platform: process.platform,
    home: homedir(),
    env: process.env,
    read: (path) => readFileSync(path, 'utf8'),
  },
): { path: string } | null {
  const path =
    system.platform === 'darwin'
      ? join(system.home, 'Library', 'LaunchAgents', `${LABEL}.plist`)
      : system.platform === 'linux'
        ? join(systemdDir(system.env, system.home), 'ramu.service')
        : null
  if (!path) return null
  let serves: string | null
  try {
    serves = serviceDataDir(system.platform, system.read(path))
  } catch {
    return null
  }
  const same = serves === null || !dataDir ? serves === null && !dataDir : resolve(serves) === resolve(dataDir)
  return same ? { path } : null
}

/**
 * Starts the installed service through its manager, which runs it in the person's own login session whatever session
 * this command is in (an SSH one, say). Returns why it could not, or null.
 */
export function startUserService(path: string): string | null {
  if (process.platform === 'linux') {
    const started = spawnSync('systemctl', ['--user', 'start', 'ramu.service'], { stdio: 'ignore' })
    return started.status === 0 ? null : 'systemctl --user could not start ramu.service.'
  }
  const domain = `gui/${process.getuid?.() ?? 0}`
  // One that was unloaded is loaded again, which also starts it; one that is loaded and stopped is started.
  if (spawnSync('launchctl', ['print', `${domain}/${LABEL}`], { stdio: 'ignore' }).status !== 0) {
    const loaded = spawnSync('launchctl', ['bootstrap', domain, path], { stdio: 'ignore' })
    if (loaded.status !== 0)
      return `launchctl could not load ${path}. It needs you to be logged in at this Mac's screen.`
  }
  spawnSync('launchctl', ['kickstart', `${domain}/${LABEL}`], { stdio: 'ignore' })
  return null
}

export function installUserService(cli: string, dataDir: string | undefined): ServiceOutcome {
  const node = process.execPath
  if (process.platform === 'linux') {
    const dir = systemdDir(process.env, homedir())
    mkdirSync(dir, { recursive: true })
    const path = join(dir, 'ramu.service')
    writeFileSync(path, systemdUnit(node, cli, dataDir))
    const reload = spawnSync('systemctl', ['--user', 'daemon-reload'], { stdio: 'ignore' })
    const enable = spawnSync('systemctl', ['--user', 'enable', '--now', 'ramu.service'], { stdio: 'ignore' })
    if (reload.status !== 0 || enable.status !== 0)
      return { installed: false, reason: `Wrote ${path}, but systemctl --user could not start it.` }
    return { installed: true, path }
  }
  if (process.platform === 'darwin') {
    const dir = join(homedir(), 'Library', 'LaunchAgents')
    mkdirSync(dir, { recursive: true })
    const path = join(dir, `${LABEL}.plist`)
    writeFileSync(path, launchAgent(node, cli, dataDir))
    const domain = `gui/${process.getuid?.() ?? 0}`
    spawnSync('launchctl', ['bootout', `${domain}/${LABEL}`], { stdio: 'ignore' })
    const loaded = spawnSync('launchctl', ['bootstrap', domain, path], { stdio: 'ignore' })
    if (loaded.status !== 0) return { installed: false, reason: `Wrote ${path}, but launchctl could not load it.` }
    return { installed: true, path }
  }
  return { installed: false, reason: 'Start it with `ramu start` on this computer instead.' }
}
