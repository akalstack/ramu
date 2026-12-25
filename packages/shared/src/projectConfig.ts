// A repository's `ramu.json` (or `.ramu/config.json`): the zod schema Ramu reads it with, and the JSON Schema
// getramu.dev serves for editors, generated from it so the two cannot drift. Every field's description lives here.
import { z } from 'zod'
import { STACK_IDS } from './stacks'
import { validBranchPrefix, validBranchTypes } from './workspaceDefaults'

/**
 * Always the latest format. A file never carries a version number: Ramu keeps renamed keys working until a later
 * release removes them, and a breaking change gets a new pinned address together with an automatic migration.
 */
export const PROJECT_CONFIG_SCHEMA_URL = 'https://getramu.dev/schema/ramu.json'
/** Pinned to format v1, the current one. */
export const PROJECT_CONFIG_SCHEMA_V1_URL = 'https://getramu.dev/schema/v1/ramu.json'

// Host preferences a repository can override; the host's settings use the same fields with their defaults.
export const checkoutModeSchema = z.enum(['current', 'worktree'])
export const branchNamingSchema = z.enum(['fixed', 'semantic', 'custom'])
/** The setting's list, as typed: `feat/, bugfix/`. */
export const branchTypesSchema = z.string().max(600).refine(validBranchTypes, 'Invalid Git branch prefix')
export const branchPrefixSchema = z.string().max(120).refine(validBranchPrefix, 'Invalid Git branch prefix')
export const branchInstructionsSchema = z.string().max(2000)
export const commitStyleSchema = z.enum(['conventional', 'repository', 'custom'])
export const commitInstructionsSchema = z.string().max(2000)

const command = (max = 1000) => z.string().trim().min(1).max(max)

export const projectActionSchema = z
  .object({
    id: z.string().min(1).max(64).describe('Unique within the file; keeps the action’s order and visibility per host.'),
    name: z.string().trim().min(1).max(60).describe('The label in the repository’s menu.'),
    command: command(4000).describe('The shell command, run only when someone chooses the action.'),
    keys: z.string().max(40).optional().describe('A keyboard shortcut, such as `mod+shift+t`.'),
    // Heavy commands queue behind installs, test suites and builds so agents don't overload the host together.
    heavy: z
      .boolean()
      .optional()
      .describe(
        'Agents running this command wait for room on the host, as they do for installs, test suites and builds.',
      ),
  })
  .describe('A command in the repository’s menu.')

