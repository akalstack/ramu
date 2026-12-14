// A repository's `ramu.json` (or `.ramu/config.json`): the zod schema Ramu reads it with, and the JSON Schema
// getramu.dev serves for editors, generated from it so the two cannot drift. Every field's description lives here.
import { z } from 'zod'
import { FULL_SUITE_PLACES } from './landing'
import { FINISH_LINES, MAX_SHIP_ROUNDS } from './ship'
import { STACK_IDS } from './stacks'
import { validBranchPrefix } from './workspaceDefaults'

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
export const branchPrefixSchema = z.string().max(120).refine(validBranchPrefix, 'Invalid Git branch prefix')
export const branchInstructionsSchema = z.string().max(2000)
export const commitStyleSchema = z.enum(['conventional', 'repository', 'custom'])
export const commitInstructionsSchema = z.string().max(2000)

const command = (max = 1000) => z.string().trim().min(1).max(max)

export const projectActionSchema = z
  .object({
    id: z.string().min(1).max(64).describe('Unique within the file; keeps the action’s order and visibility per host.'),
    name: z.string().trim().min(1).max(60).describe('The label in the project menu.'),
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
  .describe('A command in the project menu.')

const shipRounds = z.number().int().min(0).max(MAX_SHIP_ROUNDS)
// `false` keeps the step with a person; `true` cannot grant more than the host allows.
const keepWithPerson = (step: string) =>
  z
    .boolean()
    .optional()
    .describe(`\`false\` keeps ${step} with a person here, whatever the host is set to; \`true\` grants nothing.`)

export const shipConfigSchema = z
  .object({
    finishLine: z
      .enum(FINISH_LINES)
      .optional()
      .describe(
        'The furthest an agent may carry a change here. `merged` or earlier also rules out `main`, which skips the pull request.',
      ),
    maxCiFixes: shipRounds.optional().describe('Most rounds of fixing failing checks.').meta({ default: 3 }),
    maxReviewRounds: shipRounds.optional().describe('Most review rounds.').meta({ default: 5 }),
    sendReplies: keepWithPerson('sending review replies'),
    autoMerge: keepWithPerson('merging'),
    autoDeploy: keepWithPerson('deploying'),
    autoShip: keepWithPerson('starting Ship'),
    push: keepWithPerson('pushing'),
    archive: keepWithPerson('archiving the thread'),
  })
  .describe(
    'How far Ship may carry a change in this repository. It can only lower what the host allows, and is read from the default branch; a `ship` Ramu cannot read stops at `pull-request` and keeps every step with a person.',
  )
export type ShipConfig = z.infer<typeof shipConfigSchema>

const deployStage = z
  .object({
    target: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]{0,62}$/)
      .describe('A deliver target from an installed plugin, such as `vercel`.'),
    env: z
      .string()
      .regex(/^[a-z][a-z0-9_-]{0,39}$/)
      .describe('The environment the target deploys to.')
      .meta({ examples: ['preview', 'production'] }),
    approve: z
      .boolean()
      .optional()
      .describe(
        'Wait for the person’s approval before this stage. Production waits unless this is `false`; other environments go by themselves unless it is `true`.',
      ),
    build: command().optional().describe('A command run before the deploy.'),
    dir: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .refine((dir) => !dir.split(/[\\/]/).includes('..') && !/^([\\/]|[A-Za-z]:)/.test(dir), {
        message: 'A folder inside the repository',
      })
      .optional()
      .describe('The folder inside the repository to deploy from.'),
  })
  // A misspelt stage field would otherwise deploy without the approval or folder the team meant.
  .strict()

