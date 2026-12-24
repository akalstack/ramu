// What a person reads when a repository's pre-push hook cannot find a tool. The host writes these in English, as it
// does its other errors; the apps match them to show them in the person's language.

/** A push that installs a checkout's dependencies first, then runs the hook, takes far longer than other calls. */
export const PUSH_CALL_TIMEOUT_MS = 15 * 60_000

/** The calls that push from a checkout, and so may wait on its pre-push hook. */
export const PUSHING_METHODS: ReadonlySet<string> = new Set([
  'forge.createPullRequest',
  'forge.startPullRequest',
  'forge.publishRepository',
  'forge.sendReplies',
  'forge.updateBranch',
  'git.push',
  'git.sync',
  'threads.pushHeld',
])

export const PUSH_HOOK_MESSAGES = {
  dependencies:
    'Nothing was pushed. The pre-push hook needs {tool}, and the dependencies in {folder} are not installed. Run {command} there, then try again.',
  tool: 'Nothing was pushed. The pre-push hook needs {tool}, which was not found. Install it where {folder} can use it, then try again.',
} as const

export type PushHookKind = keyof typeof PUSH_HOOK_MESSAGES

export function pushHookMessage(kind: PushHookKind, values: Record<string, string>): string {
  return PUSH_HOOK_MESSAGES[kind].replace(/\{(\w+)\}/g, (all, name: string) => values[name] ?? all)
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const PATTERNS = (Object.keys(PUSH_HOOK_MESSAGES) as PushHookKind[]).map((kind) => {
  const names: string[] = []
  const source = PUSH_HOOK_MESSAGES[kind]
    .split(/\{(\w+)\}/)
    .map((part, index) => (index % 2 ? (names.push(part), '(.+?)') : escape(part)))
    .join('')
  return { kind, names, pattern: new RegExp(`^${source}(\\n[\\s\\S]*)?$`) }
})

/** The template, its values and the hook's own output, when `message` is one of these. */
export function parsePushHookMessage(
  message: string,
): { text: string; values: Record<string, string>; detail: string } | null {
  for (const { kind, names, pattern } of PATTERNS) {
    const match = pattern.exec(message)
    if (!match) continue
    return {
      text: PUSH_HOOK_MESSAGES[kind],
      values: Object.fromEntries(names.map((name, index) => [name, match[index + 1]!])),
      detail: match[names.length + 1] ?? '',
    }
  }
  return null
}
