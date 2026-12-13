import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { id } from '../schemas'
import type { RegisterHandlers } from '../types'

const later = z.object({
  key: z.string().min(1).max(500),
  title: z.string().max(300),
  until: z.number().int().nonnegative().nullable(),
  fingerprint: z.string().max(200),
  target: z.unknown().optional(),
})

/**
 * Legacy RPC shims kept for older released phone builds that still call Gone quiet / Later endpoints.
 * Gone quiet and Later were removed from Needs you, so these return empty/no-op results without storing anything
 * or running any background checks.
 */
export const registerGoneQuietHandlers: RegisterHandlers = () => ({
  'threads.quiet': {
    args: z.tuple([]),
    run: () => ({ items: [] as [], rules: [] as [], later: [] as [], checkedAt: null, mail: false as const }),
  },
  'threads.later': {
    args: z.tuple([later]),
    run: (input) => ({
      entry: {
        id: randomUUID(),
        key: input.key,
        title: input.title,
        until: input.until,
        fingerprint: input.fingerprint,
        createdAt: Date.now(),
      },
      rule: null,
    }),
  },
  'threads.bringBack': { args: z.tuple([id]), run: () => undefined },
  'threads.forgetRule': { args: z.tuple([id]), run: () => undefined },
})
