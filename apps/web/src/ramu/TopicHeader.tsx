import type { RamuTopic } from '@ramu/shared/types'
import { isChannelTopic } from '@ramu/shared/topicList'
import { ChevronDown, Hash, MessagesSquare } from '@/icons'
import { t, useLanguage } from '../i18n'
import { Menu } from '../Menu'
import { useTopicMenu } from './TopicTabs'

/**
 * A topic's own row above its chat: its icon and name as a title menu with the same actions as its row in Ramu's list,
 * then its default project.
 */
export function TopicHeader({ topic }: { topic: RamuTopic }) {
  useLanguage()
  const { items, dialogs } = useTopicMenu(topic)
  const project = topic.projects[0]
  const title = (
    <>
      <span className="flex size-5 flex-none items-center justify-center text-control" aria-hidden="true">
        {topic.icon ||
          (isChannelTopic(topic) ? (
            <MessagesSquare size={15} className="text-muted-foreground" />
          ) : (
            <Hash size={15} className="text-muted-foreground" />
          ))}
      </span>
      <span className="min-w-0 truncate text-control font-medium text-foreground">{topic.title}</span>
      {items.length > 0 && <ChevronDown size={14} className="flex-none text-muted-foreground" aria-hidden="true" />}
    </>
  )
  return (
    <div className="flex h-11 flex-none items-center gap-2 border-b border-(--line) px-3">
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
      {dialogs}
    </div>
  )
}
