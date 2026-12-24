// What Ramu can do on a host, as one list the desktop and the phone both draw at the top of Settings → Tools,
// and what needs the person in each settings group. Text is English copy keys with `{0}` values, translated where drawn.
import { ACCESS_LABELS } from './accessLabels'
import type { SettingsMenuGroup, SettingsMenuId } from './settingsMenu'
import type { AppPreferences } from './types'

export type GrantPreferences = Pick<
  AppPreferences,
  'threadsStartThreads' | 'keepAwake' | 'defaultAccess' | 'notifications'
>

/** What the host said about the grants that are not preferences; null while it has not said, or cannot. */
export interface GrantInput {
  preferences: GrantPreferences
  /** Computer use has no switch: the thread's access mode decides. It is listed only while macOS permissions are missing. */
  computer?: { permissionsMissing: boolean } | null
  testDevices?: { enabled: boolean; installed: boolean } | null
  connectors?: { id: string; name: string; enabled: boolean; needsSignIn: boolean }[] | null
  channels?: { id: string; kind: string; account: string; linked: boolean }[] | null
}

/**
 * How a grant changes. `setting` writes a shared preference through the settings patch, so it applies on every host
 * Settings shows and records who changed it; `call` is a host method that takes `on`; `open` has no switch and opens
 * its setting.
 */
export type GrantControl =
  | { kind: 'setting'; path: string; on: unknown; off: unknown }
  | { kind: 'call'; method: 'testDevices.setEnabled' }
  | { kind: 'connector'; id: string }
  | { kind: 'open' }

export interface Grant {
  id: string
  title: string
  /** The grant's state in a few words. */
  detail: string
  values?: Record<string, string | number>
  /** `setup`: it cannot be on until the person sets it up, so it offers **Set up** instead of a switch. */
  state: 'on' | 'off' | 'setup'
  control: GrantControl
  /** Where the setting itself lives, for **Set up** and for the row's link. */
  section: SettingsMenuId
  /** The row in that section, by its title. */
  target?: string
  /** It is on, but cannot work until the person does something: the group's top says so. */
  attention?: string
}

/** Every grant, in the order the page lists them: what reaches the person's machine first, then what reaches others. */
export function ramuGrants(input: GrantInput): Grant[] {
  const { preferences } = input
  const grants: Grant[] = []
  // The browser and the computer follow the thread's access mode, so only the macOS permissions computer use still
  // needs are listed.
  if (input.computer?.permissionsMissing)
    grants.push({
      id: 'computer',
      title: 'Computer use',
      detail: 'Needs macOS permissions',
      state: 'setup',
      control: { kind: 'open' },
      section: 'computer',
      target: 'App control',
      attention: 'Computer use needs macOS permissions',
    })
  const devices = input.testDevices
  if (devices)
    grants.push(
      devices.installed || devices.enabled
        ? {
            id: 'test-devices',
            title: 'Let threads use test devices',
            detail: devices.enabled ? 'Threads get their own simulator or emulator' : 'Off',
            state: devices.enabled ? 'on' : 'off',
            control: { kind: 'call', method: 'testDevices.setEnabled' },
            section: 'devices',
            target: 'Let threads use test devices',
          }
        : {
            id: 'test-devices',
            title: 'Let threads use test devices',
            detail: 'Not set up on this host',
            state: 'setup',
            control: { kind: 'open' },
            section: 'devices',
            target: 'Setup',
          },
    )
  grants.push({
    id: 'threads-start-threads',
    title: 'Let threads start threads',
    detail: preferences.threadsStartThreads ? 'Threads can hand work to new threads' : 'Off',
    state: preferences.threadsStartThreads ? 'on' : 'off',
    control: { kind: 'setting', path: 'threadsStartThreads', on: true, off: false },
    section: 'threads',
    target: 'Let threads start threads',
  })
  grants.push({
    id: 'access',
    title: 'Default access',
    detail: ACCESS_LABELS[preferences.defaultAccess],
    state: 'on',
    control: { kind: 'open' },
    section: 'agent-setup',
    target: 'Default access',
  })
  grants.push({
    id: 'keep-working',
    title: 'Keep working while I’m away',
    detail: preferences.keepAwake ? 'This host stays awake for threads and routines' : 'Off',
    state: preferences.keepAwake ? 'on' : 'off',
    control: { kind: 'setting', path: 'keepAwake', on: true, off: false },
    section: 'system',
    target: 'Keep working while I’m away',
  })
  const finished = preferences.notifications.notifyFinished
  grants.push({
    id: 'notifications',
    title: 'Notifications',
    detail: finished ? 'When a thread finishes, fails or needs you' : 'When a thread fails or needs you',
    state: finished ? 'on' : 'off',
    control: { kind: 'setting', path: 'notifications.notifyFinished', on: true, off: false },
    section: 'notifications',
    target: 'Also notify me when threads finish',
  })
  const connectors = input.connectors
  if (connectors && !connectors.length)
    grants.push({
      id: 'connectors',
      title: 'Connectors',
      detail: 'None connected',
      state: 'setup',
      control: { kind: 'open' },
      section: 'connectors',
      target: 'Services',
    })
  for (const connector of connectors ?? []) {
    // A built-in service's id is its lowercase name (`linear`); people read it as the service's own.
    const name = connector.name.charAt(0).toUpperCase() + connector.name.slice(1)
    grants.push({
      id: `connector:${connector.id}`,
      title: name,
      detail: connector.needsSignIn ? 'Needs sign-in' : connector.enabled ? 'Connected' : 'Off',
      state: connector.needsSignIn && !connector.enabled ? 'setup' : connector.enabled ? 'on' : 'off',
      control: connector.needsSignIn && !connector.enabled ? { kind: 'open' } : { kind: 'connector', id: connector.id },
      section: 'connectors',
      target: 'Services',
      ...(connector.enabled && connector.needsSignIn ? { attention: '{0} needs sign-in' } : {}),
      values: { 0: name },
    })
  }
  const channels = input.channels
  if (channels && !channels.length)
    grants.push({
      id: 'channels',
      title: 'Chat apps',
      detail: 'Talk to Ramu from Slack, Discord, Telegram or WhatsApp',
      state: 'setup',
      control: { kind: 'open' },
      section: 'chat-apps',
      target: 'Linked chat apps',
    })
  for (const channel of channels ?? [])
    grants.push({
      id: `channel:${channel.id}`,
      title: channel.account || channel.kind,
      detail: channel.linked ? 'Linked to you' : 'Waiting for your link code',
      state: channel.linked ? 'on' : 'setup',
      control: { kind: 'open' },
      section: 'chat-apps',
      target: 'Linked chat apps',
    })
  return grants
}

