import type { RamuTopic } from '@ramu/shared/types'
import { ChevronDown } from '@/icons'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { t, useLanguage } from '../i18n'
import { Menu } from '../Menu'
import { useWorkspace } from '../workspace/workspace'
import { useTopicMenu } from './TopicTabs'
import { showTopicDetails, TopicDetails, TopicIcon, TopicMark, useTopicDetails } from './TopicSettings'

/**
 * A topic's own row above its chat: its emoji and name as a title menu with the same actions as its row in Ramu's
 * list, then its default project. Topic details open under the title.
 */
export function TopicHeader({ topic }: { topic: RamuTopic }) {
  useLanguage()
  const ws = useWorkspace()
  const { items, dialogs } = useTopicMenu(topic)
  const details = useTopicDetails()
  const open = details?.topicId === topic.id && items.length > 0
  const project = topic.projects[0]
  const title = (
    <>
      <span className="flex size-5 flex-none items-center justify-center text-[15px] leading-none" aria-hidden="true">
        <TopicIcon goal={ws.task(topic.taskId)?.goalState?.status === 'active'}>
          {topic.icon || <TopicMark topic={topic} />}
        </TopicIcon>
      </span>
      <span className="min-w-0 truncate text-control font-medium text-foreground">{topic.title}</span>
      {items.length > 0 && <ChevronDown size={14} className="flex-none text-muted-foreground" aria-hidden="true" />}
    </>
  )
  return (
    <div className="relative flex h-11 flex-none items-center gap-2 border-b border-(--line) px-3">
      {items.length ? (
        <Menu
          label={t('Topic options')}
          icon={title}
          items={items}
          className="flex h-7 min-w-0 items-center gap-1.5 rounded-(--radius-s) border-transparent bg-transparent px-1.5 hover:bg-hover aria-expanded:bg-hover"
        />
      ) : (
        <h2 className="m-0 flex min-w-0 items-center gap-1.5 px-1.5">{title}</h2>
      )}
      {project && (
        <span className="min-w-0 truncate text-caption text-muted-foreground" title={t('Default project')}>
          {project.name}
        </span>
      )}
      <Popover open={open} onOpenChange={(next) => !next && showTopicDetails(null)}>
        {/* The details hang from the title; the menu opens them, so this anchor takes no clicks or focus. */}
        <PopoverTrigger
          nativeButton={false}
          tabIndex={-1}
          aria-hidden="true"
          render={<span className="pointer-events-none absolute bottom-1 left-4 size-0" />}
        />
        <PopoverContent
          align="start"
          sideOffset={6}
          aria-label={t('Topic details')}
          className="w-[440px] max-w-[calc(100vw-24px)] gap-0 rounded-(--radius-m) border border-edge bg-card p-4 text-control text-foreground shadow-(--shadow-float) ring-0"
        >
          {open && <TopicDetails topic={topic} focus={details.focus} onClose={() => showTopicDetails(null)} />}
        </PopoverContent>
      </Popover>
      {dialogs}
    </div>
  )
}
