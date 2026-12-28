import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { AgentService } from '../agent'
import {
  ACTION_CANT,
  ACTION_DONE,
  QUESTION_INPUT_GUIDANCE,
  type QuestionRequest,
  type QuestionState,
} from '@ramu/shared/chat/questions'

export const questionInputSchema = z.object({
  questions: z
    .array(
      z.object({
        id: z.string().min(1).max(100).optional(),
        question: z.string().min(1).max(10000),
        header: z.string().max(100).default('Question'),
        multiSelect: z.boolean().default(false),
        options: z
          .array(z.object({ label: z.string().min(1).max(1000), description: z.string().max(2000).default('') }))
          .max(20)
          .default([])
          .describe(
            'Optional suggested choices. Omit or use [] for a free-text-only question requiring the user’s own answer.',
          ),
        recommended: z
          .string()
          .min(1)
          .max(1000)
          .optional()
          .describe('The label of the option you recommend. The card marks it.'),
      }),
    )
    .min(1)
    .max(10),
  grouping: z.enum(['together', 'independent']).default('together'),
  dependsOn: z.string().max(2000).optional(),
  blocking: z.boolean().default(false),
  goAheadAfterMinutes: z
    .number()
    .int()
    .min(1)
    .max(1440)
    .optional()
    .describe(
      'Only for a reversible choice where every question has a recommended option: if the person has not answered after this many minutes, Ramu answers with the recommended options and tells you so. Never for messages to people, merges, publishing, payments, deletions or secrets.',
    ),
})

const placeSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('url'),
    url: z
      .string()
      .trim()
      .max(2000)
      .url()
      .refine((value) => value.startsWith('https://'), 'Use an https:// page'),
  }),
  z.object({ kind: z.literal('browser'), tabId: z.string().trim().min(1).max(200).optional() }),
  z.object({ kind: z.literal('computer') }),
  z.object({ kind: z.literal('device') }),
  z.object({ kind: z.literal('settings'), section: z.string().trim().min(1).max(60).optional() }),
])

export const actionRequestSchema = z.object({
  task: z
    .string()
    .trim()
    .min(1)
    .max(300)
    .describe('What the person does there, one line, such as "Sign in to Gmail in the browser tab".'),
  why: z.string().trim().max(2000).optional().describe('Why it is needed and what you do once they are done.'),
  open: placeSchema.describe(
    "Where the card's button takes them: url (an https page in their own browser), browser (this thread's browser tab, the one you presented or tabId), computer or device (this thread's computer or test device viewer), or settings (a Settings section).",
  ),
  label: z.string().trim().min(1).max(60).optional().describe('The button, such as "Open sign-in". Defaults to Open.'),
})

/** What `request_action` tells the agent about each answer. */
const ACTION_NOTES = {
  done: 'The person says it is done. A browser tab they did it in is yours again by itself, so do not ask them to hand it back. Check the result (take a browser snapshot, read the page) before going on.',
  cant: 'The person cannot do it now. Do not ask again in this turn; say what is blocked and go on without it.',
  other: 'The person answered in their own words; read the answer and act on it.',
} as const

export function registerQuestionTools(server: McpServer, agents: AgentService, sessionId: string): void {
  // Unsent drafts are UI state, not answers available to the agent.
  const report = ({ drafts: _drafts, ...state }: QuestionState & { request: QuestionRequest }) => state
  const result = async (operation: () => unknown) => {
    try {
      return { content: [{ type: 'text' as const, text: JSON.stringify((await operation()) ?? null) }] }
    } catch (error) {
      return {
        isError: true,
        content: [{ type: 'text' as const, text: error instanceof Error ? error.message : String(error) }],
      }
    }
  }
  server.registerTool(
    'request_action',
    {
      description:
        "Ask the person to do something only they can do in a place Ramu opens for them, such as signing in on this thread's browser tab (after browser_present), approving a login on a web page, or using the computer or test device. It shows as a question that needs them, with a button that opens the place and Done or I can't, and waits for their answer. The browser tab is theirs until then and comes back to you with Done, so never ask them to hand it back as well. Use it instead of asking in chat or only presenting the tab. Never use it for a secret they could type (request_secret) or a choice (ask_user).",
      inputSchema: actionRequestSchema.shape,
    },
    ({ task, why, open, label }, extra) =>
      result(async () => {
        const state = await agents.askQuestion(
          sessionId,
          {
            questions: [
              {
                question: task,
                ...(why ? { detail: why } : {}),
                header: 'Needs you',
                multiSelect: false,
                options: [
                  { label: ACTION_DONE, description: '' },
                  { label: ACTION_CANT, description: '' },
                ],
                open: { ...open, label: label ?? 'Open' },
              },
            ],
            grouping: 'together',
            blocking: true,
          },
          extra.signal,
        )
        const answer = Object.values(state.answers)[0]
        return {
          ...report(state),
          note: !answer
            ? undefined
            : answer === ACTION_DONE
              ? ACTION_NOTES.done
              : answer === ACTION_CANT
                ? ACTION_NOTES.cant
                : ACTION_NOTES.other,
        }
      }),
  )
  // With async questions off, ask_user waits for answers, so the status and close tools have nothing to serve.
  const async = agents.launchSettings(sessionId).asyncQuestions
  server.registerTool(
    'ask_user',
    {
      description:
        QUESTION_INPUT_GUIDANCE +
        ' ' +
        (async
          ? 'Ask the user structured questions. Returns immediately while you continue independent work, unless blocking=true or the user disabled async questions. Related questions must use grouping=together and are answered together. Use independent only for separately useful answers. Explain the dependent decision in dependsOn. Before dependent work, check question_status, with wait: true if the answer is still needed. Never assume an unanswered decision.'
          : 'Ask the user structured questions and wait for the answers. Related questions must use grouping=together and are answered together. Use independent only for separately useful answers. Explain the dependent decision in dependsOn. Never assume an unanswered decision.'),
      inputSchema: questionInputSchema.shape,
    },
    (input, extra) => result(async () => report(await agents.askQuestion(sessionId, input, extra.signal))),
  )
  if (!async) return
  server.registerTool(
    'question_status',
    {
      description:
        'Read the answers and status of a question you asked. Reuse pending IDs after a restart; do not ask again. wait: true waits for every remaining answer; use it only when your next work depends on them. A dismissed or obsolete question supplies no assumed answer.',
      inputSchema: { requestId: z.string().min(1).max(300), wait: z.boolean().optional() },
    },
    ({ requestId, wait }, extra) =>
      result(async () =>
        report(
          wait
            ? await agents.waitForAnswer(sessionId, requestId, extra.signal)
            : agents.questionStatus(sessionId, requestId),
        ),
      ),
  )
  server.registerTool(
    'close_question',
    {
      description:
        'Mark an unanswered async question no longer needed when it no longer affects the outcome. Supply the reason. Do not close a question to bypass a required decision or permission.',
      inputSchema: { requestId: z.string().min(1).max(300), reason: z.string().min(1).max(2000) },
    },
    ({ requestId, reason }) =>
      result(() => {
        agents.closeQuestion(sessionId, requestId, 'obsolete', reason)
        return report(agents.questionStatus(sessionId, requestId))
      }),
  )
}
