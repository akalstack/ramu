// `ramu plugin`: start, try and check a plugin.
import { defineCommand } from 'citty'
import { resolve } from 'node:path'
import { PERMISSION_LABEL, shownKinds } from '@ramu/shared/plugins'
import { call, fail, leaf } from './shared'

const create = leaf('plugin new', {
  meta: { name: 'new', description: 'Start a plugin folder from akalstack/ramu-plugin-template' },
  args: { name: { type: 'positional', required: true, description: 'The plugin name, also its folder' } },
  run: async ({ args }) => {
    const { newPlugin } = await import('../plugins/authoring')
    let root: string
    try {
      root = await newPlugin(process.cwd(), args.name)
    } catch (error) {
      fail((error as Error).message)
    }
    console.log(
      `Wrote ${root}.\nNext: cd ${args.name} && ramu plugin dev . to try it in a thread, then ramu plugin check .`,
    )
  },
})

const check = leaf('plugin check', {
  meta: { name: 'check', description: 'Validate a plugin folder: its manifest, skills, servers and what it asks for' },
  args: {
    folder: { type: 'positional', required: false, default: '.', description: 'The plugin folder' },
    json: { type: 'boolean', description: 'Print the report as JSON' },
  },
  run: async ({ args }) => {
    const { checkPlugin } = await import('../plugins/authoring')
    const report = await checkPlugin(args.folder)
    if (args.json) console.log(JSON.stringify(report, null, 2))
    else {
      if (report.permissions)
        for (const kind of shownKinds(report.permissions))
          console.log(`${PERMISSION_LABEL[kind]}: ${report.permissions[kind].join(', ')}`)
      if (report.signed !== null)
        console.log(report.signed ? 'The newest commit is signed.' : 'The newest commit is not signed.')
      for (const problem of report.problems) console.error(`Problem: ${problem}`)
      console.log(report.problems.length ? `${report.problems.length} problem(s).` : `${report.name} is ready.`)
    }
    process.exit(report.problems.length ? 1 : 0)
  },
})

const dev = leaf('plugin dev', {
  meta: { name: 'dev', description: 'Link a folder as a Development plugin here; it reloads when its files change' },
  args: { folder: { type: 'positional', required: false, default: '.', description: 'The plugin folder' } },
  run: async ({ args }) => {
    const plugin = await call<{ name: string; parts: { connectors: { label: string }[] } }>('plugins.dev', [
      resolve(args.folder),
    ])
    const keys = plugin.parts.connectors.map((connector) => connector.label)
    console.log(
      `${plugin.name} is linked here as a Development plugin and reloads when a file changes.${keys.length ? ` Add your key on ${keys.join(', ')} in Customize → Connectors.` : ''}`,
    )
  },
})

export const pluginCommand = defineCommand({
  meta: { name: 'plugin', description: 'Start, try and check a plugin' },
  subCommands: { new: create, check, dev },
})
