// A skill's supporting files (Agent Skills: scripts/, references/, assets/ beside SKILL.md) as agents, learning and
// other hosts write them. Sized so a person can read every script before it is saved. Ramu never runs them.
import { z } from 'zod'

export const SKILL_FILE_COUNT = 12
export const SKILL_FILE_BYTES = 16 * 1024
export const SKILL_FILES_BYTES = 64 * 1024

/** Says where supporting files go and when a script earns its place, for every agent that writes a skill. */
export const SKILL_FILES_RULE =
  'Supporting files follow the Agent Skills layout: scripts/ for code, references/ for long detail read only when needed, assets/ for templates. Bundle a script only when the same deterministic steps would otherwise be typed again each time or are easy to get wrong; judgment stays in the instructions. Refer to each file by its path relative to the skill folder (such as scripts/release.sh) and say whether to run or read it. A script starts with a shebang, takes input from arguments, never prompts, prints what went wrong, and holds no secrets.'

export const skillTextFileSchema = z.object({
  path: z
    .string()
    .min(1)
    .max(200)
    .describe('Relative to the skill folder, such as scripts/release.sh or references/api.md.'),
  content: z.string().max(SKILL_FILE_BYTES),
})
export type SkillTextFile = z.infer<typeof skillTextFileSchema>
export const skillTextFilesSchema = z.array(skillTextFileSchema).max(SKILL_FILE_COUNT)
export const skillRemovedFilesSchema = z.array(z.string().min(1).max(200)).max(SKILL_FILE_COUNT)

/** A skill's supporting files as they are stored: base64 by path, and which of them run as programs. */
export const skillFilesSchema = z.object({
  files: z
    .record(z.string().max(200), z.string().max(Math.ceil(SKILL_FILE_BYTES / 3) * 4))
    .refine((files) => Object.keys(files).length <= SKILL_FILE_COUNT, 'Too many skill files.'),
  executable: z.array(z.string().max(200)).max(SKILL_FILE_COUNT).optional(),
})
export type SkillFiles = z.infer<typeof skillFilesSchema>

export const isSkillScript = (path: string, mode = 0) =>
  path.split('/').includes('scripts') ||
  /\.(?:sh|bash|zsh|fish|py|pyc|js|mjs|cjs|ts|tsx|jsx|rb|pl|ps1|bat|cmd|exe|dll|so|dylib|wasm|jar)$/i.test(path) ||
  !!(mode & 0o111)

/** Whether a written file is a program: by its name, or because it says what runs it. */
export const isScriptFile = (path: string, content: string) => isSkillScript(path) || content.startsWith('#!')

/** Supporting files as one comparable string, so two hosts can tell whether they hold the same ones. */
export const skillFilesKey = (supporting: SkillFiles | null | undefined) =>
  JSON.stringify([
    Object.entries(supporting?.files ?? {}).sort(([a], [b]) => a.localeCompare(b)),
    [...(supporting?.executable ?? [])].sort(),
  ])

/** A saved skill's supporting files without its SKILL.md; null when it has none. */
export function supportingFiles(
  bundle: { files: Record<string, string>; executable?: string[] } | undefined,
): SkillFiles | null {
  const files = Object.fromEntries(Object.entries(bundle?.files ?? {}).filter(([path]) => path !== 'SKILL.md'))
  if (!Object.keys(files).length) return null
  return { files, ...(bundle!.executable?.length ? { executable: bundle!.executable } : {}) }
}

/** A stored file as text; null for a binary one. */
export function skillFileText(data: string): string | null {
  const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0))
  return bytes.includes(0) ? null : new TextDecoder().decode(bytes)
}
