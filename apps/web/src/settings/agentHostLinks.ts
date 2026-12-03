import type { ListedHostInfo } from '@ramu/shared/account'
import type { AgentHostSummary, Computer, NetworkDevice } from '@ramu/shared/types'
import { permissionsFor } from '@ramu/shared/devicePermissions'

export const sameAddress = (a: string, b: string) => a.replace(/\/+$/, '') === b.replace(/\/+$/, '')

/** Connected hosts agents could use. An SSH address is a tunnel that only this window can reach. */
export const agentReachable = (computers: Computer[]) =>
  computers.filter((computer) => !computer.local && !computer.ssh && !!computer.url && computer.status === 'connected')

/**
 * Every computer whose agents could start threads here: a host added with a code, and each paired computer with full
 * access, whether its Agents permission is allowed yet or not, so it can be allowed where it is listed.
 */
export const agentSenders = (devices: NetworkDevice[]) =>
  devices.filter(
    (device) =>
      device.kind === 'host' ||
      !!device.agentHost ||
      (device.role !== 'viewer' && permissionsFor(device.os).includes('agents')),
  )

/** Another host this computer's agents could start threads on, as far as this window knows it. */
export interface LinkTarget {
  name: string
  /** Connected from this window: linked through its own pairing, once that host allows Agents for it. */
  computer?: Computer & { url: string }
  /** Listed in this host's Ramu account: linked without asking anyone, when that host allows it. */
  listed?: ListedHostInfo
}

/** The agent host a target already is, if linked. */
export const linkedAs = (target: LinkTarget, hosts: AgentHostSummary[]): AgentHostSummary | undefined =>
  hosts.find(
    (host) =>
      (!!target.listed && host.listedId === target.listed.id) ||
      (!!target.computer &&
        [target.computer.url, ...(target.computer.routes ?? [])].some(
          (address) => !!address && sameAddress(address, host.address),
        )) ||
      host.name.toLowerCase() === target.name.toLowerCase(),
  )

/**
 * One other host under Linked hosts, with both directions: whether agents here start threads there (`outgoing`), and
 * the pairings through which its agents start threads here (`incoming`: its desktop's pairing, whose Agents permission
 * lets them in, and the host pairing that follows).
 */
export interface LinkedHostRow {
  key: string
  name: string
  target: LinkTarget
  outgoing?: AgentHostSummary
  incoming: NetworkDevice[]
}

/** A host pairing is named after its host with " (agents)" after it; the row goes by the host's own name. */
const hostNameOf = (device: NetworkDevice) => device.name.replace(/\s*\(agents\)\s*$/i, '').trim() || device.name

/**
 * Every other host this host links with, one row each, merged from the hosts this window is connected to, the hosts in
 * the Ramu account, the hosts agents here already use (some added with `ramu hosts add`) and the computers whose agents
 * may start threads here. The same host reached several ways is one row, matched by address, account listing or name.
 */
export function linkedHostRows({
  computers,
  hosts,
  listed,
  incoming,
}: {
  computers: Computer[]
  hosts: AgentHostSummary[]
  listed: ListedHostInfo[]
  incoming: NetworkDevice[]
}): LinkedHostRow[] {
  const rows: LinkedHostRow[] = []
  const named = (name: string) => rows.find((row) => row.name.toLowerCase() === name.toLowerCase())
  for (const computer of agentReachable(computers))
    if (computer.url)
      rows.push({
        key: `computer:${computer.id}`,
        name: computer.name,
        target: { name: computer.name, computer: { ...computer, url: computer.url } },
        incoming: [],
      })
  for (const host of listed) {
    const row = named(host.name)
    if (row) row.target = { ...row.target, listed: host }
    else
      rows.push({ key: `listed:${host.id}`, name: host.name, target: { name: host.name, listed: host }, incoming: [] })
  }
  for (const host of hosts) {
    const row = rows.find((entry) => !entry.outgoing && linkedAs(entry.target, [host]))
    if (row) row.outgoing = host
    else
      rows.push({ key: `host:${host.id}`, name: host.name, target: { name: host.name }, outgoing: host, incoming: [] })
  }
  for (const device of incoming) {
    const name = hostNameOf(device)
    const row = named(name)
    if (row) row.incoming.push(device)
    else rows.push({ key: `device:${device.id}`, name, target: { name }, incoming: [device] })
  }
  return rows
}
