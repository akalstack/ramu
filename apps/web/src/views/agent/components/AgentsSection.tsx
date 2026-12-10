import { useContext, useState } from 'react'
import { Bot, ChevronRight, List } from '@/icons'
import { RowButton } from '@/components/row-button'
import { ComposerTraySection, TRAY_LIST_CLASS, TrayRow } from '../../../composer/ComposerTraySection'
import { StatusGlyph } from '@/components/status-glyph'
import { ActivityText } from '../../../chat/ActivityText'
import { ProviderIcon } from '../../../models/ProviderIcon'
import type { AgentTask } from '@ramu/shared/types'
import { helperActive, helperGlyph, helperRoster, helperStatusLabel } from '@ramu/shared/chat/helperPresentation'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../../../i18n'
import { ModelTag, RoleTag } from './TaskStatus'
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
  // One row per agent, as every tray card draws them: its state, its name, what it is doing with its model under it, and
  // Stop in the row's trailing slot.
  const stoppable = !readOnly && agents.some(helperActive)
  const row = (task: AgentTask) => (
    <TrayRow
      key={task.agentId}
      lead={<StatusGlyph status={helperGlyph(task, task.status, false)} size={12} label={null} />}
      title={task.name}
      detail={
        <span className="flex min-w-0 items-center gap-2">
          <ActivityText active={helperActive(task)}>{t(helperStatusLabel(task))}</ActivityText>
          <ModelTag task={task} />
        </span>
      }
      aside={
        <>
          <HelperLogo provider={task.provider ?? threadProvider} />
          <RoleTag task={task} />
        </>
      }
      onClick={() => onOpen(task.agentId)}
      actions={
        stoppable &&
        (helperActive(task) ? (
          <Button variant="ghost" size="sm" aria-label={t('Stop {0}', { 0: task.name })} onClick={() => onStop(task)}>
            {t('Stop')}
          </Button>
        ) : (
          // A finished row keeps Stop's width, so every row's provider and role marks line up in one column.
          <span aria-hidden className="invisible">
            <Button variant="ghost" size="sm" tabIndex={-1}>
              {t('Stop')}
            </Button>
          </span>
        ))
      }
    />
  )
  const total = roster.running.length + roster.recent.length + roster.earlier.length
  return (
    <ComposerTraySection
      aria-label={t('Agents')}
      title={t('Agents')}
      count={total}
      live={roster.running.length > 0}
      needsYou={roster.running.some((task) => task.waitingFor === 'input')}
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
      <ul className={TRAY_LIST_CLASS}>
        {roster.running.map(row)}
        {roster.recent.map(row)}
        {roster.earlier.length > 0 && (
          <li className="flex-none">
            <RowButton
              size="sm"
              className="h-8 min-h-8 w-full rounded-(--radius-s) px-2 py-0 text-caption text-muted-foreground"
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
