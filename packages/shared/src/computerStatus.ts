import { controlHolder, type ControlHolder, type ControlledThing } from '@ramu/shared/control/status'
import type { ToolUpdate, ComputerSessionSummary, RamuMethods } from '@ramu/shared/api'

type Status = ReturnType<RamuMethods['computer.status']>

export function runtimeHelp(status: Status | null): string {
  if (!status) return 'Checking…'
  if (!status.runtime.available)
    return status.runtime.detail ?? 'Computer use is not available on this host. It currently supports macOS.'
  return `Ready on ${status.runtime.computer.name}. Threads use it the way their access mode says: at once in Full access, after your approval in other modes.`
}

/** The release Update takes now: the offered one, or one still inside its waiting day. */
export const nextAppRelease = (update: ToolUpdate): string | null =>
  update.waitingVersion ?? (update.updateAvailable ? update.supportedVersion : null)

const UPDATE_WORDS = {
  computer: {
    waiting: 'Version {0} is ready. It takes over once the Mac is unlocked and nobody is using computer use.',
    settling: 'Version {1} is installed. {0} is less than a day old, and a bad release is usually pulled by then.',
    automatic:
      'Version {0} is installed. New versions are checked first and take over while nobody is using computer use.',
  },
  testDevices: {
    waiting: 'Version {0} is ready. It takes over once no thread is using a test device.',
    settling: 'Version {1} is installed. {0} is new, so it waits up to 3 days in case it is pulled.',
    automatic: 'Version {0} is installed. New versions are checked first and take over while no test device is in use.',
  },
}

/** What a tool's update setting says, as copy to translate and what goes into it. */
export function appUpdateHelp(
  update: ToolUpdate,
  tool: keyof typeof UPDATE_WORDS = 'computer',
): { text: string; values: string[] } {
  const words = UPDATE_WORDS[tool]
  const installed = update.installedVersion ?? ''
  const next = update.supportedVersion
  if (update.phase === 'installing') return { text: 'Installing and checking the new version…', values: [] }
  if (update.phase === 'waiting') return { text: words.waiting, values: [next] }
  if (update.approval)
    return {
      text: 'Version {0} waits for you: {1}. Update it when you are at this Mac. {2} keeps working until then.',
      values: [next, update.approval, installed],
    }
  if (update.problem)
    return { text: 'Could not update to {0}: {1}. {2} keeps working.', values: [next, update.problem, installed] }
  if (update.updateAvailable) return { text: 'Version {0} is available. You have {1}.', values: [next, installed] }
  if (update.waitingVersion) return { text: words.settling, values: [update.waitingVersion, installed] }
  if (update.heldVersion)
    return {
      text: 'Version {1} is installed. {0} is a new major version, so it waits for a Ramu release that supports it.',
      values: [update.heldVersion, installed],
    }
  return {
    text: update.automatic ? words.automatic : 'Version {0} is installed. New versions wait until you update.',
    values: [installed],
  }
}

/** App control's state, with the pinned release when the host reports it. */
export function appControlHelp(status: Status | null): string {
  const apps = status?.apps
  if (!apps) return 'App control is not available on this host.'
  // A host that updates it by itself says so in that setting's own row.
  if (status.appUpdate?.updateAvailable && status.appUpdate.automatic === undefined)
    return `Open Computer Use ${status.appUpdate.installedVersion} is installed. Update to the tested version ${status.appUpdate.supportedVersion}. Your macOS permissions stay.`
  if (!apps.available) return apps.detail ?? 'App control is not available on this host.'
  const version = status.appVersion ? ` Open Computer Use ${status.appVersion}.` : ''
  if (!status.appPermissions)
    return `Installed.${version} Permission status could not be checked. Try again to read the current permissions.`
  if (!status.appPermissions.allGranted) {
    const missing = [
      !status.appPermissions.accessibilityTrusted && 'Accessibility',
      !status.appPermissions.screenCaptureGranted && 'Screen Recording',
    ]
      .filter(Boolean)
      .join(' and ')
    return `Allow ${missing} to finish setup.${version}`
  }
  return `Permissions granted.${version} Choose an app from a thread’s Computer menu to let the agent work in it.`
}

/** Whether a thread's screen is a test device (an iPhone simulator or Android emulator), not a computer. */
const TEST_DEVICE = 'test-device:'
export const isTestDevice = (runtimeId: string) => runtimeId.startsWith(TEST_DEVICE)

/** How a client names a thread's own test device, and never its computer. */
export const testDeviceScreen = (threadId: string) => `${TEST_DEVICE}${threadId}`
const COMPUTER = 'computer:'
/** How a client names a thread's computer, and never its test device, even once the computer is gone. */
export const computerScreen = (threadId: string) => `${COMPUTER}${threadId}`
export const isComputerScreen = (screen: string) => screen.startsWith(COMPUTER)
/**
 * A thread's screens as its host reports them, the computer first. `first` is what the bare thread id names: its
 * computer, else its device; `device` is the one beside a computer.
 */
