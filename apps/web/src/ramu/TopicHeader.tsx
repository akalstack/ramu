import { useEffect } from 'react'
import { ProjectIcon } from '../components/project-icon'
import type { RamuTopic } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { ChevronDown, PanelRight } from '@/icons'
import { formatKeys } from '../commands'
import { t, useLanguage } from '../i18n'
import { Menu } from '../Menu'
import { GHOST_ICON_BUTTON_CLASS } from '@/components/button-classes'
import { useWorkspace } from '../workspace/workspace'
import { useHost } from '../workspace/HostProvider'
import { NewThreadMenu } from '../work/NewThreadMenu'
import { ChatFacts } from './RamuStart'
import { useTopicMenu } from './TopicTabs'
import { showTopicDetails, TopicIcon, TopicMark, useTopicDetails } from './TopicSettings'

/**
 * A topic's own bar above its chat: its emoji and name as a title menu with the same actions as its row in Ramu's
 * list, its default project, what is going on in its threads as chips, and the toggle for its details beside the chat
 * (⌘\, as a thread's inspector).
 */
export function TopicHeader({ topic }: { topic: RamuTopic }) {
  useLanguage()
  const ws = useWorkspace()
  const host = useHost()
  const { items, dialogs } = useTopicMenu(topic)
  const details = useTopicDetails()
  const open = details?.topicId === topic.id
  const toggle = () => showTopicDetails(open ? null : topic.id, null)
  // ⌘\ is the inspector's key everywhere; over a topic it opens the topic's details.
  useEffect(() => {
    const onToggle = () => showTopicDetails(open ? null : topic.id, null)
    window.addEventListener('ramu:toggle-inspector', onToggle)
    return () => window.removeEventListener('ramu:toggle-inspector', onToggle)
  }, [open, topic.id])
  const project = topic.projects[0]
  const title = (
    <>
      <span className="flex size-5 flex-none items-center justify-center text-[15px] leading-none" aria-hidden="true">
        <TopicIcon goal={ws.task(topic.taskId)?.goalState?.status === 'active'}>
          {topic.icon || <TopicMark topic={topic} />}
        </TopicIcon>
      </span>
      <span className="min-w-0 truncate text-body font-semibold text-foreground">{topic.title}</span>
      {items.length > 0 && <ChevronDown size={14} className="flex-none text-muted-foreground" aria-hidden="true" />}
    </>
  )
  return (
    <div className="topic-header flex h-12 flex-none items-center gap-2 border-b border-(--line) pr-3 pl-2.5">
      {items.length ? (
        <Menu
          label={t('Topic options')}
          icon={title}
          items={items}
          className="flex h-8 min-w-0 items-center gap-2 rounded-(--radius-m) border-transparent bg-(--selected) pr-2 pl-1.5 hover:bg-hover aria-expanded:bg-hover"
        />
      ) : (
        <h2 className="m-0 flex min-w-0 items-center gap-2 px-1.5">{title}</h2>
      )}
      {project && (
        <span
          className="flex min-w-0 items-center gap-1.5 text-control text-muted-foreground"
          title={t('Default project')}
        >
          <ProjectIcon project={project} size={16} />
          <span className="truncate">{project.name}</span>
        </span>
      )}
      <span className="flex-1" />
      <ChatFacts topic={topic} />
      <NewThreadMenu
        defaultProject={project && { host: project.host ?? host.id, projectId: project.id, name: project.name }}
        chat={{ host: host.id, topicId: topic.id }}
      />
      <Button
        variant="ghost"
        size="icon-xs"
        className={`${GHOST_ICON_BUTTON_CLASS} inspector-toggle aria-pressed:bg-hover aria-pressed:text-foreground`}
        aria-pressed={open}
        aria-label={t('Topic details')}
        title={`${t('Topic details')} (${formatKeys('mod+\\')})`}
        onClick={toggle}
      >
        <PanelRight size={14} />
      </Button>
      {dialogs}
    </div>
  )
}
