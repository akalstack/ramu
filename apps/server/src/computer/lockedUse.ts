import { execFile, spawn } from 'node:child_process'
import { karabinerConflict, ocuExecutable } from './ocu'

export interface LockedUseStatus {
  /** Whether Open Computer Use is installed at all. */
  installed: boolean
  enabled: boolean
  /** True when the agent can work through a locked screen right now. */
  available: boolean
  stage: string
  /** `unlocked`, `locked` or another state the system reports. */
  session: string
  clientApproved: boolean
  blockers: string[]
  /**
   * The release of the components in macOS sign-in, and the one the app brings. Updating the app leaves the installed
   * ones as they are; only turning Locked Use off and on again replaces them.
   */
  components?: { installed: string; current: string }
  /**
   * The installer this service last started: still running (its prompts are open on the Mac), or how it ended. Absent
   * until one is started here.
   */
  installer?: { running: boolean; error?: string }
}

/** How a started installer ended: its exit code and the last of what it printed. */
type Finished = { code: number | null; output: string }
type Start = (file: string, args: string[], done: (result: Finished) => void) => void

type Exec = (file: string, args: string[], timeoutMs: number) => Promise<string>
const execute: Exec = (file, args, timeoutMs) =>
  new Promise((resolve, reject) =>
    execFile(
      file,
      args,
      { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8' },
      (error, stdout, stderr) =>
        error ? reject(new Error(stderr.trim() || stdout.trim() || error.message)) : resolve(stdout),
    ),
  )

export function parseLockedUse(output: string): LockedUseStatus {
  const raw = JSON.parse(output) as Record<string, unknown>
  const session = raw.session as { state?: unknown } | undefined
  const { installedPluginVersion: installed, bundledPluginVersion: current } = raw
  return {
    installed: true,
    enabled: raw.enabled === true,
    available: raw.available === true,
    stage: typeof raw.stage === 'string' ? raw.stage : 'unknown',
    session: typeof session?.state === 'string' ? session.state : 'unknown',
    clientApproved: raw.clientApproved === true,
    blockers: Array.isArray(raw.blockers)
      ? raw.blockers.filter((entry): entry is string => typeof entry === 'string')
      : [],
    ...(typeof installed === 'string' && typeof current === 'string' && installed && current
      ? { components: { installed, current } }
      : {}),
  }
}

const MISSING: LockedUseStatus = {
  installed: false,
  enabled: false,
  available: false,
  stage: 'not-installed',
  session: 'unknown',
  clientApproved: false,
  blockers: ['Install Open Computer Use first.'],
}

/**
 * Open Computer Use's Locked Use lets an approved client work while the Mac is locked. Installing it adds signed
 * components to macOS sign-in, so it needs an administrator password at the Mac and is only ever started by the person.
 */
export class LockedUse {
  constructor(
    private readonly executable: () => string | null = ocuExecutable,
    private readonly exec: Exec = execute,
    private readonly start: Start = (file, args, done) => {
      // Its prompts can stay open as long as the person takes; what it prints says why it stopped, if it does.
      const child = spawn(file, args, { stdio: ['ignore', 'pipe', 'pipe'], detached: true })
      let output = ''
      const keep = (chunk: Buffer) => void (output = (output + chunk.toString()).slice(-4000))
      child.stdout?.on('data', keep)
      child.stderr?.on('data', keep)
      child.on('error', (error) => done({ code: -1, output: error.message }))
      child.on('close', (code) => done({ code, output }))
      child.unref()
    },
    private readonly conflict: (installedComponents: string | null) => Promise<string | null> = karabinerConflict,
  ) {}

  private installer: LockedUseStatus['installer']

  async status(): Promise<LockedUseStatus> {
    const ocu = this.executable()
    if (!ocu || process.platform !== 'darwin') return MISSING
    const installer = this.installer ? { installer: this.installer } : {}
    try {
      const status = parseLockedUse(await this.exec(ocu, ['locked-use', 'status', '--json'], 20_000))
      const conflict = status.enabled ? await this.conflict(status.components?.installed ?? null) : null
      return {
        ...status,
        ...(conflict ? { available: false, blockers: [conflict, ...status.blockers] } : {}),
        ...installer,
      }
    } catch (error) {
      return {
        ...MISSING,
        installed: true,
        blockers: [error instanceof Error ? error.message : 'Could not read Locked Use status.'],
        ...installer,
      }
    }
  }

  /**
   * Starts the installer, which opens macOS's own permission and administrator prompts on the Mac and can take as long as
   * the person does. Returns at once; poll `status` until it is enabled or the blockers say what is left.
   */
  async enable(): Promise<LockedUseStatus> {
    const ocu = this.executable()
    if (!ocu) throw new Error('Install Open Computer Use first.')
    if (this.installer?.running)
      throw new Error('The installer is already open on this Mac. Finish or cancel it there.')
    this.installer = { running: true }
    this.start(ocu, ['locked-use', 'enable'], ({ code, output }) => {
      const said = output
        .trim()
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .at(-1)
      this.installer =
        code === 0
          ? { running: false }
          : {
              running: false,
              error: said ?? (code === null ? 'The installer was stopped.' : `The installer ended with code ${code}.`),
            }
    })
    return this.status()
  }

  async disable(): Promise<LockedUseStatus> {
    const ocu = this.executable()
    if (!ocu) throw new Error('Install Open Computer Use first.')
    await this.exec(ocu, ['locked-use', 'disable'], 5 * 60_000)
    return this.status()
  }
}
