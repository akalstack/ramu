import type { ReactNode } from 'react'
import { CHOICE_REASONS, sameAgentSettings, settingsReason } from '@ramu/shared/chat/settingsChanges'
import type { AgentEvent } from '@ramu/shared/types'
import { folderName } from '@ramu/shared/workspace/hostFolders'
import { Button } from '@/components/desktop-button'
import { ArrowRightLeft, FolderInput, Minimize2, Settings2 } from '@/icons'
import { notifyError } from '../../../chat/Notifications'
import { TranscriptRow } from '../../../chat/TranscriptRow'
import { t, useLanguage } from '../../../i18n'
import { errorText } from '../../../lib/errors'
import { useHost } from '../../../workspace/HostProvider'
import { handoffLine } from '../handoffLine'
import { canReviewAccess, omissionsLine } from '../setupOmissions'
import { SettingsChange, SwitchBackButton } from './SettingsChange'

const MCP_ATTENTION_LABELS = {
  'approval-needed': 'Approval needed',
  'sign-in-required': 'Sign-in required',
  unsupported: 'Unsupported',
  'not-checked': 'Not checked',
} as const

/**
 * A change of model, login or access in the transcript: what changed, why beside it, and the way back on the right.
 * Tools the new model cannot reach show under it, since the person has to act on them.
 */
export function SettingsRow({
  event: e,
  sessionId,
  live,
  onReviewAccess,
  moveEarlier,
}: {
  event: Extract<AgentEvent, { kind: 'settings' }>
  sessionId: string
  live: boolean
  onReviewAccess?: () => void
  /** Offers to move the threads started before a login change to the new login. */
  moveEarlier?: ReactNode
}) {
  useLanguage()
  const { invoke } = useHost()
  // The thread's session started over instead of compacting again: one line, as a compaction reads.
  if (e.handoffInfo?.cause === 'continued')
    return (
      <TranscriptRow
        label={t('Continued in a fresh session')}
        role="status"
        icon={<Minimize2 />}
        title={t('Continued in a fresh session')}
        data-compaction=""
      />
    )
  if (e.movedTo)
    return (
      <TranscriptRow
        label={t('Moved to {0}', { 0: folderName(e.movedTo) })}
        role="status"
        icon={<FolderInput />}
        title={t('Moved to {0}', { 0: folderName(e.movedTo) })}
        note={e.movedTo}
      />
    )
  const given = settingsReason(e.reason)
  const reason = given && (CHOICE_REASONS.includes(e.reason) ? t(e.reason!) : given)
  const handoff = e.handoff && handoffLine(e.handoffInfo, t)
  const notReady = e.mcpAttention?.length
    ? t('MCP connectors are not ready on this login: {servers}.', {
        servers: e.mcpAttention.map((entry) => `${entry.name} (${t(MCP_ATTENTION_LABELS[entry.status])})`).join(', '),
      })
    : ''
  const omitted = omissionsLine(e.setupOmissions)
  const facts = [reason, handoff, notReady, omitted].filter((fact) => !!fact) as string[]
  const attention = [notReady, omitted].filter(Boolean).join(' ')
  const review = notReady
    ? () => window.dispatchEvent(new Event('ramu:mcp-status'))
    : canReviewAccess(e.setupOmissions)
      ? onReviewAccess
      : undefined
  return (
    <TranscriptRow
      label={t(e.handoff ? 'Context handoff' : 'Settings changed')}
      role="status"
      icon={e.handoff ? <ArrowRightLeft /> : <Settings2 />}
      state={e.handoff ? { text: t('Context handoff'), tone: 'muted' } : undefined}
      title={<SettingsChange next={e.settings} previous={e.previous} />}
      note={reason}
      line={attention ? { text: attention, tone: 'warn', preview: true } : undefined}
      below={moveEarlier}
      actions={
        <>
          {review && (
            <Button variant="ghost" size="xs" onClick={review}>
              {t('Review access')}
            </Button>
          )}
          {e.previous && live && !sameAgentSettings(e.previous, e.settings) && (
            <SwitchBackButton
              previous={e.previous}
              next={e.settings}
              title={t('Go back to the previous model and settings')}
              onClick={() =>
                // Settings naming no login ran on the default one: name it, or the host keeps the current login.
                void invoke('agent.configure', sessionId, { accountId: 'default', ...e.previous! }).catch((error) =>
                  notifyError(errorText(error), 'Model'),
                )
              }
            />
          )}
        </>
      }
    >
      {facts.length > 0 &&
        facts.map((fact) => (
          <p key={fact} className="m-0 text-caption text-muted-foreground [overflow-wrap:anywhere]">
            {fact}
          </p>
        ))}
    </TranscriptRow>
  )
}
