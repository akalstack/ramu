// `ramu browser`: the host browser on this computer and the devices allowed to watch it.
import { defineCommand } from 'citty'
import { invoke, leaf } from './shared'

const status = leaf('browser status', {
  meta: { name: 'status', description: 'Show the host browser (the default)' },
  run: async () => console.log(JSON.stringify(await invoke('hostBrowser.status'), null, 2)),
})

const setup = leaf('browser setup', {
  meta: { name: 'setup', description: 'Provision sandboxed Chromium on this host' },
  run: async () => {
    console.log('Setting up sandboxed Chromium on this host. A compatible runtime is downloaded if needed.')
    await invoke('hostBrowser.setup')
    console.log(
      'Host browser ready. No website was opened. Use ramu browser grant <device> <thread> for remote viewing.',
    )
  },
})

const stop = leaf('browser stop', {
  meta: { name: 'stop', description: 'Stop the host browser and revoke device grants' },
  run: async () => {
    await invoke('hostBrowser.stop')
    console.log('Host browser stopped; device grants revoked. The next tab starts it again.')
  },
})

const threads = leaf('browser threads', {
  meta: { name: 'threads', description: 'List thread IDs, for grant and revoke' },
  run: async () => {
    for (const task of await invoke('tasks.list')) console.log(`${task.id}  ${task.title}`)
  },
})

const grants = leaf('browser grants', {
  meta: { name: 'grants', description: 'List current browser device grants' },
  run: async () => console.log(JSON.stringify(await invoke('hostBrowser.grants'), null, 2)),
})

const target = {
  device: { type: 'positional', required: true, description: 'A paired device ID from ramu devices' },
  thread: { type: 'positional', required: true, description: 'A thread ID from ramu browser threads' },
} as const

const grant = leaf('browser grant', {
  meta: {
    name: 'grant',
    description: 'Grant a paired owner device one hour of browser viewing and control for one thread',
  },
  args: target,
  run: async ({ args }) => {
    await invoke('hostBrowser.grant', [args.device, args.thread])
    console.log('Browser access granted for one hour to this device/thread only.')
  },
})

const revoke = leaf('browser revoke', {
  meta: { name: 'revoke', description: 'Revoke that device/thread grant and pause its control' },
  args: target,
  run: async ({ args }) => {
    await invoke('hostBrowser.revoke', [args.device, args.thread])
    console.log('Browser access revoked.')
  },
})

export const browserCommand = defineCommand({
  meta: { name: 'browser', description: 'The host browser on this computer' },
  default: 'status',
  subCommands: { status, setup, stop, threads, grants, grant, revoke },
})
