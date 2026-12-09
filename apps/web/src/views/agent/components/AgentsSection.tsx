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
  // One 36px row per agent: logo, name and tag, the model and effort it runs on when known, its state as a muted word at the end, then Stop on the same line. The
  // row's fill is drawn by the list item so Stop sits inside it instead of beside a card.
  const row = (task: AgentTask) => (
    <li
      key={task.agentId}
      className="flex h-9 flex-none items-center gap-1 rounded-(--radius-row) pr-1 text-control hover:bg-(--row-hover)"
    >
      <RowButton
        size="sm"
        className="h-9 min-h-9 w-auto min-w-0 flex-1 gap-2 bg-transparent px-2 py-0 hover:bg-transparent"
        onClick={() => onOpen(task.agentId)}
      >
        <HelperLogo provider={task.provider ?? threadProvider} />
        <span className="min-w-0 flex-[0_1_auto] truncate text-foreground">{task.name}</span>
        <RoleTag task={task} />
        <ModelTag task={task} />
        <span className="ml-auto flex-none text-caption text-muted-foreground tabular-nums">
          <ActivityText active={helperActive(task)}>{t(helperStatusLabel(task))}</ActivityText>
        </span>
      </RowButton>
      {helperActive(task) && !readOnly && (
        <Button
          variant="ghost"
          size="xs"
          className="flex-none text-muted-foreground hover:text-foreground"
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
      <ul className="m-0 flex max-h-64 list-none flex-col overflow-y-auto overscroll-contain p-0">
        {roster.running.map(row)}
        {roster.recent.map(row)}
        {roster.earlier.length > 0 && (
          <li className="flex-none">
            <RowButton
              size="sm"
              className="h-8 min-h-8 w-full px-2 py-0 text-caption text-muted-foreground"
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
