import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { firstParagraph } from '@ramu/shared/approvalCard'
import { REPOSITORY_INPUT } from '../workspace/agentRepositories'
import { pullRequestStage } from '@ramu/shared/pullRequests'
import { pullRequestDay } from '@ramu/shared/pullRequestActivity'
import { stackMergeable, stackNeedsRebase } from '@ramu/shared/pullRequestStacks'
import {
  PULL_REQUEST_REACTIONS,
  PULL_REQUEST_SUPPORT,
  unsupportedPullRequestText,
} from '@ramu/shared/pullRequestSupport'
import {
  awaitsAnswer,
  commentSource,
  mapOutdatedLine,
  REPLY_OUTCOMES,
  threadStarter,
  withReplySuggestion,
} from '@ramu/shared/pullRequestRoles'
import type {
  AgentSettings,
  ForgeStatus,
  PullRequestRevert,
  MergeMethod,
  PullRequestStackRebase,
  PullRequestStackOperation,
  PullRequestStackView,
  PullRequestDraft,
  PullRequestInput,
  PullRequestReaction,
  PullRequestWrite,
  ReviewVerdict,
} from '@ramu/shared/types'
import type { AgentService } from '../agent'
import type { Workspace } from '../workspace/workspace'
import * as forge from '../workspace/forge'
import type { PullRequestWrites } from './pullRequestWrites'
import type { PullRequestIndex } from './pullRequestIndex'
import type { PullRequestWatchService } from './pullRequestWatches'
import { git } from '../workspace/git'

const GUIDE =
  'Pull request tools work on GitHub, GitLab, Bitbucket and Azure DevOps alike, as the account of the pull request’s repository. Use them for every pull request action instead of gh, glab or the website: each write appears in a card in this thread showing exactly what goes out. Name a pull request the same way in every tool: its link, which is enough for any repository on this host, its number in the thread’s only repository, repository#number, or nothing for the one pull request linked to the thread. Name a thread by the threadId pull_request_threads gives, or by any commentId in it. Results say role: author on the person’s own pull request (answer reviewers, push fixes; never approve it), reviewer on someone else’s (review, answer the author, resolve; never push fixes to it). In Full access every write posts at once (comments, replies, reviews, approving, merging, closing and changing the base branch included) and the card offers Undo where the service can take it back; in other modes each waits for the person to press Post: say it is waiting, never claim it was done. Asking for the same write again soon returns the earlier one instead of posting twice. A tool that answers that the service lacks something means exactly that; tell the person in those words and post nothing else instead.'

/**
 * The full guide sits on the reading tools an agent calls first; every write repeats only what it must not get wrong,
 * since its result already says whether it posted or waits.
 */
const WRITE_NOTE =
  'Use this instead of gh, glab or the website. It shows in a card in this thread; the result says whether it posted or waits for the person to press Post. Never claim a waiting write was done.'

const reference = z
  .string()
  .trim()
  .min(1)
  .max(2000)
  .optional()
  .describe(
    'The pull request’s link (enough on its own), its number, or repository#number; leave it out for the one linked to this thread.',
  )
const repositoryInput = z.string().trim().min(1).max(200).optional().describe(REPOSITORY_INPUT)
const text = z.string().trim().min(1).max(20_000)
const people = z.array(z.string().trim().min(1).max(200)).max(30)
const commentId = z.string().trim().min(1).max(300).describe('A commentId from pull_request_threads.')
const threadId = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .describe('A threadId from pull_request_threads, or the commentId of any comment in that thread.')
/** Review threads per page of pull_request_threads, so a long review does not flood the agent's context. */
const THREADS_PAGE = 30
const placement = {
  path: z.string().trim().min(1).max(1000).describe('File path relative to the repository.'),
  line: z.number().int().positive().max(10_000_000),
  startLine: z.number().int().positive().max(10_000_000).optional().describe('First line of a range ending at line.'),
  side: z.enum(['new', 'old']).optional().describe('new: the pull request’s version (default); old: the base’s.'),
  suggestion: z
    .string()
    .max(20_000)
    .optional()
    .describe('Replacement text for the line or range, posted as a suggested change.'),
}

/**
 * The host's own Open pull request, as the desktop's button runs it: on the base branch the commits move to a new branch,
 * the branch is pushed, agent credits come out where the person asked, and the pull request is linked to the thread
 * and followed.
 */
export interface PullRequestOpener {
  draft(taskId: string, repoId: string): Promise<PullRequestDraft>
  create(taskId: string, repoId: string, input: PullRequestInput): Promise<ForgeStatus & { setupError?: string }>
  /** Reverts a merged pull request, handing a conflicted revert to a new thread (`thread.beginRevert`). */
  revert?(
    taskId: string,
    repoId: string,
    url: string,
    projectId: string,
    settings: AgentSettings,
  ): Promise<PullRequestRevert>
  /** Whether the repository's service can be used: a remote and a sign-in (`forge.pullRequest`). */
  availability?(taskId: string, repoId: string): Promise<ForgeStatus['availability']>
  /** The stack a pull request belongs to (`forge.pullRequestStack`). */
  stack?(taskId: string, repoId: string, url: string): Promise<PullRequestStackView>
  /** Rebases a stack, handing a conflicted layer to a new thread (`thread.beginStackRebase`). */
  rebaseStack?(
    taskId: string,
    repoId: string,
    url: string,
    projectId: string,
    settings: AgentSettings,
  ): Promise<PullRequestStackRebase>
  /** Starts merging a stack bottom-up (`forge.mergeStack`). */
  mergeStack?(
    taskId: string,
    repoId: string,
    url: string,
    method: MergeMethod | null,
  ): Promise<PullRequestStackOperation>
}