/** Whether a grant's switch is on, for a grant that has one. */
export const grantHasSwitch = (grant: Grant) => grant.state !== 'setup' && grant.control.kind !== 'open'

/** The preference edit turning a `setting` grant on or off. */
export function grantSettingEdit(grant: Grant, on: boolean): [path: string, value: unknown] | null {
  return grant.control.kind === 'setting' ? [grant.control.path, on ? grant.control.on : grant.control.off] : null
}

/** One thing a settings group opens on: what needs the person there, with the button that fixes it. */
export interface SettingsAttention {
  group: SettingsMenuGroup
  text: string
  values?: Record<string, string | number>
  action: string
  section: SettingsMenuId
  target?: string
}

export interface AttentionInput {
  grants?: Grant[]
  /** Providers turned on here whose sign-in has ended. */
  signedOut?: string[]
  /** The day the Ramu account signed this host, or this phone, out, as the reader sees dates. */
  accountEnded?: { on: string; device: 'host' | 'phone' } | null
  /** Linked hosts running an older Ramu than this app. */
  outdatedHosts?: string[]
  /** A newer Ramu for this host, when there is one. */
  appUpdate?: string | null
}

/** What needs the person, each under the group whose page fixes it. */
export function settingsAttention(input: AttentionInput): SettingsAttention[] {
  const items: SettingsAttention[] = []
  if (input.accountEnded)
    items.push({
      group: 'You',
      text:
        input.accountEnded.device === 'phone'
          ? 'The Ramu account signed this phone out on {0}'
          : 'The Ramu account signed this host out on {0}',
      values: { 0: input.accountEnded.on },
      action: 'Sign in',
      section: 'account',
    })
  for (const provider of input.signedOut ?? [])
    items.push({
      group: 'You',
      text: '{0} is signed out',
      values: { 0: provider },
      action: 'Sign in',
      section: 'providers',
    })
  for (const grant of input.grants ?? [])
    if (grant.attention)
      items.push({
        group: 'Tools',
        text: grant.attention,
        ...(grant.values ? { values: grant.values } : {}),
        action: 'Set up',
        section: grant.section,
        ...(grant.target ? { target: grant.target } : {}),
      })
  for (const host of input.outdatedHosts ?? [])
    items.push({
      group: 'Hosts and devices',
      text: '{0} runs an older Ramu',
      values: { 0: host },
      action: 'Update',
      section: 'remote',
      target: 'Hosts you use',
    })
  if (input.appUpdate)
    items.push({
      group: 'App',
      text: 'Ramu {0} is ready',
      values: { 0: input.appUpdate },
      action: 'Update',
      section: 'about',
    })
  return items
}
