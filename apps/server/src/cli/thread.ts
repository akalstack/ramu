// `ramu thread`: start and follow threads from a terminal.
import { defineCommand } from 'citty'
import { settledForTerminal } from '../background/terminalWait'
import { call, callIfKnown, fail, leaf, output, sleep } from './shared'

type Row = { threadId: string; title: string; project: string | null; state: string; error?: string; latest?: string }

const json = { type: 'boolean', description: 'Print JSON' } as const

const start = leaf('thread start', {
  meta: { name: 'start', description: 'Start a thread here, labelled Started from a terminal' },
  args: {
    project: { type: 'string', required: true, valueHint: 'name', description: 'The project to start it in' },
    access: {
      type: 'enum',
      options: ['edits', 'auto', 'full'] as ['edits', 'auto', 'full'],
      description: "edits, auto or full (default: this host's Default access, Full access unless changed)",
    },
    title: { type: 'string', valueHint: 't', description: 'Its title (default: from the prompt)' },
    as: { type: 'string', valueHint: 'name', description: 'Who started it, shown on the thread' },
    json,
    prompt: {
      type: 'positional',
      required: true,
      valueHint: 'prompt…',
      description: 'What to ask; the rest of the words',
    },
  },
  variadic: true,
  run: async ({ args }) => {
    const prompt = args._.join(' ').trim()
    if (!prompt) fail('Say what to ask: ramu thread start --project <name> <prompt>.')
    const started = await call<{ taskId: string; title: string; error?: string }>('terminalThreads.start', [
      {
        prompt,
        project: args.project,
        ...(args.title ? { title: args.title } : {}),
        ...(args.as ? { as: args.as } : {}),
        ...(args.access ? { access: args.access } : {}),
      },
    ])
    if (started.error) fail(started.error)
    output(args.json, started, () => console.log(`${started.taskId}  ${started.title}`))
  },
})

const message = leaf('thread message', {
  meta: { name: 'message', description: 'Queue a message for a thread a terminal started' },
  args: {
    id: { type: 'positional', required: true, description: 'The thread ID' },
    text: { type: 'positional', required: true, valueHint: 'text…', description: 'The message; the rest of the words' },
    json,
  },
  variadic: true,
  run: async ({ args }) => {
    const text = args._.slice(1).join(' ').trim()
    if (!text) fail('Usage: ramu thread message <id> <text>')
    output(args.json, await call('terminalThreads.message', [args.id, text]), () => console.log('queued'))
  },
})

function statusCommand(name: 'status' | 'list') {
  return leaf(`thread ${name}`, {
    meta: {
      name,
      description:
        name === 'list'
          ? 'Threads terminals started here (the default)'
          : 'Threads terminals started here, or one of them; --wait blocks until it settles',
    },
    args: {
      ...(name === 'status'
        ? {
            id: { type: 'positional', required: false, description: 'One thread ID' },
            wait: { type: 'boolean', description: 'With an ID: wait until that thread settles' },
          }
        : {}),
      json,
    } as const,
    run: async ({ args }) => {
      const id = typeof args.id === 'string' ? args.id : undefined
      if (args.wait && !id) fail('--wait needs a thread ID: ramu thread status <id> --wait.')
      let rows = await call<Row[]>('terminalThreads.status', [id ?? null])
      if (id && !rows[0]) fail(`No thread a terminal started matches "${id}".`)
      // The host answers as the thread settles; a host from before that answer exists is asked every two seconds.
      let hears = true
      while (args.wait && id && rows[0] && !settledForTerminal(rows[0].state)) {
        const heard = hears ? await callIfKnown<Row[]>('terminalThreads.wait', [id]) : null
        if (heard) {
          rows = heard
          continue
        }
        hears = false
        await sleep(2000)
        rows = await call<Row[]>('terminalThreads.status', [id])
      }
      output(args.json, id ? rows[0] : rows, () => {
        if (!rows.length)
          console.log('No threads started from a terminal here. Run ramu thread start --project <name> <prompt>.')
        for (const row of rows)
          console.log(`${row.threadId}  ${row.state.padEnd(12)}  ${row.title}${row.error ? `  (${row.error})` : ''}`)
        if (id && rows[0]?.latest) console.log(`\n${rows[0].latest}`)
      })
    },
  })
}

export const threadCommand = defineCommand({
  meta: { name: 'thread', description: 'Start and follow threads from a terminal' },
  default: 'list',
  subCommands: { start, message, status: statusCommand('status'), list: statusCommand('list') },
})
