import type { AgentProvider } from '../types'

/** A handle as `@` writes it (`opus-5.5`, `gpt-5.6-sol`, `o3`): lowercase words joined by dashes, never a path. */
const HANDLE = /^[a-z][a-z0-9]*(?:-[a-z0-9.]+)*$/

const FAMILIES: readonly [RegExp, AgentProvider][] = [
  [/^(?:claude|opus|sonnet|haiku|fable|mythos)(?:-|$)/, 'claude-code'],
  [/^(?:gpt|codex|o\d+)(?:-|$)/, 'codex'],
  [/^gemini(?:-|$)/, 'antigravity'],
  [/^(?:cursor|composer|grok)(?:-|$)/, 'cursor'],
]

/**
 * The provider whose model an `@` mention names, or null for anything else: a model handle reads like a file name with a
 * version (`opus-5.5`), so it is told apart by its family before the dot makes it look like a file.
 */
export function modelMentionProvider(target: string): AgentProvider | null {
  if (!HANDLE.test(target)) return null
  return FAMILIES.find(([family]) => family.test(target))?.[1] ?? null
}
