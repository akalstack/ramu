import { z } from 'zod'

const paths = z.array(z.string().trim().min(1).max(1000)).max(500)
/** The `evidence` argument of `update_goal(completed)`. */
export const goalEvidenceSchema = z.object({
  checks: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(500).describe('The command you ran, or what you inspected.'),
        passed: z.boolean(),
        output: z.string().trim().max(2000).optional().describe('The result in a line or two.'),
      }),
    )
    .max(50),
  changedFiles: paths.describe('Files you changed or created. Use an empty list when you changed none.'),
  otherChanges: paths
    .optional()
    .describe(
      'Uncommitted files you did not change (the user’s or another thread’s), so they are not blamed on this goal.',
    ),
})
