// `ramu tools`: plugins, skills and MCP servers other hosts sent here, reviewed in this terminal.
import { confirm, isCancel, password } from '@clack/prompts'
import { defineCommand } from 'citty'
import { createInterface } from 'node:readline/promises'
import { toolsCommand as runTools, type ToolsTerminal } from '../toolsCli'
import { call, fail, interactive, leaf } from './shared'

/** Prompts in a terminal; read from piped input otherwise, where a question has no one to ask. */
const terminal: ToolsTerminal = {
  print: (line) => console.log(line),
  confirm: async (question) => {
    if (!interactive()) return /^y(es)?$/i.test((await readLine(`${question} [y/N] `)).trim())
    const answer = await confirm({ message: question, initialValue: false })
    if (isCancel(answer)) process.exit(130)
    return answer
  },
  secret: async (question) => {
    if (!interactive()) return (await readLine(question)).trim()
    const answer = await password({ message: question })
    if (isCancel(answer)) process.exit(130)
    return answer.trim()
  },
}

async function readLine(question: string) {
  const prompt = createInterface({ input: process.stdin, output: process.stdout })
  try {
    return await prompt.question(question)
  } finally {
    prompt.close()
  }
}

function action(name: 'list' | 'install' | 'remove' | 'dismiss' | 'sign-in', description: string, what?: string) {
  return leaf(`tools ${name}`, {
    meta: { name, description },
    args: what ? { name: { type: 'positional', required: true, description: what } } : {},
    run: async ({ args }) => {
      try {
        await runTools(name, typeof args.name === 'string' ? args.name : undefined, call, terminal)
      } catch (error) {
        fail((error as Error).message)
      }
    },
  })
}

export const toolsCommand = defineCommand({
  meta: { name: 'tools', description: 'Plugins, skills and MCP servers your other hosts sent here to review' },
  default: 'list',
  subCommands: {
    list: action('list', 'List what is waiting here (the default)'),
    install: action(
      'install',
      'Review one and install it here; keys it needs are typed here and never shown',
      'Its name',
    ),
    remove: action('remove', 'Remove one here that its other host removed', 'Its name'),
    dismiss: action('dismiss', 'Drop one from the list until a newer version is sent', 'Its name'),
    'sign-in': action(
      'sign-in',
      'Sign this host in to an MCP server, with the sign-in page opened on any device',
      'The server name',
    ),
  },
})
