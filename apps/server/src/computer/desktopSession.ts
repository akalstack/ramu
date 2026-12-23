import { execFile } from 'node:child_process'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** A process to start, as an MCP stdio transport takes it. */
export interface Launch {
  command: string
  args: string[]
  env: Record<string, string>
}

type Run = (file: string, args: string[]) => Promise<string>
const execute: Run = (file, args) =>
  new Promise((resolve, reject) =>
    execFile(file, args, { timeout: 5000, encoding: 'utf8' }, (error, stdout) =>
      error ? reject(error) : resolve(stdout),
    ),
  )

/**
 * Whether this process runs outside the desktop login session although one exists: a service started over SSH, or
 * before the person signed in. Asked each time, since the person can sign in while the service runs.
 */
export async function outsideDesktopSession(run: Run = execute, uid = process.getuid?.()): Promise<boolean> {
  if (uid === undefined) return false
  try {
    if ((await run('/bin/launchctl', ['managername'])).trim() === 'Aqua') return false
    await run('/bin/launchctl', ['print', `gui/${uid}`])
    return true
  } catch {
    // Nobody is signed in at the screen, so there is no session to start it in.
    return false
  }
}

const xml = (text: string) =>
  text
    // Control characters are not valid in XML at all.
    .replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')

/** A launchd job that runs `launch` with its input and output on two named pipes in `dir`. */
export function desktopJob(label: string, dir: string, launch: Launch): string {
  const strings = (values: string[]) => values.map((value) => `<string>${xml(value)}</string>`).join('')
  const env = Object.entries(launch.env)
    .map(([key, value]) => `<key>${xml(key)}</key><string>${xml(value)}</string>`)
    .join('')
  const script = 'in=$1; out=$2; shift 2; exec "$@" <"$in" >"$out"'
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${xml(label)}</string>
<key>ProgramArguments</key><array>${strings(['/bin/sh', '-c', script, 'sh', join(dir, 'in'), join(dir, 'out'), launch.command, ...launch.args])}</array>
<key>EnvironmentVariables</key><dict>${env}</dict>
<key>ProcessType</key><string>Interactive</string>
<key>RunAtLoad</key><true/>
</dict></plist>
`
}

/**
 * Carries this process's input and output to the job and back, and removes the job and its folder when either side ends:
 * the caller closing its input or stopping this, or the job exiting.
 */
const RELAY = `
dir=$1 uid=$2 label=$3
exec 3<&0
clean() {
  trap '' TERM INT HUP
  /bin/launchctl bootout "gui/$uid/$label" 2>/dev/null
  kill $reader $writer 2>/dev/null
  rm -f "$dir/in" "$dir/out" "$dir/job.plist"
  rmdir "$dir" 2>/dev/null
}
trap 'clean; exit 143' TERM INT HUP
if ! /usr/bin/mkfifo -m 600 "$dir/in" "$dir/out" || ! /bin/launchctl bootstrap "gui/$uid" "$dir/job.plist"; then
  clean
  exit 1
fi
/bin/cat "$dir/out" &
reader=$!
/bin/cat <&3 >"$dir/in" &
writer=$!
wait $reader
clean
`

/** Only what the helper needs: the job's environment is written to a file, so nothing else of the service's goes there. */
const PASSED_ENV = /^(PATH|LANG|LC_.*|OPEN_COMPUTER_USE_.*)$/

/**
 * `launch`, started in the person's desktop session. macOS ties the lock screen's helper to that session and refuses a
 * client from any other one, which a service started over SSH is.
 */
export async function inDesktopSession(launch: Launch, uid = process.getuid?.() ?? 0): Promise<Launch> {
  const dir = await mkdtemp(join(tmpdir(), 'ramu-desktop-'))
  const label = `app.ramu.helper.${dir.slice(dir.lastIndexOf('-') + 1)}`
  const env = Object.fromEntries(Object.entries(launch.env).filter(([key]) => PASSED_ENV.test(key)))
  await writeFile(join(dir, 'job.plist'), desktopJob(label, dir, { ...launch, env }), { mode: 0o600 })
  return { command: '/bin/sh', args: ['-c', RELAY, 'sh', dir, String(uid), label], env: launch.env }
}
