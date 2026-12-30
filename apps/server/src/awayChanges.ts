// Changes from Customize for a host that is away: kept on this host until that one takes them, and, on the host they are
// for, kept until a person there confirms or refuses. Nothing here changes a tool by itself.
import { randomUUID } from 'node:crypto'
import {
  awayChangesSchema,
  isAbout,
  mergeAway,
  sameHash,
  type AskedChange,
  type AwayChange,
} from '@ramu/shared/awayChanges'
import { customizeItems, type HostSetup } from '@ramu/shared/customizeList'
import type { ToolOffer } from '@ramu/shared/toolSync'
import type { Workspace } from './workspace/workspace'
import { acceptOffer, receiveTools, type ToolSources } from './toolSync'
import { hostDisplayName } from './remote/hostName'

const PENDING_KEY = 'tool-sync-pending'
const ASKED_KEY = 'tool-sync-asked'
const TAKEN_KEY = 'tool-sync-taken'
/** As long as a tool another host sent waits for a review: after that it is no longer what anyone expects to happen. */
const KEPT_MS = 30 * 24 * 60 * 60_000
const MOST = 300

function read(workspace: Workspace, key: string): AwayChange[] {
  const parsed = awayChangesSchema.safeParse(workspace.getAppState<unknown>(key, []))
  return parsed.success ? parsed.data.filter((change) => change.at > Date.now() - KEPT_MS) : []
}

export const pendingChanges = (workspace: Workspace) => read(workspace, PENDING_KEY)

/** Keeps a change for a host that is away, in place of, or joined to, an earlier one for the same item there. */
export function holdChange(workspace: Workspace, incoming: AwayChange) {
  // This host says who asks and when, so a device cannot name another or make a change outlive the others.
  const next = { ...incoming, id: randomUUID(), from: hostDisplayName(), at: Date.now() }
  const kept = pendingChanges(workspace)
  const held = kept.find((change) => change.to.hostId === next.to.hostId && isAbout(change, next))
  const others = kept.filter((change) => change !== held)
  workspace.setAppState(PENDING_KEY, [held ? mergeAway(held, next) : next, ...others].slice(0, MOST))
}

/** Returns whether any was kept here. */
export function dropChanges(workspace: Workspace, ids: readonly string[]) {
  const kept = pendingChanges(workspace)
  const left = kept.filter((change) => !ids.includes(change.id))
  if (left.length === kept.length) return false
  workspace.setAppState(PENDING_KEY, left)
  return true
}

/**
 * Takes changes asked while this host was away. One to add goes with the tools other hosts sent, for their usual
 * review; the rest wait to be confirmed. The ids returned are safe here, so the host that kept them may drop them.
 */
export function receiveChanges(sources: ToolSources, changes: readonly AwayChange[]): string[] {
  const { workspace } = sources
  const taken = new Set(workspace.getAppState<string[]>(TAKEN_KEY, []))
  // One sent again, because the answer to the first time was lost, was already asked and maybe answered.
  const fresh = changes.filter((change) => !taken.has(change.id)).sort((a, b) => a.at - b.at)
  if (fresh.length) {
    let asked = read(workspace, ASKED_KEY)
    for (const change of fresh) {
      if (change.want.do === 'add') {
        receiveTools(sources, [change.want.tool], change.from || change.to.name, false, true)
        continue
      }
      const held = asked.find((entry) => isAbout(entry, change))
      asked = [held ? mergeAway(held, change) : change, ...asked.filter((entry) => entry !== held)]
    }
    workspace.setAppState(ASKED_KEY, asked.slice(0, MOST))
    workspace.setAppState(TAKEN_KEY, [...fresh.map((change) => change.id), ...taken].slice(0, MOST))
  }
  return changes.map((change) => change.id)
}

/** Takes what a linked host offers. `changes` in the answer tells it what it no longer has to keep. */
export function takeOffer(sources: ToolSources, offer: ToolOffer) {
  const accepted = acceptOffer(sources, offer)
  // Changes a newer Ramu writes in a way this one cannot read stay with the host that keeps them.
  const changes = awayChangesSchema.safeParse(offer.changes ?? [])
  return { ...accepted, changes: changes.success ? receiveChanges(sources, changes.data) : [] }
}

export function answerChange(workspace: Workspace, id: string) {
  workspace.setAppState(
    ASKED_KEY,
    read(workspace, ASKED_KEY).filter((change) => change.id !== id),
  )
}

/** What this host has, in the shape the list compares hosts by. */
const setupHere = ({ connectors, plugins, learning, getMcpConnector }: ToolSources): HostSetup => ({
  hostId: '',
  ...(connectors ? { connectors: connectors.list() } : {}),
  ...(plugins ? { plugins: plugins.list() } : {}),
  ...(learning ? { skills: learning.skills() } : {}),
  ...(getMcpConnector ? { mcp: getMcpConnector().list() } : {}),
})

const plain = (text: string) => text

/** Nothing is left to do: the item already is as it was asked to be. */
function done({ want }: AwayChange, item: { name: string; source: string; item: { on: boolean; state: string } }) {
  if (want.do !== 'change') return false
  const edited = !want.edit || (item.name === want.edit.name && item.source === want.edit.url)
  // One that waits for a sign-in is neither: turning it off still means something.
  const isOff = !item.item.on && item.item.state === 'Off'
  return edited && (want.on === undefined || (want.on ? item.item.on : isOff))
}

/**
 * The changes that wait here for a person, each compared with what this host has now. One about an item that is gone, or
 * that already is as asked, is dropped.
 */
export function askedChanges(
  sources: ToolSources,
  portable: NonNullable<HostSetup['sync']>['portable'],
): AskedChange[] {
  const kept = read(sources.workspace, ASKED_KEY)
  if (!kept.length) return []
  const setup: HostSetup = { ...setupHere(sources), sync: { portable, waiting: [] } }
  const left: AwayChange[] = []
  const asked = kept.flatMap((change): AskedChange[] => {
    const items = customizeItems(change.kind, setup, plain)
    if (!items) {
      left.push(change)
      return []
    }
    const named = items.filter((item) => item.name === change.name && !item.item.fixed && item.item.id !== null)
    const same = items.find((item) => !item.item.fixed && isAbout(change, { ...item, same: sameHash(item.same) }))
    const found = same ?? named[0]
    if (!found?.item.id || done(change, found)) return []
    left.push(change)
    return [{ ...change, itemId: found.item.id, changed: !same, here: found.source }]
  })
  if (left.length !== kept.length) sources.workspace.setAppState(ASKED_KEY, left)
  return asked
}
