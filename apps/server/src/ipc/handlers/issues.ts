import { z } from 'zod'
import {
  ISSUE_PAGE_MAX,
  ISSUE_PAGE_PROJECTS,
  ISSUE_SEARCH_MAX,
  type IssueFilter,
  type IssuePageFilter,
  type IssueState,
  type IssueToLink,
} from '@ramu/shared/issues'
import { limitArg } from '../../paging'
import { id, partId } from '../schemas'
import type { RegisterHandlers } from '../types'

const filter = z.strictObject({
  tracker: z.string().min(1).max(60).optional(),
  projectId: id.optional(),
  state: z.enum(['open', 'closed', 'all']).optional(),
  mine: z.boolean().optional(),
  limit: z.number().int().min(1).max(ISSUE_PAGE_MAX).optional(),
  page: z.number().int().min(0).max(1_000).optional(),
})
const pageFilter = z.strictObject({
  tracker: z.string().min(1).max(60).optional(),
  projects: z.array(id).max(ISSUE_PAGE_PROJECTS).optional(),
  unfiled: z.boolean().optional(),
  state: z.enum(['open', 'closed', 'all']),
})
const query = z.string().trim().min(1).max(ISSUE_SEARCH_MAX)
const state = z.enum(['open', 'closed', 'all'])
const issueId = z.string().url().max(2000)

/** Work → Issues: every connected tracker's issues in one list, and threads started from them. */
export const registerIssueHandlers: RegisterHandlers = (ctx) => {
  const index = () => {
    if (!ctx.issues) throw new Error('Issues are unavailable on this host.')
    return ctx.issues
  }
  return {
    'issues.list': {
      args: z.tuple([filter, z.boolean().optional()]),
      run: (input: IssueFilter, force?: boolean) => index().list(input, force === true),
    },
    'issues.listPart': {
      args: z.tuple([filter, z.boolean(), partId.nullable()]),
      run: (input: IssueFilter, force: boolean, after: string | null) => index().listPart(input, force, after),
    },
    'issues.page': {
      args: z.tuple([pageFilter, z.string().min(1).max(4_000), limitArg]),
      run: (input: IssuePageFilter, cursor: string, limit: number) => index().page(input, cursor, limit),
    },
    'issues.search': {
      args: z.tuple([query, state, z.boolean().optional()]),
      run: (text: string, wanted: IssueState | 'all', force?: boolean) => index().search(text, wanted, force === true),
    },
    'issues.read': {
      args: z.tuple([issueId]),
      run: (issue: string) => index().detail(issue),
    },
    'issues.brief': {
      args: z.tuple([issueId]),
      run: (issue: string) => index().brief(issue),
    },
    'issues.attach': {
      args: z.tuple([
        id,
        issueId,
        z
          .object({
            url: issueId,
            key: z.string().min(1).max(300),
            tracker: z.enum(['github', 'gitlab', 'jira', 'linear']),
          })
          .optional(),
      ]),
      run: (taskId: string, issue: string, known?: IssueToLink) => index().attach(taskId, issue, known),
    },
  }
}
