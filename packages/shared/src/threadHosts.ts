/** A host this app is paired with, and whether it can be asked now. */
export interface ThreadHost {
  id: string
  reachable: boolean
}

/** Where a linked thread lives, or why it cannot be opened: no host has it, or one that might could not be asked. */
export type ThreadLocation = { host: string } | 'deleted' | 'unreachable'

/**
 * A thread link names only the thread. It is usually on the host of the message that holds it, but an agent can start
 * threads on a linked host and name them too, so the other hosts are asked when that one does not have it. `hosts` lists
 * the message's own host first.
 */
export async function findThreadHost(
  hosts: readonly ThreadHost[],
  has: (host: string) => Promise<boolean>,
): Promise<ThreadLocation> {
  const [own, ...others] = hosts
  const ask = async (host: ThreadHost) => {
    if (!host.reachable) return null
    try {
      return await has(host.id)
    } catch {
      return null
    }
  }
  const first = own ? await ask(own) : null
  if (own && first) return { host: own.id }
  const answers = await Promise.all(others.map(ask))
  const found = others[answers.indexOf(true)]
  if (found) return { host: found.id }
  return [first, ...answers].includes(null) ? 'unreachable' : 'deleted'
}
