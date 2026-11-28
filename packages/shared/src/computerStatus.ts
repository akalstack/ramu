import type { ComputerSessionSummary, RamuMethods } from '@ramu/shared/api'

type Status = ReturnType<RamuMethods['computer.status']>

export function runtimeHelp(status: Status | null): string {
  if (!status) return 'Checking…'
  if (!status.runtime.available)
    return status.runtime.detail ?? 'Computer use is not available on this host. It currently supports macOS.'
  return `Ready on ${status.runtime.computer.name}. Each thread still needs your approval before the agent can see or control the screen.`
}

/** App control's state, with the pinned release when the host reports it. */
export function appControlHelp(status: Status | null): string {
  const apps = status?.apps
  if (!apps) return 'App control is not available on this host.'
  if (status.appUpdate?.updateAvailable)
    return `Open Computer Use ${status.appUpdate.installedVersion} is installed. Update to the tested version ${status.appUpdate.supportedVersion}.`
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
export const isTestDevice = (runtimeId: string) => runtimeId.startsWith('test-device:')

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
 * A display whose host cannot see the person using the real mouse or keyboard says so before automation relies on it.
 * A test device has no mouse or keyboard of its own to say it about.
 */
export const LOCAL_INPUT_LIMIT =
  'Ramu cannot tell when you use this computer’s mouse or keyboard. Take control before using it yourself.'

export const showsLocalInputLimit = (session: ComputerSessionSummary): boolean =>
  session.target.kind === 'display' && session.detectsLocalInput === false && !isTestDevice(session.runtime.id)

/** Whether a computer's screen plays as live video: this Mac's own, or a test device's from Simlock. */
export const streamsVideo = (runtimeId: string) => runtimeId === 'local' || isTestDevice(runtimeId)
