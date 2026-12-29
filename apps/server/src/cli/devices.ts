// `ramu devices`: paired devices, what each may use, and unused pairing offers. Works whether or not Ramu is running.
import { defineCommand } from 'citty'
import { DEVICE_PERMISSIONS, PERMISSION_LABEL, isDevicePermission } from '@ramu/shared/devicePermissions'
import { deviceRefusalText } from '@ramu/shared/deviceChanges'
import { translate } from '@ramu/shared/i18n'
import type { NetworkStatus } from '@ramu/shared/types/remote'
import { DeviceStore, isHostAccess } from '../remote/devices'
import { config, fail, leaf, tryInvoke } from './shared'

const store = () => new DeviceStore(config().devicesPath, config().deviceLifetimeMs)

function attempt<T>(work: () => T): T {
  try {
    return work()
  } catch (error) {
    fail((error as Error).message)
  }
}

const list = leaf('devices list', {
  meta: { name: 'list', description: 'List paired devices (the default)' },
  run: async () => {
    const devices = store().list()
    if (!devices.length) console.log('No paired devices. Run ramu pair.')
    const ago = (time: number | null) => (time ? new Date(time).toLocaleString() : 'never')
    for (const device of devices) {
      console.log(
        `${device.id}  ${device.name.padEnd(24)}  paired ${ago(device.createdAt)}  last seen ${ago(device.lastSeenAt)}  ${device.role}  expires ${ago(device.expiresAt)}`,
      )
      if (device.refused)
        console.log(
          `          ${translate('en', deviceRefusalText(device.refused), { 0: device.name })} (${ago(device.refused.at)})`,
        )
      if (device.kind === 'host')
        console.log(
          `          a paired host: starts and follows threads only, at most ${device.maxAccess ?? 'edits'} access; ${device.readsThreads ? 'can' : "can't"} read a thread by its link`,
        )
      else if (device.role !== 'viewer') {
        const held = store().permissionsOf(device.id)
        const granted = DEVICE_PERMISSIONS.filter((permission) => held[permission])
        console.log(`          can use: ${granted.length ? granted.join(', ') : 'nothing beyond threads and files'}`)
      }
    }
    const status = (await tryInvoke('network.status')) as NetworkStatus | null
    for (const request of status?.permissionRequests ?? [])
      console.log(
        `\n${request.deviceName} (${request.deviceId}) asks for ${request.permission}. Allow it with: ramu devices allow ${request.deviceId} ${request.permission}`,
      )
  },
})

const revoke = leaf('devices revoke', {
  meta: { name: 'revoke', description: 'Revoke one paired device, or all of them' },
  args: {
    id: {
      type: 'positional',
      required: true,
      valueHint: 'id|all',
      description: 'A device ID from ramu devices, or all',
    },
  },
  run: ({ args }) => {
    const revoked = attempt(() => store().revoke(args.id))
    if (!revoked.length) fail(`No paired device matches "${args.id}". Run ramu devices.`)
    for (const device of revoked) console.log(`Revoked ${device.id}  ${device.name}`)
  },
})

const SETTING = { allow: 'allowed', ask: 'ask', block: 'blocked' } as const
const SAID = { allowed: 'allowed', blocked: 'blocked, requests are declined', ask: 'ask first' } as const

function permissionCommand(action: keyof typeof SETTING, description: string) {
  return leaf(`devices ${action}`, {
    meta: { name: action, description },
    args: {
      id: { type: 'positional', required: true, description: 'A device ID from ramu devices' },
      permission: {
        type: 'positional',
        required: true,
        valueHint: DEVICE_PERMISSIONS.join('|'),
        description: 'What it may use',
      },
    },
    run: async ({ args }) => {
      const permission = args.permission
      if (!isDevicePermission(permission)) fail(`Permission must be one of ${DEVICE_PERMISSIONS.join(', ')}.`)
      const setting = SETTING[action]
      // Headless hosts set permissions here; Settings → Hosts and phones does the same on a desktop.
      const running = await tryInvoke('network.setDevicePermission', [args.id, permission, setting])
      if (!running) attempt(() => store().setState(args.id, permission, setting))
      console.log(`${PERMISSION_LABEL[permission]} for ${args.id}: ${SAID[setting]}.`)
    },
  })
}

const access = leaf('devices access', {
  meta: { name: 'access', description: 'The most access threads a paired host starts here may have (default edits)' },
  args: {
    id: { type: 'positional', required: true, description: 'A paired host ID from ramu devices' },
    access: { type: 'positional', required: true, valueHint: 'edits|auto|full', description: 'edits, auto or full' },
  },
  run: async ({ args }) => {
    const level = args.access
    if (!isHostAccess(level)) fail('Access must be edits, auto or full.')
    const running = await tryInvoke('network.setHostAccess', [args.id, level])
    if (!running) attempt(() => store().setMaxAccess(args.id, level))
    console.log(`Threads ${args.id} starts here get at most ${level} access.`)
    if (level !== 'edits')
      console.log(
        "Warning: that host's agent writes what these threads do. If it is compromised, it can run commands here without asking you.",
      )
  },
})

const threadLinks = leaf('devices thread-links', {
  meta: { name: 'thread-links', description: "Whether a paired host's agents may read a thread here by its link" },
  args: {
    id: { type: 'positional', required: true, description: 'A paired host ID from ramu devices' },
    allow: { type: 'positional', required: true, valueHint: 'on|off', description: 'on or off' },
  },
  run: async ({ args }) => {
    if (args.allow !== 'on' && args.allow !== 'off') fail('Say on or off.')
    const on = args.allow === 'on'
    const running = await tryInvoke('network.setHostReadsThreads', [args.id, on])
    if (!running) attempt(() => store().setReadsThreads(args.id, on))
    console.log(`Agents on ${args.id} ${on ? 'can' : "can't"} read a thread here when given its link.`)
  },
})

const offers = leaf('devices offers', {
  meta: { name: 'offers', description: 'List unused pairing offers (never their codes)' },
  run: () => {
    const open = store().offers()
    if (!open.length) console.log('No unused pairing offers.')
    for (const offer of open)
      console.log(`${offer.id}  ${offer.role.padEnd(6)}  expires ${new Date(offer.expiresAt).toLocaleString()}`)
  },
})

const cancel = leaf('devices cancel', {
  meta: { name: 'cancel', description: 'Withdraw an unused pairing offer' },
  args: { offer: { type: 'positional', required: true, description: 'An offer ID from ramu devices offers' } },
  run: ({ args }) => {
    if (!store().cancelOffer(args.offer)) fail(`No unused pairing offer "${args.offer}". Run ramu devices offers.`)
    console.log(`Cancelled offer ${args.offer}`)
  },
})

export const devicesCommand = defineCommand({
  meta: { name: 'devices', description: 'Paired devices and what each may use' },
  default: 'list',
  subCommands: {
    list,
    revoke,
    allow: permissionCommand('allow', 'Let a device use computer, browser, terminal, settings or agents'),
    ask: permissionCommand('ask', 'Take a permission away; the device can ask for it again'),
    block: permissionCommand('block', "Take it away and decline that device's requests for it"),
    access,
    'thread-links': threadLinks,
    offers,
    cancel,
  },
})
