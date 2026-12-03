import type { Query, SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { classifyLimit } from '../providers/limitClassifier'

/**
 * What a failed result says, for a person: its own message (such as an expired sign-in), else its errors, else how it
 * ended. The whole result stays on the error's cause, so a status line never shows its JSON.
 */
export function failedResultText(m: Extract<SDKMessage, { type: 'result' }>): string {
  const said =
    ('result' in m && typeof m.result === 'string' && m.result.trim()) ||
    ('errors' in m && Array.isArray(m.errors) ? m.errors.filter(Boolean).join('; ') : '')
  return `Claude failed: ${said || m.subtype.replace(/_/g, ' ')}`.slice(0, 500)
}

/**
 * Reads a one-shot Claude query to the end and returns its text; a failed result throws, as `usage_limit_reached` when it is
 * confidently a limit. A low-confidence match throws what the result says, so a generic phrase never starts a limit wait here.
 * `onResult` sees the result, failed or not, so the tokens it spent can be counted.
 */
export async function claudeReplyText(
  query: Query,
  onResult?: (result: Extract<SDKMessage, { type: 'result' }>) => void,
): Promise<string> {
  let text = ''
  for await (const m of query) {
    if (m.type === 'assistant') for (const b of m.message.content) if (b.type === 'text') text += b.text
    if (m.type === 'result') onResult?.(m)
    if (m.type === 'result' && m.is_error)
      throw new Error(
        classifyLimit(m, { provider: 'claude-code', channel: 'error' })?.confidence === 'high'
          ? 'usage_limit_reached'
          : failedResultText(m),
        { cause: m },
      )
  }
  return text
}