/** The pull request tools of one thread; the authenticated MCP connection supplies the session. */
export function registerPullRequestTools(
  server: McpServer,
  sessionId: string,
  writes: PullRequestWrites,
  agents: AgentService,
  workspace: Workspace,
  index: PullRequestIndex,
  watches: Pick<PullRequestWatchService, 'heldBy' | 'watch' | 'watchCreated' | 'endFor'> & {
    drafts?: { postedIds(url: string): string[] } | null
  },
  opener?: PullRequestOpener,
) {
  const result = async (work: () => unknown) => {
    try {
      return { content: [{ type: 'text' as const, text: JSON.stringify(await work()) }] }
    } catch (error) {
      return {
        isError: true,
        content: [{ type: 'text' as const, text: error instanceof Error ? error.message : String(error) }],
      }
    }
  }
  const outcomeOf = (outcome: Awaited<ReturnType<PullRequestWrites['request']>>) => ({
    ...outcome,
    meaning:
      outcome.held ??
      (outcome.state === 'posted'
        ? 'Posted. The card offers Undo where the service can take it back.'
        : outcome.state === 'failed'
          ? 'The service refused it; the error is in the card too.'
          : 'Waiting in the card for the person to post it. Nothing was sent yet.'),
    ...(outcome.duplicate
      ? { note: 'The same write was asked for a moment ago or is already on the pull request; nothing new was sent.' }
      : {}),
    ...(outcome.work
      ? {
          work:
            outcome.work === 'followed'
              ? 'Ramu linked this pull request to this thread, which now follows it: new failing checks and review comments arrive here as a message.'
              : 'Ramu linked this pull request to this thread. Its checks and comments arrive here once its branch is checked out here and pushed, unless another thread follows it.',
        }
      : {}),
  })
  const write = (
    name: string,
    description: string,
    input: z.ZodRawShape,
    build: (args: never) => PullRequestWrite | Promise<PullRequestWrite>,
  ) =>
    server.registerTool(
      name,
      { description: `${description} ${WRITE_NOTE}`, inputSchema: { pullRequest: reference, ...input } },
      (args: { pullRequest?: string }) =>
        result(async () => outcomeOf(await writes.request(sessionId, args.pullRequest, await build(args as never)))),
    )
  const drafts = watches.drafts

  server.registerTool(
    'pull_request_list',
    {
      description: `The open pull requests of this thread’s repositories, or in a project of those in its Context (closed and merged too when asked), each with its stage. ${GUIDE}`,
      inputSchema: {
        repository: repositoryInput,
        includeClosed: z.boolean().optional(),
        state: z.enum(['open', 'closed', 'merged']).optional(),
        query: z.string().trim().min(1).max(200).optional().describe('Words in the title, branch or author.'),
        limit: z.number().int().min(1).max(100).optional().describe('The most per repository; more counts the rest.'),
      },
    },
    ({ includeClosed, state, query, limit, repository }) =>
      result(async () => {
        const bindings = writes.checkouts(sessionId, repository)
        const words = query?.toLowerCase()
        return Promise.all(
          bindings.map(async (binding) => {
            const readAt = Date.now()
            const list = await forge.listPullRequests(binding.cwd, {
              includeClosed: (includeClosed ?? false) || (!!state && state !== 'open'),
            })
            const matching = list.pullRequests.filter(
              (pr) =>
                (!state || pr.state === state) &&
                (!words ||
                  [pr.title, pr.headBranch, pr.baseBranch, pr.author].some((text) =>
                    text?.toLowerCase().includes(words),
                  )),
            )
            const shown = matching.slice(0, limit)
            return {
              repository: binding.repoName,
              service: list.service ?? 'github',
              account: list.viewer,
              ...(matching.length > shown.length ? { more: matching.length - shown.length } : {}),
              pullRequests: shown.map((pr) => ({
                number: pr.number,
                title: pr.title,
                url: pr.url,
                author: pr.author,
                role: pr.group === 'mine' ? 'author' : 'reviewer',
                stage: pullRequestStage(index.withAnswers(pr, readAt)),
                base: pr.baseBranch,
                head: pr.headBranch,
              })),
            }
          }),
        )
      }),
  )
  server.registerTool(
    'pull_request_activity',
    {
      description:
        'What the person did on pull requests in one day, read from the Git host (GitHub, GitLab, Bitbucket, Azure DevOps) for this thread’s repositories: each pull request they authored (pushed to), reviewed, approved or commented on, with the first and last time and the issue keys its title or branch names. Use it to draft a worklog or a daily summary. day is YYYY-MM-DD in the host’s timezone, today when left out.',
      inputSchema: {
        day: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
        repository: repositoryInput,
      },
    },
    ({ day, repository }) =>
      result(async () => {
        const start = day ? new Date(`${day}T00:00:00`) : new Date(new Date().setHours(0, 0, 0, 0))
        const from = start.getTime()
        const to = from + 24 * 60 * 60_000
        const bindings = writes.checkouts(sessionId, repository)
        return Promise.all(
          bindings.map(async (binding) => {
            const list = await forge.listPullRequests(binding.cwd, { includeClosed: true })
            const touched = list.pullRequests.filter((pr) => pr.updatedAt >= from).slice(0, 40)
            const withTimelines = await Promise.all(
              touched.map(async (pr) => ({
                ...pr,
                timeline: await forge.pullRequestTimeline(binding.cwd, pr.url).catch(() => []),
              })),
            )
            return {
              repository: binding.repoName,
              account: list.viewer,
              day: start.toISOString().slice(0, 10),
              pullRequests: pullRequestDay(withTimelines, list.viewer, from, to).map((entry) => ({
                ...entry,
                firstAt: new Date(entry.firstAt).toISOString(),
                lastAt: new Date(entry.lastAt).toISOString(),
              })),
            }
          }),
        )
      }),
  )
  if (opener)
    server.registerTool(
      'pull_request_open',
      {
        description:
          'Opens a pull request for this thread’s branch, the way Open pull request does in Ramu: on the base branch its commits first move to a new branch (branch, or a suggested name), the branch is pushed, and the pull request is linked to this thread, which then hears about failing checks and reviews. Use it instead of gh, glab or the website, on GitHub, GitLab, Bitbucket and Azure DevOps alike. body says what changed and how you tested it. base defaults to the repository’s default branch. repository names one when the thread has several, or from a project, whose own folder of that repository is then used. Outside Full access the person approves first; if they decline, do not retry. Needs title and body. Returns the pull request’s link.',
        inputSchema: {
          // Optional in the schema so a call without them gets a line naming what is missing, not a validation dump.
          title: z.string().trim().min(1).max(300).optional(),
          body: z.string().trim().min(1).max(60_000).optional(),
          base: z.string().trim().min(1).max(250).optional(),
          branch: z
            .string()
            .trim()
            .min(1)
            .max(250)
            .optional()
            .describe('The new branch for commits made on the base branch; ignored on any other branch.'),
          draft: z.boolean().optional(),
          repository: repositoryInput,
          reviewers: people.optional(),
        },
      },
      ({ title, body, base, branch, draft, repository, reviewers }, extra) =>
        result(async () => {
          if (!title || !body) throw new Error(missingOpenFields(title, body))
          const session = agents.get(sessionId)
          const binding = writes.checkout(sessionId, repository)
          // Said before asking the person or pushing: without a sign-in the work stays on its branch.
          const availability = (await opener.availability?.(binding.taskId, binding.repoId)) ?? 'ready'
          if (availability !== 'ready')
            return {
              opened: false,
              message: `Ramu cannot open pull requests for ${binding.repoName} (${availability}). Nothing was pushed: leave the work committed on its branch and tell the person in one line.`,
            }
          const suggested = await opener.draft(binding.taskId, binding.repoId)
          const target = base ?? suggested.base
          const newBranch = suggested.branch && target === suggested.base ? (branch ?? suggested.branch) : undefined
          if (session.settings.access !== 'full') {
            const allowed = await agents.requestPermission(
              sessionId,
              'opening a pull request',
              `${title}\n\n${newBranch ? `Commits move to the new branch ${newBranch}, which` : 'This branch'} is pushed and opened as a${draft ? ' draft' : ''} pull request into ${target} in ${binding.repoName}.`,
              extra.signal,
              {
                brief: {
                  question: { text: draft ? 'Open a draft pull request?' : 'Open a pull request?' },
                  subject: title,
                  facts: [
                    { kind: 'repo', text: binding.repoName },
                    { kind: 'branch', text: newBranch ? `${newBranch} → ${target}` : `→ ${target}` },
                  ],
                  ...(body?.trim() ? { summary: firstParagraph(body), details: body, detailsAs: 'markdown' } : {}),
                },
              },
            )
            if (!allowed) return { opened: false, message: 'The person chose not to open it. Do not retry.' }
          }
          const status = await opener.create(binding.taskId, binding.repoId, {
            title,
            body,
            base: target,
            draft: draft ?? false,
            ...(newBranch ? { branch: newBranch } : {}),
            ...(reviewers?.length ? { reviewers } : {}),
          })
          const pr = status.pullRequest
          if (!pr)
            throw new Error('The service did not return the pull request; pull_request_list shows whether it opened.')
          // Opened from a repository's own folder, it still belongs to the conversation that opened it.
          if (binding.taskId !== session.taskId) {
            index.link(session.taskId, binding.repoId, {
              url: pr.url,
              number: pr.number,
              title: pr.title,
              role: 'author',
            })
            await watches.watchCreated(session.taskId, binding.cwd, binding.repoId, pr).catch(() => {})
          }
          return {
            opened: true,
            url: pr.url,
            number: pr.number,
            ...(newBranch ? { branch: newBranch } : {}),
            ...(status.setupError ? { notSet: status.setupError } : {}),
            note: 'Linked to this thread; failing checks, passing checks and review comments arrive here. End your turn instead of waiting for checks, and do not open it again.',
          }
        }),
    )
  if (opener?.revert) {
    const revert = opener.revert
    server.registerTool(
      'pull_request_revert',
      {
        description:
          'Opens a pull request that reverts a merged one, the way Revert does on Ramu’s pull request page: titled “Revert “<title>”” with a link back, on a new branch from its base. GitLab reverts it itself; elsewhere Ramu runs git revert (a merge commit against its first parent, a squashed commit, or a rebase merge’s commits) and pushes. Use it instead of reverting by hand. A revert that conflicts starts a new thread on its branch, given the conflicted files, to finish it; a permission the account lacks comes back named, so tell the person which. Outside Full access the person approves first; if they decline, do not retry.',
        inputSchema: { pullRequest: reference.unwrap().describe('The merged pull request’s link or number.') },
      },
      ({ pullRequest }, extra) =>
        result(async () => {
          const session = agents.get(sessionId)
          const place = await writes.place(sessionId, pullRequest)
          if (session.settings.access !== 'full') {
            const allowed = await agents.requestPermission(
              sessionId,
              'reverting a pull request',
              `A new branch from its base reverts #${place.number} “${place.title}” and is opened as a pull request in ${place.repoName}.`,
              extra.signal,
              {
                brief: {
                  question: { text: 'Open a pull request reverting this one?' },
                  subject: place.title,
                  facts: [{ kind: 'repo', text: place.repoName }],
                },
              },
            )
            if (!allowed) return { reverted: false, message: 'The person chose not to revert it. Do not retry.' }
          }
          const projectId = workspace.projectIdOf(place.taskId)
          const outcome = await revert(place.taskId, place.repoId, place.url, projectId, session.settings)
          if (outcome.kind === 'opened')
            return {
              ...outcome,
              note: 'Opened. It is a new pull request; link it with pull_request_link to follow it.',
            }
          if (outcome.kind === 'conflicts')
            return {
              ...outcome,
              note: outcome.taskId
                ? 'The revert conflicts; a new thread on its branch resolves the files and opens the pull request. Do not revert it again.'
                : 'The revert conflicts in these files.',
            }
          return {
            ...outcome,
            note: `Nothing was opened: the ${outcome.problem.host} account is missing ${outcome.problem.scope}. Tell the person.`,
          }
        }),
    )
  }
  if (opener?.stack) {
    const stackOf = opener.stack
    server.registerTool(
      'pull_request_stack',
      {
        description:
          'The stack a pull request belongs to: pull requests built on one another, each based on the head branch of the one below, bottom first, with each layer’s state and checks, the layers a rebase would move (stale), whether the stack can be merged, and the stack rebase or merge running or lately run on it with each layer’s step. Read it before pull_request_stack_rebase or pull_request_stack_merge, or once to inspect a stack merge’s status (do not poll it in a loop).',
        inputSchema: { pullRequest: reference },
      },
      ({ pullRequest }) =>
        result(async () => {
          const place = await writes.place(sessionId, pullRequest)
          const view = await stackOf(place.taskId, place.repoId, place.url)
          if (!view.stack) return { stack: null, note: 'This pull request is not part of a stack.' }
          const { stack } = view
          return {
            position: `${stack.current + 1} of ${stack.layers.length}`,
            layers: stack.layers.map((layer) => ({
              number: layer.number,
              title: layer.title,
              url: layer.url,
              state: layer.draft && layer.state === 'open' ? 'draft' : layer.state,
              checks: layer.checks,
              head: layer.headBranch,
              base: layer.baseBranch,
              ...(layer.fork ? { fork: true } : {}),
            })),
            ...(stack.missing
              ? { missing: `The bottom layer targets ${stack.missing}, which has no pull request.` }
              : {}),
            ...(stack.branchesAbove ? { branchesAbove: stack.branchesAbove } : {}),
            stale: view.stale,
            needsRebase: stackNeedsRebase(stack, view.stale),
            mergeable: stackMergeable(stack),
            operation: view.operation,
          }
        }),
    )
  }
  /** Asks first outside Full access; true when the person allowed it (or need not be asked). */
  const allowed = async (
    signal: AbortSignal,
    place: { repoName: string; title: string },
    what: string,
    detail: string,
    question: string,
  ) => {
    const session = agents.get(sessionId)
    if (session.settings.access === 'full') return true
    return agents.requestPermission(sessionId, what, detail.replace('{repo}', place.repoName), signal, {
      brief: { question: { text: question }, subject: place.title, facts: [{ kind: 'repo', text: place.repoName }] },
    })
  }
  if (opener?.rebaseStack) {
    const rebase = opener.rebaseStack
    server.registerTool(
      'pull_request_stack_rebase',
      {
        description:
          'Rebases a stack the way Rebase stack does on Ramu’s pull request page: each open layer onto the one below (git rebase --onto with its old base) in a throwaway worktree, force-pushed with a lease; a layer on a merged one moves onto that one’s base and is retargeted there. Use it after a lower layer changed or merged, instead of rebasing by hand. The first layer that conflicts starts a new thread on its branch, given the conflicted files; a permission the account lacks comes back named, so tell the person which. Outside Full access the person approves first; if they decline, do not retry.',
        inputSchema: { pullRequest: reference.unwrap().describe('A link or number of any pull request in the stack.') },
      },
      ({ pullRequest }, extra) =>
        result(async () => {
          const session = agents.get(sessionId)
          const place = await writes.place(sessionId, pullRequest)
          if (
            !(await allowed(
              extra.signal,
              place,
              'rebasing a stack of pull requests',
              `Each open layer of the stack with #${place.number} “${place.title}” in {repo} is rebased onto the one below and force-pushed.`,
              'Rebase and force-push this stack?',
            ))
          )
            return { rebased: false, message: 'The person chose not to rebase it. Do not retry.' }
          const projectId = workspace.projectIdOf(place.taskId)
          const outcome = await rebase(place.taskId, place.repoId, place.url, projectId, session.settings)
          if (outcome.kind === 'rebased')
            return { ...outcome, note: outcome.rebased.length ? 'Rebased and pushed.' : 'Nothing needed rebasing.' }
          if (outcome.kind === 'conflicts')
            return {
              ...outcome,
              note: outcome.taskId
                ? 'That layer conflicts; a new thread on its branch resolves and pushes it. Rebase the stack again after it does.'
                : 'That layer conflicts in these files.',
            }
          return {
            ...outcome,
            note: `Nothing was pushed: the ${outcome.problem.host} account is missing ${outcome.problem.scope}. Tell the person.`,
          }
        }),
    )
  }
  if (opener?.mergeStack) {
    const merge = opener.mergeStack
    server.registerTool(
      'pull_request_stack_merge',
      {
        description:
          'Merges a stack bottom-up the way Merge stack does on Ramu’s pull request page: after each merge the next layer is retargeted to the branch the stack lands on, waits for its checks (required checks and the merge queue included), then merges. It runs on the host and answers at once; pull_request_stack shows each layer’s step and, once it stops, why (a missing permission comes back named; tell the person which). Do not wait or poll in a loop. Outside Full access the person approves first; if they decline, do not retry.',
        inputSchema: {
          pullRequest: reference.unwrap().describe('A link or number of any pull request in the stack.'),
          method: z
            .enum(['merge', 'squash', 'rebase'])
            .optional()
            .describe('How each layer merges; the repository’s first allowed method when left out.'),
        },
      },
      ({ pullRequest, method }, extra) =>
        result(async () => {
          const place = await writes.place(sessionId, pullRequest)
          if (
            !(await allowed(
              extra.signal,
              place,
              'merging a stack of pull requests',
              `Every open layer of the stack with #${place.number} “${place.title}” in {repo} is merged, bottom first.`,
              'Merge this whole stack?',
            ))
          )
            return { started: false, message: 'The person chose not to merge it. Do not retry.' }
          const operation = await merge(place.taskId, place.repoId, place.url, method ?? null)
          return {
            started: true,
            operation,
            note: 'Merging runs on the host. Do not start it again or poll in a loop; end your turn or read pull_request_stack once later to check status.',
          }
        }),
    )
  }
  const linked = () => {
    const task = workspace.getTask(agents.get(sessionId).taskId)
    return index.linksOf(task).map((pr) => ({ number: pr.number, title: pr.title, url: pr.url, stage: pr.stage }))
  }
  server.registerTool(
    'pull_request_link',
    {
      description:
        'Links a pull request to this thread, by its link or number, so the thread’s row, Needs you and Ramu’s pull request page show it as this thread’s work. Ramu links your own by itself when this thread opens it, pushes to its branch, or replies, resolves, updates, re-runs checks or merges with these tools, so call this only when the person asks or to link one before that. When it is open, checked out here and no other thread at work follows it, this thread also follows it: new failing checks and review comments arrive here. Without a pull request it only lists the ones linked. Returns the thread’s linked pull requests.',
      inputSchema: { pullRequest: reference.optional() },
    },
    ({ pullRequest }) =>
      result(async () => {
        if (!pullRequest) return { linked: linked() }
        const taskId = agents.get(sessionId).taskId
        const place = await writes.place(sessionId, pullRequest)
        index.link(taskId, place.repoId, { url: place.url, number: place.number, title: place.title })
        // A pull request another thread follows stays with that thread; one not checked out here cannot be followed.
        if (watches.heldBy(place.url) === null)
          await watches.watch(place.cwd, place.repoId, place.url, sessionId).catch(() => {})
        return { linked: linked(), following: watches.heldBy(place.url) === sessionId }
      }),
  )
  server.registerTool(
    'pull_request_unlink',
    {
      description:
        'Removes a pull request from this thread, by its link or number, ends its following it here, and keeps Ramu from linking it back by itself. Use it when the person says the thread no longer works on it. Returns the thread’s linked pull requests.',
      inputSchema: { pullRequest: reference.unwrap() },
    },
    ({ pullRequest }) =>
      result(async () => {
        const taskId = agents.get(sessionId).taskId
        const wanted = pullRequest.trim().replace(/^#/, '')
        const match = index
          .linksOf(workspace.getTask(taskId))
          .find((pr) => pr.url === pullRequest.trim() || String(pr.number) === wanted)
        if (!match) throw new Error('That pull request is not linked to this thread.')
        index.unlink(taskId, match.url)
        watches.endFor(taskId, match.url)
        return { linked: linked() }
      }),
  )
  server.registerTool(
    'pull_request_view',
    {
      description: `One pull request: title, body, state, checks, reviewers and their verdicts, labels, merge methods and what blocks a merge, the changed files, and what its service can do. ${GUIDE}`,
      inputSchema: { pullRequest: reference },
    },
    ({ pullRequest }) =>
      result(async () => {
        const place = await writes.place(sessionId, pullRequest)
        const [status, list, body, merge, files] = await Promise.all([
          forge.pullRequestStatus(place.cwd, place.url),
          forge.listPullRequests(place.cwd, { includeClosed: true }).catch(() => null),
          forge.pullRequestBody(place.cwd, place.url).catch(() => ''),
          forge.mergeOptions(place.cwd, place.url).catch(() => null),
          forge.pullRequestFiles(place.cwd, place.url).catch(() => null),
        ])
        const summary = list?.pullRequests.find((pr) => pr.url === place.url)
        const pr = status.pullRequest!
        return {
          number: pr.number,
          title: pr.title,
          url: pr.url,
          service: place.service,
          role: place.role,
          account: place.account,
          state: pr.state,
          draft: pr.draft,
          base: pr.baseBranch,
          head: pr.headBranch,
          author: place.author,
          body: body.slice(0, 20_000),
          reviewDecision: pr.reviewDecision,
          requestedReviewers: summary?.requestedReviewers ?? [],
          labels: summary?.labels ?? [],
          checks: pr.checks,
          mergeable: summary?.mergeable ?? 'unknown',
          merge,
          files: files?.files.map((file) => ({
            path: file.path,
            status: file.status,
            additions: file.additions,
            deletions: file.deletions,
          })),
          moreFiles: files?.more ?? false,
          canDo: Object.entries(PULL_REQUEST_SUPPORT[place.service])
            .filter(([, supported]) => supported)
            .map(([capability]) => capability),
          reactions: PULL_REQUEST_REACTIONS[place.service],
        }
      }),
  )
  server.registerTool(
    'pull_request_threads',
    {
      description: `A pull request’s review threads and its conversation comments on no file, a page at a time. Each thread has its threadId, file and line (for an outdated thread, also the line it was written on and where that code is now, when it can be found), whether it is resolved, who started it and whether the latest word is someone else’s; each comment its commentId, author and from: you (the person’s account), ramu (Ramu posting as them) or other. Use these ids for replies, resolving, edits and reactions. only: open threads, or awaiting for those whose latest comment is someone else’s. ${GUIDE}`,
      inputSchema: {
        pullRequest: reference,
        only: z.enum(['all', 'open', 'awaiting']).optional(),
        page: z.number().int().positive().max(100).optional(),
      },
    },
    ({ pullRequest, only, page }) =>
      result(async () => {
        const place = await writes.place(sessionId, pullRequest)
        const [threads, conversation, status] = await Promise.all([
          forge.reviewThreads(place.cwd, place.url),
          forge.pullRequestConversation(place.cwd, place.url),
          forge.pullRequestStatus(place.cwd, place.url).catch(() => null),
        ])
        const ramu = new Set([...writes.postedIds(place.url), ...(drafts?.postedIds(place.url) ?? [])])
        const from = (comment: { id: string; author: string | null }) => commentSource(comment, place.account, ramu)
        const clip = (body: string) => body.slice(0, 4_000)
        const head = status?.pullRequest?.headCommit
        const chosen = threads.filter((thread) =>
          only === 'open'
            ? !thread.resolved
            : only === 'awaiting'
              ? !thread.resolved && awaitsAnswer(thread, place.account, ramu)
              : true,
        )
        const at = page ?? 1
        const shown = chosen.slice((at - 1) * THREADS_PAGE, at * THREADS_PAGE)
        // An outdated thread is found again in today's file by its line's text, where the service says which commit
        // it was written on and the checkout has that commit.
        const moved = await Promise.all(
          shown.map((thread) =>
            thread.path && thread.originalLine && thread.originalCommit && head && thread.originalCommit !== head
              ? currentLine(place.cwd, thread.path, thread.originalLine, thread.originalCommit, head)
              : Promise.resolve(undefined),
          ),
        )
        return {
          role: place.role,
          account: place.account,
          total: chosen.length,
          page: at,
          ...(at * THREADS_PAGE < chosen.length ? { nextPage: at + 1 } : {}),
          threads: shown.map((thread, index) => ({
            threadId: thread.id,
            where: thread.path ? `${thread.path}${thread.line ? `:${thread.line}` : ''}` : 'conversation',
            resolved: thread.resolved,
            outdated: thread.outdated,
            ...(thread.outdated || moved[index] !== undefined
              ? {
                  writtenOnLine: thread.originalLine ?? null,
                  currentLine: moved[index] ?? null,
                }
              : {}),
            resolvable: thread.resolvable,
            startedBy: threadStarter(thread, place.account, ramu),
            awaitingAnswer: !thread.resolved && awaitsAnswer(thread, place.account, ramu),
            comments: thread.comments.map((comment) => ({
              commentId: comment.id,
              author: comment.author,
              from: from(comment),
              body: clip(comment.body),
            })),
          })),
          ...(at === 1
            ? {
                conversation: conversation.map((comment) => ({
                  commentId: comment.id,
                  ...(comment.threadId ? { threadId: comment.threadId } : {}),
                  author: comment.author,
                  from: from(comment),
                  body: clip(comment.body),
                })),
              }
            : {}),
          replyOutcomes: REPLY_OUTCOMES[place.role],
        }
      }),
  )

  write(
    'pull_request_comment',
    'Posts a comment on the pull request itself, such as test results or a summary, or, with path and line, on a line or range of the changed code outside a review, optionally with a suggested change.',
    {
      body: text,
      path: placement.path.optional(),
      line: placement.line.optional(),
      startLine: placement.startLine,
      side: placement.side,
      suggestion: placement.suggestion,
    },
    (args: {
      body: string
      path?: string
      line?: number
      startLine?: number
      side?: 'new' | 'old'
      suggestion?: string
    }): PullRequestWrite => {
      if (args.path === undefined && args.line === undefined) {
        if (args.suggestion !== undefined || args.startLine !== undefined || args.side !== undefined)
          throw new Error('A suggested change, range or side needs path and line.')
        return { kind: 'comment', body: args.body }
      }
      if (args.path === undefined || args.line === undefined) throw new Error('Give both path and line, or neither.')
      return {
        kind: 'line-comment',
        comment: {
          path: args.path,
          line: args.line,
          body: args.body,
          ...(args.startLine !== undefined ? { startLine: args.startLine } : {}),
          ...(args.side ? { side: args.side } : {}),
          ...(args.suggestion !== undefined ? { suggestion: args.suggestion } : {}),
        },
      }
    },
  )
  server.registerTool(
    'pull_request_reply',
    {
      description: `Replies in review threads, from either side: as the author answering a reviewer, or as the reviewer answering the author. Give threadId and body for one reply, or replies for several, which go out together as one review where the service can, so people are told once. suggestion adds a suggested change for the thread's line. For replies the person checks and sends as a round, with fixes pushed or threads settled, use review_reply instead. ${WRITE_NOTE}`,
      inputSchema: {
        pullRequest: reference,
        threadId: threadId.optional(),
        body: text.optional(),
        suggestion: placement.suggestion,
        replies: z
          .array(z.object({ threadId, body: text, suggestion: placement.suggestion }))
          .min(1)
          .max(50)
          .optional(),
      },
    },
    (args) =>
      result(async () => {
        const place = await writes.place(sessionId, args.pullRequest)
        const one = (entry: { threadId: string; body: string; suggestion?: string }) => ({
          threadId: entry.threadId,
          body: withReplySuggestion(place.service, entry.body, entry.suggestion),
        })
        if (args.replies && (args.threadId || args.body))
          throw new Error('Give threadId and body, or replies, not both.')
        if (!args.replies && (!args.threadId || !args.body)) throw new Error('Give threadId and body, or replies.')
        const suggests =
          args.suggestion !== undefined || !!args.replies?.some((entry) => entry.suggestion !== undefined)
        if (suggests && !PULL_REQUEST_SUPPORT[place.service].suggestion)
          throw new Error(unsupportedPullRequestText(place.service, 'suggestion'))
        const write: PullRequestWrite = args.replies
          ? args.replies.length === 1
            ? { kind: 'reply', ...one(args.replies[0]!) }
            : { kind: 'replies', replies: args.replies.map(one) }
          : { kind: 'reply', ...one({ threadId: args.threadId!, body: args.body!, suggestion: args.suggestion }) }
        return outcomeOf(await writes.request(sessionId, place.url, write))
      }),
  )
  write(
    'pull_request_review',
    'Submits one review of someone else’s pull request: verdict comment, approve or request-changes (on Azure DevOps also approve-with-suggestions and reject, and request-changes is its “wait for author” vote), a summary, and line comments with optional suggested changes; or verdict withdraw to take back this account’s approval or change request. On the person’s own pull request only a comment review is possible. Outside Full access, approving, requesting changes and withdrawing wait for the person. For a review the person checks and edits before it goes out, use draft_review instead.',
    {
      verdict: z.enum(['comment', 'approve', 'approve-with-suggestions', 'request-changes', 'reject', 'withdraw']),
      body: z.string().trim().max(20_000).optional(),
      comments: z
        .array(z.object({ ...placement, body: text }))
        .max(60)
        .optional(),
    },
    (args: {
      verdict: ReviewVerdict | 'withdraw'
      body?: string
      comments?: {
        path: string
        line: number
        startLine?: number
        side?: 'new' | 'old'
        suggestion?: string
        body: string
      }[]
    }): PullRequestWrite => {
      if (args.verdict === 'withdraw') {
        if (args.body || args.comments?.length) throw new Error('Withdrawing a review takes no body or comments.')
        return { kind: 'withdraw-review' }
      }
      if (!args.body && !args.comments?.length && args.verdict !== 'approve')
        throw new Error('Write a summary or at least one line comment.')
      return {
        kind: 'review',
        verdict: args.verdict,
        body: args.body ?? '',
        comments: (args.comments ?? []).map((comment, index) => ({ ...comment, id: String(index) })),
      }
    },
  )
  write(
    'pull_request_resolve',
    'Resolves a review thread, or reopens (unresolves) it with status active, from either side. On Azure DevOps, wont-fix, by-design and closed are statuses too.',
    {
      threadId,
      status: z.enum(['resolved', 'active', 'wont-fix', 'by-design', 'closed']).optional(),
    },
    ({
      threadId,
      status,
    }: {
      threadId: string
      status?: 'resolved' | 'active' | 'wont-fix' | 'by-design' | 'closed'
    }) => ({
      kind: 'thread-status',
      threadId,
      status: status ?? 'resolved',
    }),
  )
  write(
    'pull_request_edit_comment',
    'Changes the text of a comment this account wrote, or with delete true deletes it. Outside Full access, deleting waits for the person.',
    { commentId, body: text.optional(), delete: z.boolean().optional() },
    ({ commentId: id, body, delete: remove }: { commentId: string; body?: string; delete?: boolean }) => {
      if (remove) {
        if (body !== undefined) throw new Error('Give body to edit, or delete true, not both.')
        return { kind: 'delete-comment', commentId: id }
      }
      if (body === undefined) throw new Error('Give the new body, or delete true.')
      return { kind: 'edit-comment', commentId: id, body }
    },
  )
  write(
    'pull_request_react',
    'Adds or removes a reaction on a comment.',
    {
      commentId,
      reaction: z.enum(['thumbs-up', 'thumbs-down', 'laugh', 'hooray', 'confused', 'heart', 'rocket', 'eyes']),
      remove: z.boolean().optional(),
    },
    (args: { commentId: string; reaction: PullRequestReaction; remove?: boolean }) => ({
      kind: 'react',
      commentId: args.commentId,
      reaction: args.reaction,
      remove: args.remove ?? false,
    }),
  )
  write(
    'pull_request_reviewers',
    'Requests reviewers (logins as the service names them; asking a past reviewer again re-requests them) or removes them.',
    { add: people.optional(), remove: people.optional() },
    ({ add, remove }: { add?: string[]; remove?: string[] }) => {
      if (!add?.length && !remove?.length) throw new Error('Name someone to add or remove.')
      return { kind: 'reviewers', add: add ?? [], remove: remove ?? [] }
    },
  )
  write(
    'pull_request_update',
    'Changes the title, body, base branch, labels or assignees. Outside Full access, changing the base branch waits for the person.',
    {
      title: z.string().trim().min(1).max(500).optional(),
      body: z.string().max(60_000).optional(),
      base: z.string().trim().min(1).max(250).optional(),
      addLabels: people.optional(),
      removeLabels: people.optional(),
      addAssignees: people.optional(),
      removeAssignees: people.optional(),
    },
    (args: {
      title?: string
      body?: string
      base?: string
      addLabels?: string[]
      removeLabels?: string[]
      addAssignees?: string[]
      removeAssignees?: string[]
    }) => {
      const update = {
        ...(args.title !== undefined ? { title: args.title } : {}),
        ...(args.body !== undefined ? { body: args.body } : {}),
        ...(args.base !== undefined ? { base: args.base } : {}),
        ...(args.addLabels?.length || args.removeLabels?.length
          ? { labels: { add: args.addLabels ?? [], remove: args.removeLabels ?? [] } }
          : {}),
        ...(args.addAssignees?.length || args.removeAssignees?.length
          ? { assignees: { add: args.addAssignees ?? [], remove: args.removeAssignees ?? [] } }
          : {}),
      }
      if (!Object.keys(update).length) throw new Error('Name something to change.')
      return { kind: 'update', update }
    },
  )
  write(
    'pull_request_merge',
    'Needs method. Merges with an allowed method (see pull_request_view), optionally deleting the branch, or with whenChecksPass merges once the checks pass: the service does it where it can, else Ramu waits and merges, so never wait or poll for checks yourself. A check the service cancelled or never ran keeps the merge queued: re-run it with pull_request_rerun_checks and do not ask for the merge again. A missing review is never skipped: set withoutReview only when the person asked for this pull request to merge without a review; it merges now, and only when nothing else is missing. Waits for the person outside Full access.',
    {
      // Optional in the schema so a call without it reaches the handler, which names the missing field in a line an
      // agent can act on, instead of the protocol's validation dump.
      method: z.enum(['merge', 'squash', 'rebase']).optional(),
      deleteBranch: z.boolean().optional(),
      whenChecksPass: z.boolean().optional(),
      withoutReview: z.boolean().optional(),
    },
    async (args: {
      pullRequest?: string
      method?: 'merge' | 'squash' | 'rebase'
      deleteBranch?: boolean
      whenChecksPass?: boolean
      withoutReview?: boolean
    }) => {
      if (!args.method) throw new Error(MISSING_MERGE_METHOD)
      if (args.withoutReview) {
        if (args.whenChecksPass)
          throw new Error('withoutReview merges now, once the checks have passed. Leave out whenChecksPass.')
        // The person agrees to the commit there is now, also when they press Post later.
        const place = await writes.place(sessionId, args.pullRequest)
        const head = (await forge.pullRequestStatus(place.cwd, place.url, true)).pullRequest?.headCommit
        if (!head) throw new Error('The pull request’s newest commit could not be read. Try again in a moment.')
        return {
          kind: 'action',
          action: {
            kind: 'merge',
            method: args.method,
            deleteBranch: args.deleteBranch ?? false,
            head,
            withoutReview: true,
          },
        }
      }
      return {
        kind: 'action',
        action: {
          kind: args.whenChecksPass ? 'auto-merge' : 'merge',
          method: args.method,
          deleteBranch: args.deleteBranch ?? false,
        },
      }
    },
  )
  write(
    'pull_request_state',
    'Closes or reopens the pull request, marks it ready for review or back to draft, or updates its branch from the base. Outside Full access, closing waits for the person.',
    { action: z.enum(['close', 'reopen', 'ready', 'draft', 'update-branch']) },
    ({ action }: { action: 'close' | 'reopen' | 'ready' | 'draft' | 'update-branch' }) => ({
      kind: 'action',
      action: { kind: action },
    }),
  )
  write(
    'pull_request_rerun_checks',
    'Runs the failed checks of the latest commit again. A failed run that is still going is re-run by Ramu once it ends, so never wait, poll or ask again; the result says what happened.',
    {},
    () => ({
      kind: 'rerun-checks',
    }),
  )
}

const MISSING_MERGE_METHOD =
  'Missing method: pass method "merge", "squash" or "rebase" (pull_request_view lists the allowed ones).'

const missingOpenFields = (title: string | undefined, body: string | undefined) =>
  `Missing ${[!title && 'title', !body && 'body'].filter(Boolean).join(' and ')}: pass a title and a body saying what changed and how it was tested.`

/** Where a line an outdated thread was written on sits in the pull request's head; null when it cannot be found. */
async function currentLine(cwd: string, path: string, line: number, from: string, head: string) {
  try {
    const [before, after] = await Promise.all([
      git(cwd, ['show', `${from}:${path}`]),
      git(cwd, ['show', `${head}:${path}`]),
    ])
    return mapOutdatedLine(before, after, line)
  } catch {
    // The checkout may not have either commit, or the file is gone at the head.
    return null
  }
}
