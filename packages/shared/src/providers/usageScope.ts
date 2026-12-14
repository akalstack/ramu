import type { UsageReading } from '../types'

/**
 * Whether a limit covers a model. The provider's own list of covered models decides where it gives one. Without it, a
 * Claude limit named for a model family covers that family, Antigravity's two groups cover their families, and any
 * other scope needs the exact model.
 */
export function usageAppliesTo(reading: Pick<UsageReading, 'provider' | 'scope' | 'models'>, model = ''): boolean {
  if (!reading.scope) return true
  const id = model.toLowerCase()
  if (reading.models?.length) return reading.models.includes(id)
  const scope = reading.scope.toLowerCase()
  if (id === scope) return true
  if (reading.provider === 'claude-code') {
    // Claude names a per-model limit by its family ("Opus", "Fable"), as its ids do after `claude-`.
    const family = scope.replace(/^claude\s+/, '').replace(/[^a-z0-9]+/g, '-')
    return new RegExp(`^(?:claude-(?:[0-9]+-)*)?${family}(?:[-.:/]|\\[|$)`).test(id)
  }
  // Antigravity meters model groups apart: Gemini, and Claude with GPT.
  if (reading.provider === 'antigravity') {
    if (scope === 'gemini') return id.includes('gemini')
    if (scope === 'claude and gpt') return /claude|gpt/.test(id)
  }
  return false
}
