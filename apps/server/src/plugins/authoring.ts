// Writing a plugin: `ramu plugin new` starts one from Ramu's template repository, and `ramu plugin check` reads a
// folder the way installing does, naming every problem and what the plugin would ask permission for.
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { PLUGIN_NAME, PLUGIN_TEMPLATE, type PluginPermissions } from '@ramu/shared/plugins'
import { git } from '../workspace/git'
import { contentsPermissions, MANIFEST_PATHS, readPluginFolder } from './folder'

const skeleton = (name: string) => ({
  manifest: {
    $schema: 'https://getramu.dev/schema/plugin.json',
    name,
    version: '0.1.0',
    description: `What ${name} lets agents do.`,
    license: 'MIT',
    keywords: [],
    extensions: { 'dev.getramu': { category: 'other', network: [], signals: [] } },
  },
  skill: `---\nname: ${name}\ndescription: When to use ${name}, in one sentence an agent can match a task against.\n---\n\nSteps the agent follows.\n`,
})

/**
 * A new plugin folder in `parent`, from the template repository when it can be cloned, else from a minimal skeleton.
 * Its manifest is renamed to `name`; Git history from the template is left out.
 */
export async function newPlugin(parent: string, name: string, run: typeof git = git): Promise<string> {
  if (!PLUGIN_NAME.test(name))
    throw new Error('A plugin name is lowercase words joined by dashes, such as render-deploy.')
  const root = resolve(parent, name)
  if (existsSync(root)) throw new Error(`${root} already exists.`)
  try {
    await run(parent, ['clone', '--quiet', '--depth', '1', PLUGIN_TEMPLATE, root])
    await rm(join(root, '.git'), { recursive: true, force: true })
  } catch {
    await rm(root, { recursive: true, force: true })
    const files = skeleton(name)
    await mkdir(join(root, '.claude-plugin'), { recursive: true })
    await mkdir(join(root, 'skills', name), { recursive: true })
    await writeFile(join(root, 'skills', name, 'SKILL.md'), files.skill)
    await writeFile(join(root, '.claude-plugin', 'plugin.json'), `${JSON.stringify(files.manifest, null, 2)}\n`)
    return root
  }
  const manifestPath = MANIFEST_PATHS.map((path) => join(root, path)).find((path) => existsSync(path))
  if (manifestPath) {
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as Record<string, unknown>
    await writeFile(manifestPath, `${JSON.stringify({ ...manifest, name, version: '0.1.0' }, null, 2)}\n`)
  }
  return root
}

export interface PluginCheck {
  name: string | null
  version: string | null
  problems: string[]
  permissions: PluginPermissions | null
  /** Whether the folder's newest commit is signed; null outside a Git repository. */
  signed: boolean | null
}

/** Reads a plugin folder as installing would, without installing it. */
export async function checkPlugin(folder: string, run: typeof git = git): Promise<PluginCheck> {
  let contents
  try {
    contents = await readPluginFolder(resolve(folder))
  } catch (error) {
    return { name: null, version: null, problems: [(error as Error).message], permissions: null, signed: null }
  }
  const commit = await run(folder, ['cat-file', 'commit', 'HEAD']).catch(() => null)
  return {
    name: contents.manifest.name,
    version: contents.manifest.version,
    problems: contents.problems,
    permissions: contentsPermissions(contents),
    signed: commit === null ? null : /^gpgsig /m.test(commit),
  }
}
