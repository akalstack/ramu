// `ramu plugin`: write, check and try a plugin.
import { defineCommand } from 'citty'
import { resolve } from 'node:path'
import { call, fail, leaf } from './shared'

const create = leaf('plugin new', {
  meta: { name: 'new', description: 'Write a working plugin folder (manifest, a skill, a README) to build on' },
  args: {
    name: { type: 'positional', required: true, description: 'The plugin name, also its folder' },
    mcp: { type: 'boolean', description: 'Add an MCP server' },
    cli: { type: 'boolean', description: 'Add a command-line tool' },
  },
  run: async ({ args }) => {
    const { newPlugin } = await import('../plugins/authoring')
    let root: string
    try {
      root = newPlugin(process.cwd(), args.name, { mcp: Boolean(args.mcp), cli: Boolean(args.cli) })
    } catch (error) {
      fail((error as Error).message)
    }
    const install = args.mcp ? ' && npm install' : ''
    console.log(
      `Wrote ${root}.\nNext: cd ${args.name}${install} && ramu plugin dev . to try it in a thread, then ramu plugin check .`,
    )
  },
})

const check = leaf('plugin check', {
  meta: {
    name: 'check',
    description: 'Validate a plugin: manifest, skills, MCP servers and their tools, ability mappings',
  },
  args: {
    folder: { type: 'positional', required: false, default: '.', description: 'The plugin folder' },
    json: { type: 'boolean', description: 'Print the report as JSON' },
  },
  run: async ({ args }) => {
    const { checkPlugin } = await import('../plugins/authoring')
    const report = await checkPlugin(args.folder)
    if (args.json) console.log(JSON.stringify(report, null, 2))
    else {
      for (const server of report.servers)
        console.log(`MCP server ${server.name}: ${server.tools.join(', ') || 'no tools'}`)
      if (report.signed !== null)
        console.log(report.signed ? 'The latest commit is signed.' : 'The latest commit is not signed.')
      for (const problem of report.problems) console.error(`${problem.file}: ${problem.message}`)
      console.log(report.problems.length ? `${report.problems.length} problem(s).` : `${report.name} is ready.`)
    }
    process.exit(report.problems.length ? 1 : 0)
  },
})

const dev = leaf('plugin dev', {
  meta: { name: 'dev', description: 'Install a folder as a Development plugin here; it reloads when its files change' },
  args: { folder: { type: 'positional', required: false, default: '.', description: 'The plugin folder' } },
  run: async ({ args }) => {
    const plugin = await call<{ name: string; credentials: { label: string; state: string }[] }>('plugins.dev', [
      resolve(args.folder),
    ])
    const missing = plugin.credentials.filter((slot) => slot.state !== 'saved').map((slot) => slot.label)
    console.log(
      `${plugin.name} is added here as a Development plugin and reloads when a file changes.${missing.length ? ` Add ${missing.join(', ')} on its card in Settings → Work and tools → Plugins.` : ''}`,
    )
  },
})

export const pluginCommand = defineCommand({
  meta: { name: 'plugin', description: 'Write, check and try a plugin' },
  subCommands: { new: create, check, dev },
})
