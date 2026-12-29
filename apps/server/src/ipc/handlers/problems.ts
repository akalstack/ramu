import { z } from 'zod'
import {
  PROBLEM_CATEGORIES,
  PROBLEM_NOTE_MAX,
  PROBLEM_OPENINGS_MAX,
  PROBLEM_OUTBOX_MAX,
  PROBLEM_SCREENSHOT_MAX,
  PROBLEM_STACK_MAX,
  PROBLEMS_KEPT,
  type ProblemCrashInput,
  type ProblemReportInput,
  type ProblemStatus,
} from '@ramu/shared/problems'
import type { RegisterHandlers } from '../types'

const client = z.object({
  kind: z.enum(['desktop', 'phone']),
  version: z.string().min(1).max(100),
  build: z.string().min(1).max(100).optional(),
  platform: z.string().min(1).max(100).optional(),
})

const short = z.string().max(100)
const outboxEntry = z.object({
  id: short,
  chatId: short,
  kind: z.enum(['message', 'chat']),
  state: short,
  mode: short,
  held: z.boolean().optional(),
  once: z.boolean().optional(),
  resent: z.number().int().min(0).max(1_000_000).optional(),
  createdAt: z.number().int().nonnegative().optional(),
  failedAt: z.number().int().nonnegative().optional(),
  acceptedAt: z.number().int().nonnegative().optional(),
  error: z.string().max(500).optional(),
  visible: z.boolean(),
})

const ms = z.number().int().nonnegative().max(600_000)
const opening = z.object({
  screen: short,
  at: z.number().int().nonnegative(),
  slide: ms.optional(),
  settled: ms.optional(),
  shown: ms.optional(),
  held: ms,
  items: z.number().int().nonnegative().optional(),
})

const report = z.object({
  note: z.string().trim().min(1).max(PROBLEM_NOTE_MAX),
  category: z.enum(PROBLEM_CATEGORIES),
  threadId: z.string().min(1).max(100).optional(),
  screenshot: z
    .object({
      data: z
        .string()
        .min(1)
        .max(PROBLEM_SCREENSHOT_MAX)
        .regex(/^[A-Za-z0-9+/]+=*$/),
      type: z.enum(['image/png', 'image/jpeg']),
    })
    .optional(),
  client,
  outbox: z.array(outboxEntry).max(PROBLEM_OUTBOX_MAX).optional(),
  openings: z.array(opening).max(PROBLEM_OPENINGS_MAX).optional(),
})

const crash = z.object({
  source: z.enum(['renderer', 'desktop', 'phone']),
  message: z.string().max(2000),
  stack: z.string().max(PROBLEM_STACK_MAX),
  client,
})

const id = z.string().uuid()

/** The problem log: Report a problem, the crashes apps catch, and Settings › Diagnostics › Problems. */
export const registerProblemHandlers: RegisterHandlers = ({ problems }) => {
  const log = () => {
    if (!problems) throw new Error('Update this host for the problem log.')
    return problems
  }
  return {
    'problems.list': { args: z.tuple([]), run: () => log().list() },
    'problems.read': { args: z.tuple([id]), run: (problem: string) => log().read(problem) },
    'problems.screenshot': { args: z.tuple([id]), run: (problem: string) => log().screenshot(problem) },
    'problems.report': { args: z.tuple([report]), run: (input: ProblemReportInput) => log().report(input) },
    'problems.crash': { args: z.tuple([crash]), run: (input: ProblemCrashInput) => log().clientCrash(input) },
    'problems.setStatus': {
      args: z.union([
        z.tuple([id, z.enum(['open', 'fixed'])]),
        z.tuple([id, z.enum(['open', 'fixed']), z.string().trim().max(500)]),
      ]),
      run: (problem: string, status: ProblemStatus, fixedIn?: string) => log().setStatus(problem, status, fixedIn),
    },
    'problems.remove': {
      args: z.tuple([z.array(id).min(1).max(PROBLEMS_KEPT)]),
      run: (ids: string[]) => log().remove(ids),
    },
  }
}
