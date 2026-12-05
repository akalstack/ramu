// A plugin's themes: `themes/<name>.ramu-theme.json` in the format Appearance imports, with the pictures it names
// beside them in `themes/pictures/` and `themes/icons/`, each named by the SHA-256 of its bytes as a theme package
// names them. Nothing here runs; a theme is only colors, fonts and pictures.
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  THEME_FILE_EXTENSION,
  THEME_FILE_MAX_BYTES,
  THEME_IMAGE_MAX_BYTES,
  checkTheme,
  exportThemeFile,
  importThemeBytes,
  parseTheme,
  readThemeEntries,
  themeAssets,
  type RamuTheme,
} from '@ramu/shared/theme'
import { backdropImages } from '@ramu/shared/themeBackdrop'
import { PLUGIN_LIMITS, PLUGIN_NAME, PLUGIN_SCHEMA_URL, pluginThemeId, type PluginProblem } from '@ramu/shared/plugins'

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

/** A plugin name for a theme: its name in lowercase words joined by dashes, ending in `theme`. */
export function themePluginName(themeName: string): string {
  const words = themeName
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50)
    .replace(/-+$/, '')
  const name = !words ? 'my-theme' : /(^|-)theme$/.test(words) ? words : `${words}-theme`
  return PLUGIN_NAME.test(name) ? name : 'my-theme'
}

const PICTURE_EXTENSIONS: Record<string, string> = {
  png: 'png',
  jpeg: 'jpg',
  webp: 'webp',
  gif: 'gif',
  'svg+xml': 'svg',
}

/**
 * Lays a theme, sent as Appearance exports it (a `.ramu-theme` package or theme file), out as a theme-only plugin in
 * `folder`: a manifest, the theme file, and each picture in `themes/pictures` or `themes/icons` named by the SHA-256 of
 * its bytes. Writing it again replaces the theme and its pictures and keeps the rest of the folder, its repository
 * included. Returns the theme as read.
 */
export async function writeThemePlugin(folder: string, name: string, bytes: Uint8Array): Promise<RamuTheme> {
  const read = await importThemeBytes(bytes)
  if (!read.ok) throw new Error(read.error)
  const { theme, images } = read
  const backgrounds = new Set(backdropImages(theme.backgrounds))
  const pictures: [string, Buffer][] = []
  for (const id of themeAssets(theme)) {
    const match = /^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,(.+)$/.exec(images[id] ?? '')
    if (!match) throw new Error('A picture this theme uses is missing. Open the theme on the device that has it.')
    const data = Buffer.from(match[2]!, 'base64')
    if (createHash('sha256').update(data).digest('hex') !== id)
      throw new Error('A picture in this theme does not match its name. Export the theme again.')
    pictures.push([`${backgrounds.has(id) ? 'pictures' : 'icons'}/${id}.${PICTURE_EXTENSIONS[match[1]!]}`, data])
  }
  const manifest = join(folder, '.claude-plugin', 'plugin.json')
  mkdirSync(join(folder, '.claude-plugin'), { recursive: true })
  const previous = existsSync(manifest) ? (JSON.parse(readFileSync(manifest, 'utf8')) as Record<string, unknown>) : {}
  writeFileSync(
    manifest,
    `${JSON.stringify(
      {
        $schema: PLUGIN_SCHEMA_URL,
        ...previous,
        name,
        version: typeof previous.version === 'string' ? previous.version : '1.0.0',
        description: `The ${theme.name} theme for Ramu.`,
        keywords: ['theme'],
      },
      null,
      2,
    )}\n`,
  )
  rmSync(join(folder, 'themes'), { recursive: true, force: true })
  mkdirSync(join(folder, 'themes', 'pictures'), { recursive: true })
  mkdirSync(join(folder, 'themes', 'icons'), { recursive: true })
  writeFileSync(join(folder, 'themes', `${theme.id}${THEME_FILE_EXTENSION}`), `${await exportThemeFile(theme)}\n`)
  for (const [path, data] of pictures) writeFileSync(join(folder, 'themes', path), data)
  if (!existsSync(join(folder, 'README.md')))
    writeFileSync(
      join(folder, 'README.md'),
      `# ${theme.name}\n\nA theme for [Ramu](https://getramu.dev). Install this plugin and pick ${theme.name} in Settings → Appearance.\n\nIt has only a theme, so it runs no code.\n`,
    )
  return theme
}
