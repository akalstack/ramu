import { useContext, useState } from 'react'
import { Bot, ChevronRight, List } from '@/icons'
import { RowButton } from '@/components/row-button'
import { ComposerTraySection } from '../../../composer/ComposerTraySection'
import { ActivityText } from '../../../chat/ActivityText'
import { ProviderIcon } from '../../../models/ProviderIcon'
import type { AgentTask } from '@ramu/shared/types'
import { helperActive, helperRoster, helperStatusLabel } from '@ramu/shared/chat/helperPresentation'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../../../i18n'
import { RoleTag } from './TaskStatus'
import { ThreadProvider } from '../lib/threadAgents'

/**
 * The thread's sub-agents, in the composer tray while any is at work, listed as the phone lists them (see
 * helperRoster): those at work with Stop, then the newest finished, and older ones under "Earlier agents" however many
 * the thread has had. Opening a row shows its conversation; the list button opens them all beside the chat.
 */
export function AgentsSection({
  agents,
  onOpen,
  onOpenAll,
  onStop,
  readOnly,
}: {
  agents: AgentTask[]
  onOpen: (agentId: string) => void
  onOpenAll?: () => void
  onStop: (task: AgentTask) => void
  readOnly?: boolean
}) {
  useLanguage()
  const [showEarlier, setShowEarlier] = useState(false)
  const threadProvider = useContext(ThreadProvider)
  const roster = helperRoster(agents)
  const row = (task: AgentTask) => (
    <li key={task.agentId} className="flex min-h-8 flex-none items-center gap-2 text-control">
      <RowButton size="sm" stacked className="w-auto flex-1 min-w-0 px-1.5 py-1" onClick={() => onOpen(task.agentId)}>
        <span className="flex w-full min-w-0 items-center gap-1.5">
          <HelperLogo provider={task.provider ?? threadProvider} />
          <span className="truncate text-foreground">{task.name}</span>
          <RoleTag task={task} />
        </span>
        <span className="w-full truncate text-caption text-muted-foreground tabular-nums">
          <ActivityText active={helperActive(task)}>{t(helperStatusLabel(task))}</ActivityText>
        </span>
      </RowButton>
      {helperActive(task) && !readOnly && (
        <Button
          variant="ghost"
          size="sm"
          className="min-h-6 px-2 py-0 text-caption"
          aria-label={t('Stop {0}', { 0: task.name })}
          onClick={() => onStop(task)}
        >
          {t('Stop')}
        </Button>
      )}
    </li>
  )
  return (
    <ComposerTraySection
      aria-label={t('Agents')}
      title={t('Agents')}
      chip={t(roster.chip.text, { 0: roster.chip.count })}
      live={roster.running.length > 0}
      icon={<Bot />}
      actions={
        onOpenAll && (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t('All agents')}
            title={t('All agents in this thread')}
            onClick={onOpenAll}
          >
            <List size={13} />
          </Button>
        )
      }
    >
      <ul className="my-0 -mx-1.5 flex max-h-64 list-none flex-col overflow-y-auto overscroll-contain p-0">
        {roster.running.map(row)}
        {roster.recent.map(row)}
        {roster.earlier.length > 0 && (
          <li className="flex-none">
            <RowButton
              size="sm"
              className="w-full px-1.5 py-1 text-caption text-muted-foreground"
              aria-expanded={showEarlier}
              onClick={() => setShowEarlier((open) => !open)}
            >
              <ChevronRight size={12} className={showEarlier ? 'rotate-90' : undefined} />
              {t('Earlier agents ({0})', { 0: roster.earlier.length })}
            </RowButton>
          </li>
        )}
        {showEarlier && roster.earlier.map(row)}
      </ul>
    </ComposerTraySection>
  )
}

/** A native helper runs on its thread's provider, so it shows that logo; the robot is for when neither is known. */
function HelperLogo({ provider }: { provider: AgentTask['provider'] }) {
  return provider ? <ProviderIcon provider={provider} size={13} /> : <Bot size={13} />
}
