import type { AgentElicitation, AgentEvent } from '../types'

type SecretRequest = Extract<AgentEvent, { kind: 'secret-request' }>

/** What a resolved request row says, the same on the desktop and the phone: an untranslated label and its values. */
export interface RequestOutcomeLabel {
  text: string
  values?: Record<string, string>
  /** Drawn as a done check rather than a cross. */
  done: boolean
}

/** How an MCP form (elicitation) ended. */
export function elicitationOutcome(outcome: string | undefined): RequestOutcomeLabel {
  if (outcome === 'answered') return { text: 'Submitted', done: true }
  if (outcome === 'declined') return { text: 'Declined', done: false }
  return { text: 'Cancelled', done: false }
}

/** How a secret request ended. Several values saved together say so instead of naming one variable. */
export function secretOutcome(request: SecretRequest, outcome: string | undefined): RequestOutcomeLabel {
  switch (outcome) {
    case 'saved':
      return { text: 'Saved for this thread', done: true }
    case 'saved-env':
      return request.more?.length
        ? { text: 'Saved, some kept for later threads', done: true }
        : { text: 'Saved and kept as {0}', values: { 0: request.envName ?? '' }, done: true }
    case 'declined':
      return { text: 'Declined', done: false }
    case 'timed_out':
      return { text: 'Timed out', done: false }
    default:
      return { text: 'Cancelled', done: false }
  }
}

/** One field of a submitted MCP form, its value read as the person picked it: option labels, Yes or No. */
export interface ElicitationAnswer {
  label: string
  /** Untranslated when `translate` is set (Yes, No); otherwise the value as given. */
  value: string
  translate?: boolean
}

/** The fields an MCP form asked for with what was sent for each; fields left empty are left out. */
export function elicitationAnswers(
  request: AgentElicitation,
  answers: Record<string, string> | undefined,
): ElicitationAnswer[] {
  if (!answers) return []
  return request.fields.flatMap((field) => {
    const raw = answers[field.id]
    if (raw === undefined || raw === '') return []
    const label = (value: string) => field.options.find((option) => option.value === value)?.label ?? value
    if (field.type === 'boolean')
      return [{ label: field.label, value: raw === 'true' ? 'Yes' : raw === 'false' ? 'No' : raw, translate: true }]
    if (field.type === 'array') {
      let picked: unknown
      try {
        picked = JSON.parse(raw)
      } catch {
        picked = null
      }
      const values = Array.isArray(picked) ? picked.filter((entry): entry is string => typeof entry === 'string') : []
      return values.length ? [{ label: field.label, value: values.map(label).join(', ') }] : []
    }
    return [{ label: field.label, value: label(raw) }]
  })
}

/** What a secret request asked for, never its values: each field's label, environment variable and page. */
export function secretFields(request: SecretRequest): { label: string; envName?: string; url?: string }[] {
  return [request, ...(request.more ?? [])].map((field) => ({
    label: field.label,
    ...(field.envName ? { envName: field.envName } : {}),
    ...(field.url ? { url: field.url } : {}),
  }))
}