export function threadScreens(
  first: ComputerSessionSummary | null | undefined,
  device?: ComputerSessionSummary | null,
): ComputerSessionSummary[] {
  if (!first) return device ? [device] : []
  return device && !isTestDevice(first.runtime.id) ? [first, device] : [first]
}

type ReadScreen = (method: 'computer.session', screen: string) => Promise<ComputerSessionSummary | null>

/** The thread's computer and its own test device, either of which it may have without the other. */
export async function readThreadScreens(
  invoke: ReadScreen,
  taskId: string,
): Promise<{ computer: ComputerSessionSummary | null; device: ComputerSessionSummary | null }> {
  const first = await invoke('computer.session', taskId)
  // Only a host that names its screens can have a device beside a computer.
  const beside =
    first?.screen && !isTestDevice(first.runtime.id)
      ? await invoke('computer.session', testDeviceScreen(taskId)).catch(() => null)
      : null
  const screens = threadScreens(first, beside)
  return {
    computer: screens.find((entry) => !isTestDevice(entry.runtime.id)) ?? null,
    device: screens.find((entry) => isTestDevice(entry.runtime.id)) ?? null,
  }
}

/** The thread any of its screens' names belongs to. */
export const threadOfScreen = (screen: string) =>
  isTestDevice(screen)
    ? screen.slice(TEST_DEVICE.length)
    : isComputerScreen(screen)
      ? screen.slice(COMPUTER.length)
      : screen

/**
 * What a thread's screen and its controls are called, so a simulated phone is never called a computer. Copy keys are
 * English source strings.
 */
export const screenWords = (runtimeId: string) => (isTestDevice(runtimeId) ? TEST_DEVICE_WORDS : COMPUTER_WORDS)
const COMPUTER_WORDS = {
  name: 'Computer',
  access: 'Computer access active',
  open: 'Open computer',
  view: 'View computer',
  close: 'Close computer',
  options: 'Computer options',
  screen: 'Computer screen',
  type: 'Type on the computer',
  stop: 'Stop computer use',
  stopFailed: 'Could not stop computer use',
  stopHelp: 'Ends this thread’s access to the computer.',
  stopAgentHelp: 'Stops the agent’s work in this thread. Access to the computer stays.',
  inputHint: 'Click to use your mouse and keyboard on this computer. Click outside to stop.',
}
const TEST_DEVICE_WORDS: typeof COMPUTER_WORDS = {
  name: 'Test device',
  access: 'Using a test device',
  open: 'Open test device',
  view: 'View test device',
  close: 'Close test device',
  options: 'Test device options',
  screen: 'Test device screen',
  type: 'Type on the test device',
  stop: 'Stop using test device',
  stopFailed: 'Could not stop using the test device',
  stopHelp: 'Ends this thread’s access to the test device.',
  stopAgentHelp: 'Stops the agent’s work in this thread. Access to the test device stays.',
  inputHint: 'Click to use your mouse and keyboard on this test device. Click outside to stop.',
}

/**
 * A shared screen's name and the quiet words after it, each said once: a test device's system version, which its host
 * gives after the model, or the computer an app or display belongs to.
 */
export function screenTitle({ target, runtime }: Pick<ComputerSessionSummary, 'target' | 'runtime'>): {
  name: string
  detail?: string
} {
  if (!isTestDevice(runtime.id))
    return { name: target.name, ...(runtime.name && runtime.name !== target.name ? { detail: runtime.name } : {}) }
  const [name, ...rest] = target.name.split(' · ')
  return { name: name!, ...(rest.length ? { detail: rest.join(' · ') } : {}) }
}

/** The app whose window is shared, for "Agent is using Notes"; null for a whole screen. */
export const screenApp = ({ target }: Pick<ComputerSessionSummary, 'target'>): string | null =>
  target.kind === 'app' ? target.name : null

/** Who has the screen, for its status and its Take over. */
export const screenHolder = (
  session: Pick<ComputerSessionSummary, 'controller' | 'controlledHere'> & { paused?: boolean },
): ControlHolder => controlHolder({ ...session, controller: session.controller.kind })

export const screenThing = (runtimeId: string): ControlledThing => (isTestDevice(runtimeId) ? 'device' : 'screen')

/** Nobody uses the screen and the person has not handed it back just now, so their first click or touch takes it. */
export const screenTakenByUse = (session: Pick<ComputerSessionSummary, 'controller' | 'released'>): boolean =>
  session.controller.kind === 'none' && !session.released

/**
 * A display whose host cannot see the person using the real mouse or keyboard says so before automation relies on it.
 * A test device has no mouse or keyboard of its own to say it about.
 */
export const LOCAL_INPUT_LIMIT =
  'Ramu cannot tell when you use this computer’s mouse or keyboard. Take over before using it yourself.'

export const showsLocalInputLimit = (session: ComputerSessionSummary): boolean =>
  session.target.kind === 'display' && session.detectsLocalInput === false && !isTestDevice(session.runtime.id)

/** Whether a computer's screen plays as live video: this Mac's own, or a test device's from Simlock. */
export const streamsVideo = (runtimeId: string) => runtimeId === 'local' || isTestDevice(runtimeId)
