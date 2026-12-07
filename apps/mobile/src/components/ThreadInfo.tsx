import { Bot, CalendarClock, Copy, Folder, GitBranch, GitFork, IdCard, Pencil, Server, type LucideIcon } from '../icons'
import { View } from 'react-native'
import { copyText } from '../runtime/feedback'
import { useSay } from '../i18n'
import { threadStatus } from '@ramu/shared/chat/threadStatus'
import { useStore } from '../runtime/store'
import { providerNames, STANDALONE, type Chat } from '../runtime/types'
import { font, space } from '../theme'
import { LifecycleChip } from './LifecycleChip'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Sheet, T } from './ui'

/**
 * What the title of a thread opens: where it runs and works, on what, and since when, in one place. The bar under the
 * title keeps only the line that tells threads apart; everything else about the thread is one tap away here.
 */
export function ThreadInfoSheet({
  chat,
  open,
  onClose,
  host,
  project,
  identity,
  branch,
  worktree,
  onRename,
  onOrigin,
}: {
  chat: Chat
  open: boolean
  onClose: () => void
  host: { name: string; status: string }
  project?: string
  identity?: string
  branch?: string
  /** The thread works in a worktree of its own rather than the project's checkout. */
  worktree?: boolean
  onRename?: () => void
  /** Opens the thread an agent started this one from, when it is on this phone. */
  onOrigin?: () => void
}) {
  const say = useSay()
  const store = useStore()
  const status = threadStatus(chat, false, chat.goal && { ...chat.goal, verifying: !!chat.goal.claim })
  const model = store.catalogs[chat.computerId]
    ?.flatMap((catalog) => catalog.models)
    .find((entry) => entry.provider === chat.provider && entry.id === chat.model)
  const effort = chat.settings?.effort ?? chat.effort
  const when = (at: number) =>
    new Date(at).toLocaleString(store.language === 'id' ? 'id-ID' : undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    })
  // Each row closes the sheet before it acts, as every other sheet's options do.
  const then = (act?: () => void) =>
    act
      ? () => {
          onClose()
          setTimeout(act, 300)
        }
      : undefined
  const row = (icon: LucideIcon, value: string, label: string, onPress?: () => void) => (
    <SheetOption key={label} icon={icon} title={value} help={label} onPress={onPress} />
  )
  return (
    <Sheet open={open} onClose={onClose} title={say('Thread details')}>
      <View style={{ paddingHorizontal: space.l + 4, paddingTop: space.s, gap: space.xs }}>
        <T weight="600" selectable>
          {chat.title}
        </T>
        <View style={{ flexDirection: 'row' }}>
          <LifecycleChip chat={chat} />
        </View>
        {status ? (
          <T size={font.caption} tone="muted">
            {[say(status.full, status.values), status.next ? say(status.next) : null].filter(Boolean).join(' · ')}
          </T>
        ) : null}
      </View>
      <SheetGroup>
        {row(Server, `${host.name} · ${host.status}`, say('Host'))}
        {chat.projectId !== STANDALONE && project
          ? row(Folder, identity ? `${project} · ${identity}` : project, say('Project'))
          : row(Folder, say('Standalone'), say('Project'))}
        {chat.projectId !== STANDALONE && branch
          ? row(GitBranch, branch, worktree ? say('Branch, in its own worktree') : say('Branch'))
          : null}
        {row(
          Bot,
          [model?.name ?? (chat.model || providerNames[chat.provider]), effort].filter(Boolean).join(' · '),
          say('Model'),
        )}
      </SheetGroup>
      <SheetGroup>
        {chat.startedFrom
          ? row(
              GitFork,
              chat.startedFrom.title ?? say('another thread'),
              chat.startedFrom.host
                ? say('Started by an agent on {0}', { 0: chat.startedFrom.host })
                : say('Started from'),
              then(onOrigin),
            )
          : null}
        {row(CalendarClock, when(chat.createdAt), say('Created'))}
        {row(IdCard, chat.taskId, say('Thread ID'))}
      </SheetGroup>
      <SheetGroup>
        {onRename ? <SheetOption key="rename" icon={Pencil} title={say('Rename')} onPress={then(onRename)} /> : null}
        <SheetOption
          key="copy"
          icon={Copy}
          title={say('Copy thread ID')}
          onPress={() => {
            onClose()
            void copyText(chat.taskId)
          }}
        />
      </SheetGroup>
    </Sheet>
  )
}
