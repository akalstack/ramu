// A plugin's translations: `locales/<code>.json`, each a flat map from Ramu's English text to the translation, the
// same shape as Ramu's own locales. Nothing here runs; a translation is only text.
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { LANGUAGE_PACK_CODE, LANGUAGE_PACK_MAX_BYTES, readLanguagePack } from '@ramu/shared/i18n'
import { PLUGIN_LIMITS, type PluginProblem } from '@ramu/shared/plugins'

/** Languages built into Ramu, which a plugin cannot replace. */
const BUILT_IN = new Set(['en', 'id'])

function readPack(path: string): { strings: Record<string, string>; problems: string[] } {
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > LANGUAGE_PACK_MAX_BYTES)
    return {
      strings: {},
      problems: [`The file must be a plain file of at most ${LANGUAGE_PACK_MAX_BYTES / 1024 / 1024} MB.`],
    }
  try {
    return readLanguagePack(JSON.parse(readFileSync(path, 'utf8')) as unknown)
  } catch {
    return { strings: {}, problems: ['Not valid JSON.'] }
  }
}

/** Reads a plugin's translations for its contents, naming each problem with its file. */
export function readLocaleParts(root: string): {
  locales: { code: string; file: string; strings: number }[]
  problems: PluginProblem[]
} {
  const dir = join(root, 'locales')
  if (!existsSync(dir) || !lstatSync(dir).isDirectory()) return { locales: [], problems: [] }
  const locales: { code: string; file: string; strings: number }[] = []
  const problems: PluginProblem[] = []
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.json') && !name.startsWith('.'))
    .sort()
  if (files.length > PLUGIN_LIMITS.locales)
    problems.push({ file: 'locales', message: `A plugin has at most ${PLUGIN_LIMITS.locales} translations.` })
  for (const name of files.slice(0, PLUGIN_LIMITS.locales)) {
    const file = `locales/${name}`
    const code = name.slice(0, -'.json'.length)
    if (!LANGUAGE_PACK_CODE.test(code)) {
      problems.push({ file, message: 'Name the file by its language code, such as fr.json or pt-BR.json.' })
      continue
    }
    if (BUILT_IN.has(code)) {
      problems.push({ file, message: 'English and Indonesian are built into Ramu.' })
      continue
    }
    const pack = readPack(join(root, file))
    problems.push(...pack.problems.map((message) => ({ file, message })))
    const count = Object.keys(pack.strings).length
    if (count) locales.push({ code, file, strings: count })
  }
  return { locales, problems }
}

/** One installed translation's strings, keeping only the entries that pass the same check. */
export function loadPluginLanguage(root: string, file: string): Record<string, string> | null {
  const path = join(root, file)
  if (!existsSync(path)) return null
  const { strings } = readPack(path)
  return Object.keys(strings).length ? strings : null
}
