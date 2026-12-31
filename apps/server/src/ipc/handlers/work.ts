import { z } from 'zod'
import { ARTIFACT_KINDS } from '@ramu/shared/artifacts'
import { byPlace } from '@ramu/shared/cursorPager'
import {
  artifactPlace,
  listWorkPulls,
  pullPlace,
  type WorkArtifactFilter,
  type WorkArtifactPage,
  type WorkPullFilter,
  type WorkPullPage,
  type WorkScope,
} from '@ramu/shared/chat/workPages'
import { workRoutines } from '@ramu/shared/chat/workContents'
import { workThreadsIn } from '@ramu/shared/donePages'
import { cursorArg, limitArg, readCursor, writeCursor } from '../../paging'
import { id } from '../schemas'
import type { RegisterHandlers } from '../types'

const scopeArg = z.object({ chat: id.optional(), roots: z.array(id).max(2000).optional() }).strict()
const query = z.string().max(200).optional()

/** What a project's threads made, for the lists beside it: every thread is looked at, also those no device holds. */
export const registerWorkHandlers: RegisterHandlers = (ctx) => {
  const threadsOf = (scope: WorkScope) => workThreadsIn(ctx.workspace.listPlaces(), scope)
  return {
    'work.pullRequests': {
      args: z.tuple([
        scopeArg,
        z
          .object({
            query,
            state: z.enum(['open', 'merged', 'closed']).optional(),
            checks: z.enum(['success', 'failure', 'pending']).optional(),
            repository: z.string().max(500).optional(),
          })
          .strict(),
        cursorArg,
        limitArg,
      ]),
      run: (scope: WorkScope, filter: WorkPullFilter, cursor: string | null, limit: number): WorkPullPage => {
        const index = ctx.pullRequestIndex
        const { listed, total, values, counts } = listWorkPulls(
          threadsOf(scope).flatMap((task) =>
            (index?.linkedOf(task.id) ?? []).map((link) => ({
              ...link,
              // A link kept from before its time was goes by when its thread finished.
              updatedAt: link.updatedAt ?? task.doneAt ?? 0,
              threadId: task.id,
              threadTitle: task.title,
            })),
          ),
          filter,
        )
        const after = readCursor(cursor, 2)
        const rest = after
          ? listed.filter((pull) => byPlace(pullPlace(pull), { at: Number(after[0]), id: after[1]! }) > 0)
          : listed
        const page = rest.slice(0, limit)
        const last = page.at(-1)
        const place = last && rest.length > page.length ? pullPlace(last) : null
        // A thread can fill the page with its own, and its rows are made all at once.
        const rows = new Map(
          [...new Set(page.map((pull) => pull.threadId))].map((id) => [id, index!.linksOf({ id })] as const),
        )
        return {
          items: page.flatMap(({ url, threadId, threadTitle, updatedAt }) => {
            const pullRequest = rows.get(threadId)!.find((entry) => entry.url === url)
            return pullRequest ? [{ pullRequest, threadId, threadTitle, updatedAt }] : []
          }),
          next: place && { ...place, cursor: writeCursor([place.at, place.id]) },
          total,
          values,
          counts,
        }
      },
    },
    'work.artifacts': {
      args: z.tuple([
        scopeArg,
        z.object({ query, kind: z.enum(ARTIFACT_KINDS).optional(), pinned: z.boolean().optional() }).strict(),
        cursorArg,
        limitArg,
      ]),
      run: (scope: WorkScope, filter: WorkArtifactFilter, cursor: string | null, limit: number): WorkArtifactPage => {
        if (!ctx.pages) return { items: [], next: null, total: 0, values: { pinned: false, kinds: [] } }
        const threads = threadsOf(scope).map((task) => task.id)
        const { items, next } = ctx.pages.page({ ...filter, threads }, cursor, limit)
        const { total, pinned, kinds } = ctx.pages.countOf(threads)
        return {
          items,
          next: next ? { ...artifactPlace(items.at(-1)!), cursor: next } : null,
          total,
          values: { pinned: pinned > 0 && pinned < total, kinds },
        }
      },
    },
    'work.routines': {
      args: z.tuple([scopeArg]),
      run: (scope: WorkScope) => workRoutines(ctx.routines.list(), new Set(threadsOf(scope).map((task) => task.id))),
    },
  }
}
