import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { PROJECT_NAME, STACKS, commandLine, type StackId } from '@ramu/shared/stacks'
import { git } from './git'
import { PROJECT_CONFIG_SCHEMA_URL, type ProjectConfig } from '@ramu/shared/projectConfig'

export interface NewProjectFolder {
  path: string
  stack: StackId | null
  /** The name of a stack an agent looked up, which has no id. */
  stackName: string | null
  /** The generator commands that ran, as lines. */
  ran: string[]
}

/**
 * An empty new project folder and Git repository. The first agent thread chooses and scaffolds its stack from the
 * person's prompt, so generators start in an empty directory and can write their own project configuration.
 */
export async function createProjectFolder(
  input: { parent: string; name: string },
  deps: { create: (parent: string, name: string) => Promise<string> },
): Promise<NewProjectFolder> {
  if (!PROJECT_NAME.test(input.name))
    throw new Error('Use a folder name of letters, digits, dots, dashes or underscores.')
  const path = await deps.create(input.parent, input.name)
  if (!existsSync(join(path, '.git'))) await git(path, ['init', '--initial-branch=main'])
  await git(path, ['add', '-A'])
  await commit(path, `Start ${input.name}`)
  return { path, stack: null, stackName: null, ran: [] }
}

/** The first commit; a host with no Git identity yet commits as Ramu rather than failing the new project. */
async function commit(path: string, message: string) {
  try {
    await git(path, ['commit', '--allow-empty', '-m', message])
  } catch (error) {
    if (!/user\.(name|email)|identity|Please tell me who you are/i.test(String(error))) throw error
    await git(path, [
      '-c',
      'user.name=Ramu',
      '-c',
      'user.email=ramu@localhost',
      'commit',
      '--allow-empty',
      '-m',
      message,
    ])
  }
}

/** What a thread in a project knows from its `ramu.json` without being told: the stack and its commands. */
export function projectFactsText(config: ProjectConfig): string | undefined {
  const stack = config.stack
  if (!stack) return EMPTY_PROJECT_GUIDE
  const lines = [
    stack.id ? `Stack: ${STACKS[stack.id].name}` : stack.name ? `Stack: ${stack.name}` : '',
    stack.dev ? `Run it: ${stack.dev}` : '',
    stack.build ? `Build: ${stack.build}` : '',
    stack.test ? `Test: ${stack.test}` : '',
    stack.quickCheck ? `Quick check: ${stack.quickCheck}` : '',
    stack.id && !STACKS[stack.id].installed
      ? "Deploys: with the hosting platform's MCP server or its CLI. A preview deploy runs without asking; a production deploy, however you make it, asks the person and runs the migrations first."
      : '',
    stack.id && STACKS[stack.id].prerequisites ? `Needs: ${STACKS[stack.id].prerequisites}` : '',
    stack.database ? 'Stores data in Postgres: read DATABASE_URL (DATABASE_URL_UNPOOLED for migrations).' : '',
    stack.migrate ? `Migrate (runs before each production deploy): ${commandLine(stack.migrate)}` : '',
  ].filter(Boolean)
  return lines.length ? `Project facts from ramu.json (use these commands):\n${lines.join('\n')}` : undefined
}

export const EMPTY_PROJECT_GUIDE = `If this is a newly created empty project for the person’s request, use the request as the brief. Choose a fitting, actively maintained stack; when no language or framework was named, look up current popularity and maintenance before choosing. Look up the official setup instructions and current latest stable release before scaffolding; do not use a beta, release candidate, or nightly. Scaffold the project, write ramu.json (with "$schema": "${PROJECT_CONFIG_SCHEMA_URL}") with working dev, build, test, and quickCheck commands, verify those commands, and commit the result. For an existing project, follow its files and configuration instead.`

export const NO_PROJECT_GUIDE = `This thread has no project. When the person asks to build something that needs its own folder and repository (an app, site, or service), use their prompt and any language or framework hint. Ask only questions you cannot infer. Choose a fitting, actively maintained stack; if they name none, look up current popularity and maintenance. Before scaffolding, look up the framework’s official setup instructions and latest stable version. Do not use a beta, release candidate, or nightly, and do not guess version numbers or generator flags. Call project_create with the project name and complete build brief. In the continuing thread, scaffold it, write ramu.json (with "$schema": "${PROJECT_CONFIG_SCHEMA_URL}") with working dev, build, test, and quickCheck commands, verify those commands, and commit the result. Make the smallest thing that does the job first: a calculator, tracker, game, deck, dashboard or mockup is a Page artifact and writing to keep a Doc, each shown with artifact_show and no project. Only something that needs a backend, data shared between people or its own domain becomes a project.`
