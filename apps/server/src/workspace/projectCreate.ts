import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { PROJECT_NAME, STACKS } from '@ramu/shared/stacks'
import { git } from './git'
import type { ProjectConfig } from '@ramu/shared/projectConfig'

/** An empty new project folder with its own Git repository and a first commit, so worktrees can start from it. */
export async function createProjectFolder(
  input: { parent: string; name: string },
  deps: { create: (parent: string, name: string) => Promise<string> },
): Promise<string> {
  if (!PROJECT_NAME.test(input.name))
    throw new Error('Use a folder name of letters, digits, dots, dashes or underscores.')
  const path = await deps.create(input.parent, input.name)
  if (!existsSync(join(path, '.git'))) await git(path, ['init', '--initial-branch=main'])
  await git(path, ['add', '-A'])
  await commit(path, `Start ${input.name}`)
  return path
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
  if (!stack) return undefined
  const lines = [
    stack.id ? `Stack: ${STACKS[stack.id].name}` : stack.name ? `Stack: ${stack.name}` : '',
    stack.dev ? `Run it: ${stack.dev}` : '',
    stack.build ? `Build: ${stack.build}` : '',
    stack.test ? `Test: ${stack.test}` : '',
    stack.quickCheck ? `Quick check: ${stack.quickCheck}` : '',
    stack.id && !STACKS[stack.id].installed
      ? "Deploys: with the hosting platform's MCP server or its CLI. A preview deploy runs without asking; a production deploy, however you make it, asks the person."
      : '',
    stack.id && STACKS[stack.id].prerequisites ? `Needs: ${STACKS[stack.id].prerequisites}` : '',
    stack.database ? 'Stores data in Postgres: read DATABASE_URL (DATABASE_URL_UNPOOLED for migrations).' : '',
  ].filter(Boolean)
  return lines.length
    ? `Facts about this repository from ramu.json (use these commands):\n${lines.join('\n')}`
    : undefined
}

export const NO_PROJECT_GUIDE = `This thread has no repository. Make the smallest thing that does the job: a calculator, tracker, game, deck, dashboard or mockup is a Page artifact and writing to keep a Doc, each shown with artifact_show and no repository. When the person asks for something that needs its own folder and repository, such as a backend, data shared between people or its own domain, call repository_create with a name and their request, and the work continues there.`
