import { z } from 'zod'
import { ENVIRONMENT_KEY_PATTERN } from '@ramu/shared/providers/environment'

/**
 * What a project lets its agents have beyond Ramu's guard: environment variables passed through by name (values stay in
 * the person's environment) and the hosts its commands may reach without a card. Read only from the default branch.
 */
export const projectSecuritySchema = z
  .object({
    passEnv: z.array(z.string().regex(ENVIRONMENT_KEY_PATTERN)).max(100).optional(),
    networkHosts: z
      .array(
        z
          .string()
          .trim()
          .toLowerCase()
          .regex(/^(?:\*\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*$/, 'A host name such as api.example.com or *.example.com'),
      )
      .max(200)
      .optional(),
  })
  .optional()
export type ProjectSecurity = NonNullable<z.infer<typeof projectSecuritySchema>>
