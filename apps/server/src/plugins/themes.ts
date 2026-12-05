// A plugin's themes: `themes/<name>.ramu-theme.json` in the format Appearance imports, with the pictures it names
// beside them in `themes/pictures/` and `themes/icons/`, each named by the SHA-256 of its bytes as a theme package
// names them. Nothing here runs; a theme is only colors, fonts and pictures.
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  THEME_FILE_EXTENSION,
  THEME_FILE_MAX_BYTES,
  THEME_IMAGE_MAX_BYTES,
  checkTheme,
  parseTheme,
  readThemeEntries,
  themeAssets,
  type RamuTheme,
} from '@ramu/shared/theme'
import { PLUGIN_LIMITS, type PluginProblem } from '@ramu/shared/plugins'

const PICTURE_FOLDERS = ['pictures', 'icons'] as const
const PICTURE_FILE = /^([0-9a-f]{64})\.(webp|png|jpg|gif|svg)$/

function plainFile(path: string, limit: number): boolean {
  const stat = lstatSync(path)
  return stat.isFile() && !stat.isSymbolicLink() && stat.size <= limit
}

/** The theme files in a plugin, in name order. */
function themeFiles(root: string): string[] {
  const dir = join(root, 'themes')
  if (!existsSync(dir) || !lstatSync(dir).isDirectory()) return []
  return readdirSync(dir)
    .filter((name) => name.endsWith(THEME_FILE_EXTENSION) && !name.startsWith('.'))
    .sort()
}

/** The pictures beside a plugin's themes, by the id themes name them with. */
function pictureFiles(root: string): Map<string, string> {
  const found = new Map<string, string>()
  for (const folder of PICTURE_FOLDERS) {
    const dir = join(root, 'themes', folder)
    if (!existsSync(dir) || !lstatSync(dir).isDirectory()) continue
    for (const name of readdirSync(dir)) {
      const match = PICTURE_FILE.exec(name)
      if (match && !found.has(match[1]!)) found.set(match[1]!, `${folder}/${name}`)
    }
  }
  return found
}

/**
 * Reads a plugin's themes for its contents, reporting each problem with its file: a theme that does not parse, colors
 * that are hard to read, a duplicate id, or a picture that is missing or whose bytes do not match its name.
 */
export function readThemeParts(root: string): {
  themes: { id: string; name: string; file: string }[]
  problems: PluginProblem[]
} {
  const themes: { id: string; name: string; file: string }[] = []
  const problems: PluginProblem[] = []
  const files = themeFiles(root)
  if (files.length > PLUGIN_LIMITS.themes)
    problems.push({ file: 'themes', message: `A plugin has at most ${PLUGIN_LIMITS.themes} themes.` })
  const pictures = pictureFiles(root)
  for (const name of files.slice(0, PLUGIN_LIMITS.themes)) {
    const file = `themes/${name}`
    try {
      const path = join(root, file)
      if (!plainFile(path, THEME_FILE_MAX_BYTES))
        throw new Error(`The theme must be a plain file of at most ${THEME_FILE_MAX_BYTES / 1024} KB.`)
      const parsed = parseTheme(JSON.parse(readFileSync(path, 'utf8')) as unknown)
      if (!parsed.ok) throw new Error(parsed.error)
      const { theme } = parsed
      if (themes.some((other) => other.id === theme.id)) throw new Error(`Two themes have the id ${theme.id}.`)
      for (const issue of checkTheme(theme)) problems.push({ file, message: `${issue.variant}: ${issue.message}` })
      for (const id of themeAssets(theme)) {
        const picture = pictures.get(id)
        if (!picture) {
          problems.push({ file, message: `The picture ${id} is not in themes/pictures or themes/icons.` })
          continue
        }
        const full = join(root, 'themes', picture)
        if (!plainFile(full, THEME_IMAGE_MAX_BYTES))
          problems.push({ file: `themes/${picture}`, message: 'The picture must be a plain file of at most 6 MB.' })
        else if (createHash('sha256').update(readFileSync(full)).digest('hex') !== id)
          problems.push({ file: `themes/${picture}`, message: 'The file is not named by the SHA-256 of its bytes.' })
      }
      themes.push({ id: theme.id, name: theme.name, file })
    } catch (error) {
      problems.push({ file, message: error instanceof SyntaxError ? 'Not valid JSON.' : (error as Error).message })
    }
  }
  return { themes, problems }
}

/**
 * One installed theme with its pictures, ready for Appearance. Its id is the plugin's name and the theme's, so two
 * plugins, or a theme the person kept, never share one.
 */
export async function loadPluginTheme(
  root: string,
  plugin: string,
  file: string,
): Promise<{ theme: RamuTheme; images: Record<string, string> } | null> {
  const path = join(root, file)
  if (!existsSync(path) || !plainFile(path, THEME_FILE_MAX_BYTES)) return null
  const json = readFileSync(path)
  let parsed: ReturnType<typeof parseTheme>
  try {
    parsed = parseTheme(JSON.parse(json.toString('utf8')) as unknown)
  } catch {
    return null
  }
  if (!parsed.ok) return null
  const entries: Record<string, Uint8Array> = { 'theme.json': json }
  const pictures = pictureFiles(root)
  for (const id of themeAssets(parsed.theme)) {
    const picture = pictures.get(id)
    const full = picture && join(root, 'themes', picture)
    if (full && plainFile(full, THEME_IMAGE_MAX_BYTES)) entries[picture] = readFileSync(full)
  }
  const read = await readThemeEntries(entries)
  if (!read.ok || read.issues.length) return null
  return {
    theme: { ...read.theme, id: pluginThemeId(plugin, read.theme.id) },
    images: read.images,
  }
}

/** The id a plugin's theme is picked by: lowercase, at most 64 characters, as every theme id is. */
const pluginThemeId = (plugin: string, theme: string) => `${plugin}--${theme}`.slice(0, 64).replace(/-+$/, '')
