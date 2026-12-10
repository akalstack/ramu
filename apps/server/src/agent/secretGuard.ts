import { MIN_REDACTED_VALUE, redactValues } from '@ramu/shared/agentSecrets'
import { SENSITIVE_LABELS, scanSensitive } from '@ramu/shared/outwardActions'

/**
 * The secret values Ramu knows (saved provider variables and API keys, `request_secret` answers), redacted from what
 * an agent's model reads and from every transcript. It never asks: what an agent may run is its access level's and the
 * provider's own decision. See docs/security-model.md.
 */

// ——— Known secret values ———

const known = new Map<string, Set<string>>()

/** Replaces the values one source contributes (saved provider variables, API keys), so a removed one stops counting. */
export function setKnownSecrets(source: string, values: Iterable<string>): void {
  known.set(source, new Set([...values].filter((value) => value.length >= MIN_REDACTED_VALUE)))
}

/** Adds values to a source that only grows, such as answers to `request_secret`. */
export function addKnownSecrets(source: string, values: Iterable<string>): void {
  const set = known.get(source) ?? new Set<string>()
  for (const value of values) if (value.length >= MIN_REDACTED_VALUE && set.size < 2000) set.add(value)
  known.set(source, set)
}

function knownValues(): string[] {
  return [...known.values()].flatMap((set) => [...set])
}

/** The text with every value Ramu knows to be a secret replaced by `[redacted]`. */
export function redactKnownSecrets(text: string): string {
  return known.size ? redactValues(text, knownValues()) : text
}

function containsKnownSecret(text: string): boolean {
  return knownValues().some((value) => text.includes(value))
}

/** Every string inside a value with known secrets redacted; the same object when nothing changed. */
export function redactKnownDeep<T>(value: T, depth = 0): T {
  if (!known.size || depth > 8) return value
  if (typeof value === 'string') return redactKnownSecrets(value) as T
  if (Array.isArray(value)) {
    const next = value.map((item) => redactKnownDeep(item, depth + 1))
    return next.some((item, i) => item !== value[i]) ? (next as T) : value
  }
  if (value && typeof value === 'object') {
    let changed = false
    const next: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value)) {
      next[key] = redactKnownDeep(item, depth + 1)
      if (next[key] !== item) changed = true
    }
    return changed ? (next as T) : value
  }
  return value
}

/** What a text would send: sensitive data by its shape, or a value Ramu knows is a secret. */
export function outgoingFindings(text: string): string[] {
  const found = scanSensitive(text).map((finding) => SENSITIVE_LABELS[finding.kind])
  if (containsKnownSecret(text)) found.push('a saved secret')
  return found
}

/**
 * Refuses to put text on the web when it holds sensitive data by its shape or a value Ramu knows is a secret, naming
 * what it found so the person can take it out. Used where the person publishes, which has no card of its own.
 */
export function refuseSecretsIn(text: string, what: string): void {
  const found = [...new Set(outgoingFindings(text))]
  if (found.length) throw new Error(`${what} holds ${found.join(', ')}. Take it out, then try again.`)
}
