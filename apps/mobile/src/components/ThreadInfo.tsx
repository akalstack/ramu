import {
  Archive,
  ArrowRight,
  CalendarClock,
  Copy,
  FileDiff,
  Folder,
  GitBranch,
  GitFork,
  GitMerge,
  GitPullRequest,
  IdCard,
  MessageCircle,
  Pencil,
  Play,
  Server,
  type LucideIcon,
} from '../icons'
import { Linking, View } from 'react-native'
import { copyText } from '../runtime/feedback'
import { showError } from '../runtime/toast'
import { useSay } from '../i18n'
import {
  DELIVERY_STEP_LABELS,
  NEXT_ACTION_LABELS,
  PROGRESS_STEPS,
  nextAction,
  progressStep,
  threadLifecycle,
  type NextAction,
} from '@ramu/shared/chat/threadLifecycle'
import { ordinal } from '@ramu/shared/i18n'
import { threadStatus } from '@ramu/shared/chat/threadStatus'
import { useChatCommands } from './ChatActions'
import { useStore } from '../runtime/store'
import { providerNames, STANDALONE, type Chat } from '../runtime/types'
import { font, space } from '../theme'
import { LifecycleChip } from './LifecycleChip'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Sheet, T, type Icon } from './ui'
import { providerMarkIcon } from './Logos'

const STEP_LABELS = { running: 'Running', verified: 'Verified', delivered: 'Delivered' } as const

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
  onReview,
  onThread,
  viewOnly,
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
  /** Opens the thread's changes, for **Review changes**. */
  onReview?: () => void
  /** Opens another thread on this host, such as one in the line to deliver. */
  onThread?: (taskId: string) => void
  viewOnly?: boolean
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
  const commands = useChatCommands(chat)
  const lifecycle = threadLifecycle(
    chat,
    chat.goal ? { ...chat.goal, verifying: !!chat.goal.claim } : chat.goalState,
    chat.lifecycle,
  )
  const step = progressStep(lifecycle)
  const next = viewOnly
    ? null
    : nextAction(lifecycle, !!chat.branch || !!chat.lifecycle?.verified || !!chat.pullRequest)
  const NEXT_ICONS: Record<NextAction, LucideIcon> = {
    answer: MessageCircle,
    reply: MessageCircle,
    continue: Play,
    resume: Play,
    review: FileDiff,
    deliver: GitMerge,
    'open-pr': GitPullRequest,
    archive: Archive,
  }
  const act = (action: NextAction) => {
    if (action === 'review') return onReview?.()
    if (action === 'resume' || action === 'continue') return store.toggleGoal(chat.id)
    if (action === 'open-pr' && lifecycle.delivered?.url) return void Linking.openURL(lifecycle.delivered.url)
    if (action === 'archive') return void commands.toggleArchive()
    if (action === 'deliver')
      void store
        .invoke(chat.computerId, 'threads.deliver', chat.taskId)
        .catch((error: unknown) => showError(error as string, { again: true }))
    // Answer and Reply: the sheet closes onto the thread, where the question or the message box waits; a message
    // resumes a blocked goal.
  }
  const line = chat.delivery
    ? store.chats
        .filter((other) => other.computerId === chat.computerId && other.projectId === chat.projectId && other.delivery)
        .sort((a, b) => a.delivery!.position - b.delivery!.position)
    : []
  const stepOf = (other: typeof chat) =>
    other.delivery!.state === 'landing' && other.delivery!.step
      ? say(DELIVERY_STEP_LABELS[other.delivery!.step])
      : say('In line to deliver · {2}', { 2: ordinal(other.delivery!.position) })
  const row = (icon: Icon, value: string, label: string, onPress?: () => void) => (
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
        {step ? (
          <T size={font.caption} tone="text2" accessibilityLabel={say('Progress: {0}', { 0: say(STEP_LABELS[step]) })}>
            {PROGRESS_STEPS.map((entry, index) => (
              <T
                key={entry}
                size={font.caption}
                tone={entry === step ? undefined : 'text2'}
                weight={entry === step ? '600' : undefined}
              >
                {index ? ' → ' : ''}
                {say(STEP_LABELS[entry])}
              </T>
            ))}
          </T>
        ) : null}
        {status ? (
          <T size={font.caption} tone="text2">
            {[say(status.full, status.values), status.next ? say(status.next) : null].filter(Boolean).join(' · ')}
          </T>
        ) : null}
        {chat.deliveryReturn && !chat.delivery ? (
          <T size={font.caption} tone="need">
            {chat.deliveryReturn.reason === 'conflict'
              ? chat.deliveryReturn.owner
                ? say('Delivering conflicts with "{0}"', { 0: chat.deliveryReturn.owner.title })
                : say('Delivering conflicts with main')
              : say('A check failed while delivering')}
            {' · '}
            {chat.deliveryReturn.reason === 'conflict'
              ? say('In {0}: {1}. The thread is fixing it and joins the line again by itself.', {
                  0: chat.deliveryReturn.repo,
                  1: chat.deliveryReturn.files.slice(0, 5).join(', '),
                })
              : say('{0} failed in {1}. The thread is fixing it and joins the line again by itself.', {
                  0: chat.deliveryReturn.command ?? '',
                  1: chat.deliveryReturn.repo,
                })}
          </T>
        ) : null}
      </View>
      {next ? (
        <SheetGroup>
          <SheetOption
            key="next"
            icon={NEXT_ICONS[next]}
            title={say(NEXT_ACTION_LABELS[next])}
            onPress={then(() => act(next))}
          />
        </SheetGroup>
      ) : null}
      {line.length ? (
        <SheetGroup title={say('Line to deliver')}>
          {line.map((other) => (
            <SheetOption
              key={other.id}
              icon={other.id === chat.id ? GitMerge : ArrowRight}
              title={`${other.delivery!.position}. ${other.title}`}
              help={stepOf(other)}
              onPress={other.id === chat.id || !onThread ? undefined : then(() => onThread(other.taskId))}
            />
          ))}
        </SheetGroup>
      ) : null}
      {chat.deliveryReturn?.owner && !chat.delivery && onThread ? (
        <SheetGroup>
          <SheetOption
            key="owner"
            icon={GitFork}
            title={say('Open thread')}
            help={chat.deliveryReturn.owner.title}
            onPress={then(() => onThread(chat.deliveryReturn!.owner!.taskId))}
          />
        </SheetGroup>
      ) : null}
      <SheetGroup>
        {row(Server, `${host.name} · ${host.status}`, say('Host'))}
        {chat.projectId !== STANDALONE && project
          ? row(Folder, identity ? `${project} · ${identity}` : project, say('Project'))
          : row(Folder, say('Standalone'), say('Project'))}
        {chat.projectId !== STANDALONE && branch
          ? row(GitBranch, branch, worktree ? say('Branch, in its own worktree') : say('Branch'))
          : null}
        {row(
          providerMarkIcon(chat.provider),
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
