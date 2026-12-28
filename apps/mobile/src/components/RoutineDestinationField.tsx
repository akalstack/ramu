import { projectIcon } from './ProjectMark'
import { useState } from 'react'
import { destinationChoices, destinationNote, routineDestination } from '@ramu/shared/routineDestination'
import { isConversation } from '@ramu/shared/chat/conversations'
import { matchesWords } from '@ramu/shared/search/matchWords'
import type { Routine } from '@ramu/shared/types'
import { ChevronDown, ThreadGlyph } from '../icons'
import { scoped, useStore } from '../runtime/store'
import { STANDALONE, type Chat } from '../runtime/types'
import { useSay } from '../i18n'
import { font, radius, space, useTheme } from '../theme'
import { Row, Sheet, T } from './ui'
import { SheetGroup, SheetOption } from './SheetOptions'

/** A long group draws this many until the search narrows it. */
const SHOWN = 40

/** The chat or thread a routine sends into: a row naming it, which opens a searchable list of the host's open ones. */
export function RoutineDestinationField({
  computerId,
  routine,
  onPick,
}: {
  computerId: string
  routine: Pick<Routine, 'targetTaskId' | 'destination'>
  /** The chosen thread, with its project by the host's own id. */
  onPick: (task: { id: string; projectId: string; workspaceId: string | null }) => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const value = routine.targetTaskId
  const tasks = store.chats.filter((entry) => entry.computerId === computerId)
  const current = tasks.find((entry) => entry.taskId === value)
  const destination = routineDestination(routine, current)
  const note = destinationNote(destination)
  const where = (chat: Chat) =>
    isConversation(chat)
      ? chat.channel!.inApp
        ? null
        : chat.channel!.name
      : chat.projectId === STANDALONE
        ? say('No repository')
        : store.projects.find((project) => project.id === chat.projectId)?.name
  const match = (chat: Chat) => matchesWords(`${chat.title} ${where(chat) ?? ''}`, query)
  const choices = destinationChoices(tasks)
  const groups = [
    { title: say('Projects'), list: choices.chats.filter(match) },
    { title: say('Threads'), list: choices.threads.filter(match) },
  ]
  const close = () => {
    setOpen(false)
    setQuery('')
  }
  const pick = (chat: Chat) => {
    close()
    onPick({
      id: chat.taskId,
      projectId: chat.projectId === STANDALONE ? STANDALONE : chat.projectId.slice(scoped(computerId, '').length),
      workspaceId: chat.workspaceId,
    })
  }
  return (
    <>
      <Row
        accessibilityRole="button"
        accessibilityLabel={say('Project or thread')}
        onPress={() => setOpen(true)}
        style={{ backgroundColor: c.raised2, borderRadius: radius.m, paddingVertical: space.s }}
      >
        <T weight="500" numberOfLines={1} style={{ flex: 1 }} tone={value ? 'text' : 'text2'}>
          {value ? (destination?.title ?? say('Deleted project or thread')) : say('Choose a project or thread')}
        </T>
        <ChevronDown size={16} color={c.text2} />
      </Row>
      <T size={font.control} tone={note ? 'bad' : 'text2'} accessibilityRole={note ? 'alert' : undefined}>
        {note ? say(note) : say('Each run sends the message there, with its agent and settings.')}
      </T>
      <Sheet
        open={open}
        onClose={close}
        title={say('Project or thread')}
        search={{ value: query, onChangeText: setQuery, placeholder: say('Search projects and threads…') }}
      >
        {groups.map(({ title, list }) =>
          list.length ? (
            <SheetGroup
              key={title}
              title={title}
              footer={list.length > SHOWN ? say('Search to find more threads') : undefined}
            >
              {list.slice(0, SHOWN).map((chat) => (
                <SheetOption
                  key={chat.id}
                  icon={isConversation(chat) ? projectIcon(chat) : ThreadGlyph}
                  title={chat.title}
                  help={[where(chat), chat.doneAt ? say('Done') : null].filter(Boolean).join(' · ') || undefined}
                  selected={chat.taskId === value}
                  onPress={() => pick(chat)}
                />
              ))}
            </SheetGroup>
          ) : null,
        )}
        {groups.every((group) => !group.list.length) ? (
          <T tone="text2" style={{ padding: space.l + 4 }}>
            {query ? say('No matches') : say('No projects or threads yet')}
          </T>
        ) : null}
      </Sheet>
    </>
  )
}
