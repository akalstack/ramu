import type { SetupOmission } from '@ramu/shared/types'
import { t } from '../../i18n'
import { readinessLabel } from '../../settings/mcpReadinessView'

/** Rows saved by earlier builds name connections that were only waiting to be checked; those were never missing. */
const missing = (omissions: readonly SetupOmission[] | undefined) =>
  (omissions ?? []).filter((omission) => omission.status !== 'not-checked')

/** The notice under a switch or a resume, naming each reason once, or null when nothing was left behind. */
export function omissionsLine(
  omissions: readonly SetupOmission[] | undefined,
  after: 'switch' | 'resume' = 'switch',
): string | null {
  const reasons = new Map<string, string[]>()
  const rules: string[] = []
  for (const omission of missing(omissions)) {
    if (omission.kind === 'rule') rules.push(t('Rules are too large to send to this runtime'))
    else {
      const reason = readinessLabel(omission.status === 'too-large' ? 'unsupported' : omission.status)
      reasons.set(reason, [...(reasons.get(reason) ?? []), omission.name])
    }
  }
  const parts = [...[...reasons].map(([reason, names]) => `${names.join(', ')}: ${reason}`), ...rules]
  if (!parts.length) return null
  return t(after === 'resume' ? 'Not available after resuming: {0}' : 'Not available after this switch: {0}', {
    '0': parts.join(' · '),
  })
}

/** Whether Review access can help: only a MCP connector connection has an access dialog to open. */
export const canReviewAccess = (omissions: readonly SetupOmission[] | undefined) =>
  missing(omissions).some((omission) => omission.kind === 'mcp-connector')
