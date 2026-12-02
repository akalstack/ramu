import type { AgentHostSummary, Computer, NetworkDevice } from '@ramu/shared/types'
import { permissionsFor } from '@ramu/shared/devicePermissions'

export const sameAddress = (a: string, b: string) => a.replace(/\/+$/, '') === b.replace(/\/+$/, '')

/** Connected hosts agents could use. An SSH address is a tunnel that only this window can reach. */
export const agentReachable = (computers: Computer[]) =>
  computers.filter((computer) => !computer.local && !computer.ssh && !!computer.url && computer.status === 'connected')

/** Whether agents already use every one of `computers`. False with none, so the switch never reads on for nothing. */
export const agentsOnEverywhere = (computers: Computer[], hosts: AgentHostSummary[]) =>
  computers.length > 0 &&
  computers.every((computer) => hosts.some((host) => sameAddress(host.address, computer.url ?? '')))

/**
 * The agent host a host listed in the Ramu account already is: one linked through the account, or one added with a code
 * under the same name.
 */
export const linkedForListing = (listed: { id: string; name: string }, hosts: AgentHostSummary[]) =>
  hosts.find((host) => host.listedId === listed.id) ??
  hosts.find((host) => host.name.toLowerCase() === listed.name.toLowerCase())

/** Agent hosts with no row in the host list, such as one added with `ramu hosts add`, so they stay visible. */
export const unlistedAgentHosts = (hosts: AgentHostSummary[], computers: Computer[]) =>
  hosts.filter(
    (host) =>
      // A host reached on one address and added for agents on another (its LAN versus its VPN) is still the same row.
      !computers.some((computer) =>
        [computer.url, ...(computer.routes ?? [])].some((address) => !!address && sameAddress(address, host.address)),
      ),
  )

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