/** Repository configuration deliberately excludes credentials, binaries and permission escalation. */
export const projectConfigSchema = z
  .object({
    $schema: z.string().max(300).optional().describe('The JSON Schema editors check this file with.'),
    name: z.string().min(1).max(200).optional().describe('The repository’s name in Ramu.'),
    agent: z
      .object({
        preferredProvider: z
          .string()
          .trim()
          .min(1)
          .max(80)
          .optional()
          .describe('Provider for new threads, such as `codex`.'),
        preferredModel: z.string().trim().min(1).max(200).optional().describe('Model for new threads.'),
      })
      .optional()
      .describe('The default model for new threads until someone picks another.'),
    actions: z
      .array(projectActionSchema)
      .max(30)
      .refine(
        (actions) => new Set(actions.map((action) => action.id)).size === actions.length,
        'Action IDs must be unique',
      )
      .optional()
      .describe('Commands in the repository’s menu, run only when someone chooses them.'),
    heavyCommands: z
      .array(command(300))
      .max(50)
      .optional()
      .describe(
        'More commands and scripts agents wait for room on the host to run, such as `scripts/bench.sh`. A command counts when it starts the same way, whatever arguments follow. `*` stands for any text within a word: `scripts/engine/*.sh`.',
      ),
    workspace: z
      .object({
        defaultCheckoutMode: checkoutModeSchema
          .optional()
          .describe(
            'Where new threads work: `current` is the repository’s own checkout, `worktree` gives each thread its own branch and files. Without it, the host’s setting applies (`current` unless changed).',
          ),
        branchPrefix: branchPrefixSchema.optional().describe('Prefix for new branches, such as `feat/`.'),
        branchNaming: z
          .union([
            branchNamingSchema,
            z
              .literal('summary-slug')
              .meta({ deprecated: true, description: 'Renamed to `fixed`.' })
              .transform(() => 'fixed' as const),
          ])
          .optional()
          .describe(
            'How new branches are named: `fixed` puts `branchPrefix` before the title, `semantic` picks one of `branchTypes` by the type of work, `custom` follows `branchInstructions`.',
          ),
        branchTypes: z
          .array(branchPrefixSchema.min(1))
          .min(1)
          .max(20)
          .optional()
          .describe('The prefixes `semantic` picks from, such as `["feat/", "fix/"]`.'),
        branchInstructions: branchInstructionsSchema.optional().describe('Instructions for naming branches.'),
      })
      .optional()
      .describe('Overrides the host’s defaults for new threads and worktrees in this repository.'),
    stack: z
      .object({
        id: z.enum(STACK_IDS).optional().describe('One of Ramu’s stacks.'),
        name: z
          .string()
          .trim()
          .min(1)
          .max(60)
          .optional()
          .describe('A framework an agent looked up rather than one of Ramu’s stacks, such as Tauri.'),
        dev: command().optional().describe('Starts the development server.'),
        build: command().optional().describe('Builds the repository.'),
        test: command()
          .optional()
          .describe('Tests the repository. Goals are checked with it, read from the default branch.'),
        quickCheck: command()
          .optional()
          .describe(
            'A cheap check, such as a type check, Ramu runs after each goal turn that changed files. Read only from the default branch, like `test` and `build` for goals.',
          ),
        database: z.boolean().optional().describe('The repository’s app stores data in a Postgres database.'),
      })
      .optional()
      .describe('What the repository is built with, so threads know how to run, build, test and deploy it.'),
    commit: z
      .object({
        commitStyle: commitStyleSchema.optional().describe('How commit messages are written.'),
        commitInstructions: commitInstructionsSchema.optional().describe('Instructions for commit messages.'),
      })
      .optional()
      .describe('Overrides the host’s commit message defaults for this repository.'),
  })
  .describe(
    'Team defaults for a repository in Ramu. Ramu reads it without running anything, and ignores credentials, paths and permissions in it.',
  )
export type ProjectConfig = z.infer<typeof projectConfigSchema>

type JsonSchema = Record<string, unknown>
let cachedSchema: JsonSchema | undefined

/**
 * The JSON Schema editors check `ramu.json` with, as Ramu reads it. Unknown keys are marked so a typo shows, though
 * Ramu itself ignores them so a file written for a newer release still loads.
 */
export function projectConfigJsonSchema(id = PROJECT_CONFIG_SCHEMA_URL): JsonSchema {
  return {
    ...z.toJSONSchema(projectConfigSchema, {
      io: 'input',
      unrepresentable: 'any',
      override: ({ jsonSchema }) => {
        if (jsonSchema.type === 'object' && jsonSchema.additionalProperties === undefined)
          jsonSchema.additionalProperties = false
      },
    }),
    $id: id,
    title: 'Ramu repository configuration (ramu.json)',
  }
}

/**
 * Keys in a parsed file this release doesn't know, as dotted paths (`commit.foo`, `actions[0].bar`), so Ramu can
 * say once that it ignores them.
 */
export function unknownProjectConfigKeys(value: unknown): string[] {
  const found: string[] = []
  const walk = (node: unknown, schema: JsonSchema | undefined, path: string) => {
    if (!schema || !node || typeof node !== 'object') return
    if (Array.isArray(node)) {
      const items = schema.items as JsonSchema | undefined
      node.forEach((item, index) => walk(item, items, `${path}[${index}]`))
      return
    }
    const properties = schema.properties as Record<string, JsonSchema> | undefined
    if (!properties) return
    for (const [key, child] of Object.entries(node)) {
      const at = path ? `${path}.${key}` : key
      if (key in properties) walk(child, properties[key], at)
      else found.push(at)
    }
  }
  walk(value, (cachedSchema ??= projectConfigJsonSchema()), '')
  return found
}
