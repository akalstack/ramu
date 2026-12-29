import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { memorySize } from '@ramu/shared/resources'
import {
  hasUnsavedWork,
  isLeftoverItem,
  isUnlinkedItem,
  isScratchpadItem,
  isSafeToFree,
  isLooseWorktree,
  STORAGE_UNDO_TEXT,
  STORAGE_USE_LABEL,
  storageDisks,
  storageFreeDecision,
  storageItemLine,
  type StorageCaller,
  type StorageItem,
  type StorageSnapshot,
} from '@ramu/shared/storage'
import type { StorageService } from './storage'

export interface StorageToolHost {
  /** The calling thread with the threads it started or follows. */
  caller(): StorageCaller
  /** The person's approval card; resolves false when they decline. */
  ask(detail: string, signal: AbortSignal): Promise<boolean>
  /** Whether the thread acts without asking (Full access): what still needs the person's word is left alone. */
  actsFreely(): boolean
}

/** Items a status lists at most, biggest first; the rest are counted in the totals. */
const LISTED = 40

/** Each disk Ramu uses, for storage_status and a problem report. */
export const describeDisks = (snapshot: StorageSnapshot) =>
  storageDisks(snapshot).map((disk) => ({
    id: disk.id,
    disk: disk.name ?? 'system disk',
    ...(disk.space
      ? { free: memorySize(disk.space.freeBytes), total: memorySize(disk.space.totalBytes) }
      : { connected: false }),
    low: disk.low,
    critical: disk.critical,
    usedFor: disk.uses.map((use) => STORAGE_USE_LABEL[use]),
    ramu: memorySize(disk.ramuBytes),
    byKind: Object.fromEntries(Object.entries(disk.totals).map(([kind, bytes]) => [kind, memorySize(bytes ?? 0)])),
  }))

const reason = ({ blocked }: StorageItem) =>
  blocked?.text.replace(/\{(\w+)\}/g, (whole, key: string) => blocked.values?.[key] ?? whole)

const describe = (item: StorageItem, caller: StorageCaller) => ({
  id: item.id,
  kind: item.category,
  label: item.label,
  path: item.path,
  size: memorySize(item.bytes),
  bytes: item.bytes,
  ...(item.disk ? { disk: item.disk } : {}),
  ...(item.shares ? { freesUpTo: true } : {}),
  ...(item.branch ? { branch: item.branch } : {}),
  ...(item.merged ? { merged: true } : {}),
  ...(item.blocked ? { staysBecause: reason(item) } : {}),
  ...(item.taskId ? { threadId: item.taskId } : {}),
  ...(item.projectName ? { repository: item.projectName } : {}),
  ...(item.thread ? { thread: item.thread } : {}),
  ...(item.work ? { work: item.work } : {}),
  ...(item.busy ? { busy: true } : {}),
  removable: item.removable,
  safe: isSafeToFree(item),
  afterRemoval: isUnlinkedItem(item)
    ? 'Goes to Ramu’s trash, where the person can restore it'
    : STORAGE_UNDO_TEXT[item.undo],
  youMay: item.removable ? storageFreeDecision(caller, item) : 'refuse',
})

/**
 * storage_status and storage_free: what Ramu holds on the host's disk, and freeing it by the rules Free up space keeps.
 * A thread frees its own build caches and safe items of the threads it started or follows by itself, and asks the
 * person for anything else. Nothing outside Ramu's own folders is ever touched.
 */
