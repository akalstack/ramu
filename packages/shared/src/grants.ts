// What Ramu can do on a host, as one list the desktop and the phone both draw at the top of Settings → Work and tools,
// and what needs the person in each settings group. Text is English copy keys with `{0}` values, translated where drawn.
import { ACCESS_LABELS } from './accessLabels'
import { threadNoticesOn, withThreadNotices } from './chat/noticeRouting'
import type { SettingsMenuGroup, SettingsMenuId } from './settingsMenu'
import type { AppPreferences } from './types'

export type GrantPreferences = Pick<
  AppPreferences,
  'browserControl' | 'threadsStartThreads' | 'keepAwake' | 'defaultAccess' | 'morningBrief' | 'notifications'
>

/** What the host said about the grants that are not preferences; null while it has not said, or cannot. */
export interface GrantInput {
  preferences: GrantPreferences
  computer?: { enabled: boolean; available: boolean; permissionsMissing: boolean } | null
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
  | { kind: 'call'; method: 'computer.setEnabled' | 'testDevices.setEnabled' }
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

const BRIEF_DEFAULT = '08:00'

/** Every grant, in the order the page lists them: what reaches the person's machine first, then what reaches others. */
export function ramuGrants(input: GrantInput): Grant[] {
  const { preferences } = input
  const grants: Grant[] = []
  const computer = input.computer
  grants.push(
    !computer || (!computer.available && !computer.enabled)
      ? {
          id: 'computer',
          title: 'Computer use',
          detail: computer ? 'Not set up on this host' : 'Not available on this host',
          state: 'setup',
          control: { kind: 'open' },
          section: 'computer',
          target: 'Computer use',
        }
      : {
          id: 'computer',
          title: 'Computer use',
          detail: computer.enabled ? 'Threads can see and use this computer’s apps' : 'Off',
          state: computer.enabled ? 'on' : 'off',
          control: { kind: 'call', method: 'computer.setEnabled' },
          section: 'computer',
          target: 'Computer use',
          ...(computer.enabled && computer.permissionsMissing
            ? { attention: 'Computer use needs macOS permissions' }
            : {}),
        },
  )
  grants.push({
    id: 'browser',
    title: 'Browser control',
    detail: preferences.browserControl ? 'Threads can open and use websites' : 'Off',
    state: preferences.browserControl ? 'on' : 'off',
    control: { kind: 'setting', path: 'browserControl', on: true, off: false },
    section: 'browser',
    target: 'Agent browser',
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
    section: 'models',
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
  const noticesOn = threadNoticesOn(preferences.notifications.muted)
  grants.push({
    id: 'notifications',
    title: 'Notifications',
    detail: noticesOn ? 'When a thread finishes, fails or needs you' : 'Off',
    state: noticesOn ? 'on' : 'off',
    control: {
      kind: 'setting',
      path: 'notifications.muted',
      on: withThreadNotices(preferences.notifications.muted, true),
      off: withThreadNotices(preferences.notifications.muted, false),
    },
    section: 'notifications',
    target: 'Muted notifications',
  })
  const brief = preferences.morningBrief !== 'off'
  grants.push({
    id: 'morning-brief',
    title: 'Morning brief',
    detail: brief ? 'Every day at {0}' : 'Off',
    ...(brief ? { values: { 0: preferences.morningBrief } } : {}),
    state: brief ? 'on' : 'off',
    control: { kind: 'setting', path: 'morningBrief', on: BRIEF_DEFAULT, off: 'off' },
    section: 'notifications',
    target: 'Morning brief',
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
  /** Linked hosts running an older Ramu than this app. */
  outdatedHosts?: string[]
  /** A newer Ramu for this host, when there is one. */
  appUpdate?: string | null
}

/** What needs the person, each under the group whose page fixes it. */
export function settingsAttention(input: AttentionInput): SettingsAttention[] {
  const items: SettingsAttention[] = []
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
        group: 'Work and tools',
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
