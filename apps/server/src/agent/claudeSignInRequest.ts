import { CLAUDE_TOKEN_VARIABLES } from '@ramu/shared/providers/claudeCredentials'

/** What an agent is told when it asks for a Claude sign-in code or token on a secret card. */
export const CLAUDE_SIGN_IN_REFUSAL =
  "Ramu does not collect Claude sign-in codes or subscription tokens: Anthropic lets only its own sign-in handle them. Ask for nothing of the kind, in chat or on a card. Claude signs in through Ramu's built-in sign-in for that login, on desktop or phone: call request_action with open {kind: 'settings', section: 'providers'}. An API key (ANTHROPIC_API_KEY) is fine to ask for."

const CLAUDE = String.raw`claude(?:\.ai)?(?:\s+code)?(?:['’]s)?`
const SIGN_IN = String.raw`(?:sign[- ]?in|log[- ]?in|o?auth(?:entication|orization|orisation)?)`
const THING = String.raw`(?:code|token|key|cookie|callback|credentials?|url|link)`

/** Wordings that name Claude's own sign-in secret; "Claude API key" or "GitHub token for Claude Code" are not. */
const PHRASES = [
  String.raw`\b${CLAUDE}\s+(?:(?:account|subscription|max|pro)\s+)?(?:${SIGN_IN}|session|setup|refresh)\s+${THING}\b`,
  String.raw`\b${CLAUDE}\s+(?:(?:account|subscription|max|pro)\s+)?token\b`,
  String.raw`\b(?:${SIGN_IN}|subscription|setup|session)\s+(?:code|token|callback(?:\s+url)?)\s+(?:for|from|to|of)\s+(?:your\s+|the\s+)?claude\b(?!\s+(?:bot|app|api))`,
  String.raw`\b(?:kode|token)(?:\s+(?:masuk|login|otorisasi))?(?:\s+(?:akun|langganan))?\s+claude\b`,
  String.raw`\bclaude\s+(?:setup-token|auth\s+login|/login)\b`,
].map((pattern) => new RegExp(pattern, 'i'))

/** A code to paste back, in a card whose words say it comes from signing in to Claude. */
const CODE_FIELD = /\b(?:code|callback|kode)\b/i
const SIGNING_IN_TO_CLAUDE = new RegExp(
  String.raw`\b(?:(?:sign|log)(?:ing|ging|ed|ged)?[- ]?in(?:to)?\s+(?:to\s+|with\s+|for\s+)?(?:your\s+|the\s+)?claude\b|${CLAUDE}\s+${SIGN_IN})`,
  'i',
)

/** Claude's own sign-in and OAuth pages; the console's API keys page is not one. */
const SIGN_IN_PAGE =
  /^https:\/\/(?:[\w-]+\.)*(?:claude\.ai|claude\.com|anthropic\.com)\/(?:[^?#]*\/)?(?:oauth|login)\b/i

interface CardField {
  label: string
  placeholder?: string
  url?: string
  envName?: string
}

/** Whether a secret card would collect a Claude sign-in code or subscription token. */
export function asksForClaudeSignIn(fields: readonly CardField[], reason: string): boolean {
  const named = fields.flatMap((field) => [field.label, field.placeholder ?? '', field.envName ?? ''])
  const texts = [...named, reason]
  return (
    fields.some((field) => SIGN_IN_PAGE.test(field.url ?? '')) ||
    named.some((text) => CLAUDE_TOKEN_VARIABLES.some((name) => text.toUpperCase().includes(name))) ||
    texts.some((text) => PHRASES.some((phrase) => phrase.test(text))) ||
    (named.some((text) => CODE_FIELD.test(text)) && texts.some((text) => SIGNING_IN_TO_CLAUDE.test(text)))
  )
}