export function registerStorageTools(server: McpServer, storage: StorageService, host: StorageToolHost): void {
  const result = async (work: () => Promise<unknown>) => {
    try {
      return { content: [{ type: 'text' as const, text: JSON.stringify(await work()) }] }
    } catch (e) {
      return { isError: true, content: [{ type: 'text' as const, text: e instanceof Error ? e.message : String(e) }] }
    }
  }
  server.registerTool(
    'storage_status',
    {
      description:
        "What Ramu holds on this host's disks: for each disk it uses its free and total space, whether it is low, and Ramu's use by kind (worktrees per thread, build caches and node_modules in them, recordings, screenshots, attachments, logs, its trash, old app updates, other caches), biggest first. Each item says whether its thread is archived, done or landed, whether it holds work not committed or pushed, whether it is safe to free and whether you may free it (allow, ask: the person's approval card, refuse). Freeing something on one disk does not help another. thread: none is a worktree in Ramu's folder no thread was made for, with its branch and why it stays; freesUpTo means its files are shared with others, so less may be freed. Figures come from a background measurement that may be minutes old; pass measure: true to wait for a fresh one, which can take a minute on large worktrees.",
      inputSchema: { measure: z.boolean().optional().describe('Measure again now and wait for it.') },
    },
    ({ measure }) =>
      result(async () => {
        if (measure) await storage.measure()
        const snapshot = await storage.snapshot()
        const caller = host.caller()
        const items = snapshot.items
        return {
          disks: describeDisks(snapshot),
          measuredAt: snapshot.measuredAt ? new Date(snapshot.measuredAt).toISOString() : null,
          measuring: snapshot.measuring,
          items: items.slice(0, LISTED).map((item) => describe(item, caller)),
          ...(items.length > LISTED ? { more: items.length - LISTED } : {}),
        }
      }),
  )
  server.registerTool(
    'storage_free',
    {
      description:
        "Free up space by removing items storage_status listed, by id. Worktrees are removed with their thread kept (its agent then reads the repository's checkout); a worktree holding work not committed or pushed has that work kept in Git under refs/ramu/kept/ first. Build caches are folders Git ignores, made again by the next install or build. You free your own build caches and safe items of threads you started or follow by yourself; in Full access the rest too, except what holds unsaved work, which stays and is reported as skipped; in other modes anything else asks the person on an approval card, and if they decline do not retry. Nothing outside Ramu's own folders is touched.",
      inputSchema: {
        ids: z.array(z.string().min(1).max(4096)).min(1).max(200).describe('Item ids from storage_status.'),
        why: z.string().min(1).max(500).describe('One line the person reads, such as "The disk is nearly full".'),
      },
    },
    ({ ids, why }, extra) =>
      result(async () => {
        const caller = host.caller()
        const free = host.actsFreely()
        const allowed: string[] = []
        const asks: StorageItem[] = []
        const refused: { id: string; reason: string }[] = []
        for (const id of new Set(ids)) {
          const item = storage.item(id)
          if (!item) {
            refused.push({ id, reason: 'Not in the last measurement; call storage_status again.' })
            continue
          }
          const decision = storageFreeDecision(caller, item)
          if (decision === 'allow') allowed.push(id)
          else if (decision === 'ask' && free) {
            if (hasUnsavedWork(item))
              refused.push({ id, reason: 'It holds work that is not committed or pushed. Tell the person instead.' })
            else allowed.push(id)
          } else if (decision === 'ask') asks.push(item)
          else
            refused.push({
              id,
              reason: isUnlinkedItem(item)
                ? 'It may be the person’s own folder, so they choose it in Free up space.'
                : 'Ramu does not remove this from here.',
            })
        }
        let confirmed: string[] = []
        if (asks.length) {
          const unsaved = asks.filter(hasUnsavedWork)
          const detail = [
            `Free up space: ${why}`,
            ...asks.slice(0, 15).map((item) => `• ${storageItemLine(item)}`),
            ...(asks.length > 15 ? [`…and ${asks.length - 15} more`] : []),
            ...(unsaved.length
              ? [
                  `${unsaved.length} hold work that is not committed or pushed; it is kept in Git under refs/ramu/kept/ before the folder goes.`,
                ]
              : []),
            'Removing these cannot be undone from Ramu.',
          ].join('\n')
          if (!(await host.ask(detail, extra.signal)))
            throw new Error('The person chose not to remove these. Do not retry.')
          allowed.push(...asks.map((item) => item.id))
          // The person just agreed to each scratchpad and leftover folder named too, also one that finished lately.
          confirmed = [
            ...unsaved,
            ...asks.filter((item) => isScratchpadItem(item) || isLeftoverItem(item) || isLooseWorktree(item)),
          ].map((item) => item.id)
        }
        const freed = allowed.length ? await storage.free(allowed, confirmed) : null
        return {
          freed: `${freed?.upTo ? 'up to ' : ''}${memorySize(freed?.freedBytes ?? 0)}`,
          removed: (freed?.removed ?? []).map((entry) => ({
            id: entry.id,
            label: entry.label,
            size: memorySize(entry.bytes),
            afterRemoval: STORAGE_UNDO_TEXT[entry.undo],
            ...(entry.keptAt ? { keptAt: entry.keptAt } : {}),
          })),
          skipped: [...refused, ...(freed?.skipped ?? []).map(({ id, reason }) => ({ id, reason }))],
        }
      }),
  )
}
