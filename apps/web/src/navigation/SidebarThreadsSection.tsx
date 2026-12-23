import { useId, useSyncExternalStore, type ReactNode } from 'react'
import type { Task } from '@ramu/shared/types'
import { chatsAttention } from '@ramu/shared/chat/conversations'
import { workGroup } from '@ramu/shared/workGroups'
import { Button } from '@/components/desktop-button'
import { Row } from '@/components/list-row'
import { StatusGlyph } from '@/components/status-glyph'
import { Plus } from '@/icons'
import { deviceStorage } from '../deviceStorage'
import { t, useLanguage } from '../i18n'
import { ICON_BUTTON_CLASS } from '../sidebar/projects/constants'
import { SectionHead } from '../sidebar/projects/SectionHead'
import { useRevealOnArrival } from './folds'

/** Whether a sidebar section is folded, remembered under `key` on this device across windows and restarts. */
export function useSectionFolded(key: string): [boolean, (folded: boolean) => void] {
  const folded = useSyncExternalStore(
    (listener) => deviceStorage.subscribe((changed) => changed === key && listener()),
    () => deviceStorage.getItem(key) === '1',
    () => false,
  )
  return [folded, (next) => (next ? deviceStorage.setItem(key, '1') : deviceStorage.removeItem(key))]
}

const FOLDED_KEY = 'ramu.threads-folded'

/**
 * The Threads section under Chats: project work that no listed chat started, under its own heading with a fold and a
 * "+" that opens New thread. Folded, the heading carries a status mark while a thread needs the person or runs. With
 * nothing to list it offers Start a thread, or says that nothing matches while the list is narrowed.
 */
export function SidebarThreadsSection({
  tasks,
  selected,
  quiet,
  newThreadLabel,
  onNewThread,
  children,
}: {
  /** The threads the section lists, for its empty state and the folded heading's mark. */
  tasks: readonly Task[]
  /** The thread on screen. */
  selected: string | null
  /** Filtering: no Start a thread row. */
  quiet: boolean
  /** The "+" button's name and tooltip: New thread with its shortcut. */
  newThreadLabel: string
  onNewThread: () => void
  children: ReactNode
}) {
  useLanguage()
  const [folded, setFolded] = useSectionFolded(FOLDED_KEY)
  const body = useId()
  const current = folded && tasks.some((task) => task.id === selected)
  useRevealOnArrival(selected, current, () => setFolded(false))
  const attention = chatsAttention(tasks, (task) => workGroup(task, task.goalState))
  return (
    <div className="flex flex-col" aria-label={t('Threads')} role="group">
      <SectionHead
        title={t('Threads')}
        open={!folded}
        current={current}
        onToggle={() => setFolded(!folded)}
        controls={body}
      >
        {folded && attention && (
          <StatusGlyph
            status={attention}
            size={12}
            label={attention === 'needs-you' ? t('A thread needs you') : t('A thread is working')}
          />
        )}
        <Button
          variant="ghost"
          size="icon-xs"
          className={ICON_BUTTON_CLASS}
          aria-label={newThreadLabel}
          onClick={onNewThread}
        >
          <Plus size={14} />
        </Button>
      </SectionHead>
      {!folded && (
        <div id={body} className="flex flex-col gap-0.5">
          {children}
          {tasks.length === 0 &&
            (quiet ? (
              <p className="m-0 px-2 py-1 text-caption text-muted-foreground">{t('No threads match these filters')}</p>
            ) : (
              <Row
                height="nav"
                lead={<Plus size={14} aria-hidden />}
                title={t('Start a thread')}
                className="hover:bg-(--row-hover) [&_.row-title]:text-muted-foreground"
                onClick={onNewThread}
              />
            ))}
        </div>
      )}
    </div>
  )
}
