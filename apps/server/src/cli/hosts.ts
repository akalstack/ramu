// `ramu hosts`: other hosts this host's agents may start threads on. Adding one pairs this host there and keeps the
// token in this host's credential store, so the running server does the work.
import { defineCommand } from 'citty'
import type { AgentHostSummary } from '@ramu/shared/types/remote'
import { call, fail, leaf } from './shared'

const hosts = () => call<AgentHostSummary[]>('network.agentHosts')

const list = leaf('hosts list', {
  meta: { name: 'list', description: "List other hosts this host's agents may start threads on (the default)" },
  run: async () => {
    const added = await hosts()
    if (!added.length) console.log('No hosts added. Run ramu pair on the other host, then ramu hosts add <link>.')
    for (const host of added)
      console.log(`${host.id.slice(0, 8)}  ${host.name.padEnd(20)}  ${host.address}  device ${host.deviceId} there`)
  },
})

const add = leaf('hosts add', {
  meta: {
    name: 'add',
    description: 'Add one, with the link or code from ramu pair there; it may only start and follow threads',
  },
  args: {
    address: {
      type: 'positional',
      required: true,
      description: 'The link from ramu pair there, or its address, such as http://100.64.0.2:7788',
    },
    code: { type: 'positional', required: false, description: 'The pairing code, when an address is given' },
    name: { type: 'string', description: 'What to call it here' },
  },
  run: async ({ args }) => {
    const before = new Set((await hosts()).map((host) => host.id))
    const after = await call<AgentHostSummary[]>('network.addAgentHost', [args.address, args.code ?? '', args.name])
    const added = after.find((host) => !before.has(host.id)) ?? after.at(-1)
    if (!added) fail('The host was not added. Check the address and code, then try again.')
    console.log(`Added ${added.name}. Agents here can now start threads there with host "${added.name}".`)
  },
})

const forget = leaf('hosts forget', {
  meta: { name: 'forget', description: 'Stop using a host here (revoke it on that host to end it there too)' },
  args: {
    host: {
      type: 'positional',
      required: true,
      valueHint: 'id|name',
      description: 'Its ID (or the first 8 characters) or name',
    },
  },
  run: async ({ args }) => {
    const named = args.host
    const host = (await hosts()).find(
      (entry) => entry.id === named || entry.name === named || (named.length >= 8 && entry.id.startsWith(named)),
    )
    if (!host) fail(`No added host matches "${named}". Run ramu hosts.`)
    await call('network.forgetAgentHost', [host.id])
    console.log(`Forgot ${host.name}. Revoke ${host.deviceId} on that host to end the pairing there too.`)
  },
})

export const hostsCommand = defineCommand({
  meta: { name: 'hosts', description: "Other hosts this host's agents may start threads on" },
  default: 'list',
  subCommands: { list, add, forget },
})