export const deliverConfigSchema = z
  .object({
    mode: z
      .enum(['pr', 'merge', 'push'])
      .optional()
      .describe(
        '`pr` opens a pull request, `merge` lands the work on the default branch here, `push` lands it and pushes. A host’s delivery setting can make it more careful, never less.',
      )
      .meta({ default: 'pr' }),
    checks: z
      .array(
        z.union([
          command(),
          z
            .object({
              run: command().describe('The command.'),
              label: z
                .string()
                .trim()
                .min(1)
                .max(60)
                .describe('How the delivery card names this check, such as `Desktop smoke test`.'),
            })
            .strict(),
        ]),
      )
      .max(10)
      .optional()
      .describe(
        'The full suite the repository’s lander runs once per batch before main moves; the stack’s test and build when absent. Each is a command, or `{ "run", "label" }` to name it on the delivery card.',
      ),
    generated: z
      .array(
        z
          .object({
            files: z.array(z.string().trim().min(1).max(300)).min(1).max(20).describe('Generated file paths.'),
            run: command().describe('The command that rebuilds them.'),
          })
          .describe('Files rebuilt by `run` after every batch; a conflict in them takes the default branch’s copy.'),
      )
      .max(20)
      .optional()
      .describe('Generated files Ramu rebuilds after every batch and on a conflict.'),
    keyed: z
      .array(z.string().trim().min(1).max(300))
      .max(20)
      .optional()
      .describe(
        'Files, or globs, whose conflicts merge by key, such as translation catalogs with one `key: value,` per line.',
      ),
    fullSuite: z
      .enum(FULL_SUITE_PLACES)
      .optional()
      .describe(
        'Where `checks` run: `local` on this host, `ci`, or `auto` (on CI while the host is busy). A host’s delivery settings can override it.',
      )
      .meta({ default: 'local' }),
    autoFix: z
      .boolean()
      .optional()
      .describe(
        'Hand a failed delivery (a conflict, a failing check, a landing that could not finish) to the thread’s agent once by itself, instead of waiting for **Fix with agent**.',
      ),
    after: z
      .array(deployStage)
      .max(6)
      .optional()
      .describe(
        'Deploy stages after landing, in order: a plugin’s deliver target and an environment. Keys come from the plugin’s connector, never from here.',
      ),
  })
  .describe(
    'How **Deliver** carries a thread’s work. Read from the default branch, never a thread’s copy, since Ramu runs these commands itself.',
  )
export type DeliverConfig = z.infer<typeof deliverConfigSchema>

/** The commands of `deliver.checks`, in order, without their labels. */
export const deliverCheckCommands = (deliver: Pick<DeliverConfig, 'checks'>): string[] | undefined =>
  deliver.checks?.map((check) => (typeof check === 'string' ? check : check.run))

/** The labels `deliver.checks` gives its commands, by command. */
export const deliverCheckLabels = (deliver: Pick<DeliverConfig, 'checks'>): Map<string, string> =>
  new Map(deliver.checks?.flatMap((check) => (typeof check === 'string' ? [] : [[check.run, check.label] as const])))

/** Repository configuration deliberately excludes credentials, binaries and permission escalation. */
export const projectConfigSchema = z
  .object({
    $schema: z.string().max(300).optional().describe('The JSON Schema editors check this file with.'),
    name: z.string().min(1).max(200).optional().describe('The project’s name.'),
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
      .describe('Commands in the project menu, run only when someone chooses them.'),
    workspace: z
      .object({
        defaultCheckoutMode: checkoutModeSchema
          .optional()
          .describe('Whether new threads use the current checkout or a new worktree.'),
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
          .describe('How new branches are named.'),
        branchInstructions: branchInstructionsSchema.optional().describe('Instructions for naming branches.'),
      })
      .optional()
      .describe('Overrides the host’s defaults for new threads and worktrees in this project.'),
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
        build: command().optional().describe('Builds the project.'),
        test: command()
          .optional()
          .describe('Tests the project. Goals are checked with it, read from the default branch.'),
        quickCheck: command()
          .optional()
          .describe(
            'A cheap check, such as a type check, Ramu runs after each goal turn that changed files. Read only from the default branch, like `test` and `build` for goals.',
          ),
        database: z.boolean().optional().describe('The project stores data in a Postgres database.'),
        migrate: z
          .array(z.string().min(1).max(1000))
          .min(1)
          .max(50)
          .optional()
          .describe('An argument list run against the production database before each production deploy from Ramu.')
          .meta({ examples: [['npx', 'prisma', 'migrate', 'deploy']] }),
        healthPath: z
          .string()
          .max(200)
          .regex(/^\/(?!\/)[^\s\\#]*$/, 'A path on the live address, starting with one /')
          .optional()
          .describe('The path the uptime watch checks on the live address.')
          .meta({ default: '/', examples: ['/api/health'] }),
      })
      .optional()
      .describe(
        'What the project was started with, so later threads know how to run, build, test and deploy it. The agent fills it in when it scaffolds a new project.',
      ),
    ship: shipConfigSchema.optional(),
    deliver: deliverConfigSchema.optional(),
    commit: z
      .object({
        commitStyle: commitStyleSchema.optional().describe('How commit messages are written.'),
        commitInstructions: commitInstructionsSchema.optional().describe('Instructions for commit messages.'),
      })
      .optional()
      .describe('Overrides the host’s commit message defaults for this project.'),
  })
  .describe(
    'Team defaults for a project in Ramu. Ramu reads it without running anything, and ignores credentials, paths and permissions in it.',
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
    title: 'Ramu project configuration (ramu.json)',
  }
}

/**
 * Keys in a parsed file this release doesn't know, as dotted paths (`deliver.foo`, `actions[0].bar`), so Ramu can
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
