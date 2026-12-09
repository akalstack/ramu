import { MorningBriefCard, useCombinedBrief } from './MorningBriefCard'
import { cn } from 'cn'
import { StartMark } from '@/components/start-mark'
import { startMark } from '@ramu/shared/startMark'
import type { StatusKind } from '@ramu/shared/tokens'
import type { RamuTopic } from '@ramu/shared/types'
import { topicNeedsYou } from '@ramu/shared/needsYou'
import { isRamuChat, threadsOfTopic } from '@ramu/shared/workThreads'
import { CHIP_CLASS } from '@/components/button-classes'
import { Button } from '@/components/desktop-button'
import { StatusGlyph } from '@/components/status-glyph'
import { Sparkles } from '@/icons'
import { t, useLanguage } from '../i18n'
import { useNeedsYouItems } from '../needs-you/useNeedsYouItems'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'
import { useRamuTopics } from './topics'

/** What Ramu's chat offers to ask before anything has been said in it; the topic versions name their subject. */
const EVERYTHING_PROMPTS = [
  'What needs me right now?',
  'What did my threads finish today?',
  'Plan my day from what is open.',
  'Start a thread to ',
]
const TOPIC_PROMPTS = ['Where does {0} stand?', 'What should happen next for {0}?', 'Start a thread for {0} to ']

/** The ring a fact that needs the person takes instead of the chip's hairline: amber only on what waits on them. */
const NEED_CHIP_CLASS = 'text-(--need) shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--need)_35%,transparent)]'

/**
 * What is going on in a chat's threads as chips, each opening its section: what waits on the person, what is working,
 * what is ready to review. Everything counts every thread on the host and shows them at its start; a topic counts only
 * its own and shows them in its header.
 */
export function ChatFacts({ topic }: { topic: RamuTopic | null }) {
  useLanguage()
  const host = useHost()
  const ws = useWorkspace()
  const { model, count } = useNeedsYouItems()
  const threads = threadsOfTopic(
    ws.tasks.filter((task) => !isRamuChat(task)),
    topic,
  )
  const working = threads.filter((task) => task.status === 'running').length
  const review = threads.filter((task) => task.status === 'ready-for-review').length
  // Counted as Needs you and the topic list count them, so the three never disagree.
  const waiting = topic ? (topicNeedsYou(model, host.id).topics[topic.id] ?? 0) : count
  const facts: { key: string; status: StatusKind; label: string; open: () => void }[] = [
    ...(waiting
      ? [
          {
            key: 'waiting',
            status: 'needs-you' as const,
            label: t('{0} need you', { 0: waiting }),
            open: () => ws.showSection('needs-you', null),
          },
        ]
      : []),
    ...(working
      ? [
          {
            key: 'working',
            status: 'running' as const,
            label: t('{0} working', { 0: working }),
            open: () => ws.showSection('projects'),
          },
        ]
      : []),
    ...(review
      ? [
          {
            key: 'review',
            status: 'done' as const,
            label: t('{0} ready for review', { 0: review }),
            open: () => ws.showSection('projects'),
          },
        ]
      : []),
  ]
  if (!facts.length) return null
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5" aria-label={t('What is going on')}>
      {facts.map(({ key, status, label, open }) => (
        <Button
          key={key}
          variant="ghost"
          className={cn(CHIP_CLASS, status === 'needs-you' && NEED_CHIP_CLASS)}
          onClick={open}
        >
          <StatusGlyph status={status} size={12} label={null} />
          {label}
        </Button>
      ))}
    </div>
  )
}

/**
 * The start of an empty Ramu chat: who it is with and what it is for, what is going on in Everything (a topic shows
 * that in its header), and right above the message box a few things to ask as chips, each put in the box to edit or
 * send, so the empty screen always has a next step.
 */
export function RamuStart({ taskId, onPrompt }: { taskId: string; onPrompt: (text: string) => void }) {
  useLanguage()
  const host = useHost()
  const ws = useWorkspace()
  const topic = useRamuTopics(host.id).data?.find((entry) => entry.taskId === taskId) ?? null
  // The brief's own line counts what needs the person, finished and runs, so the chips step aside while it shows.
  const brief = useCombinedBrief(topic ? [] : [host.id])
  const threads = threadsOfTopic(
    ws.tasks.filter((task) => !isRamuChat(task)),
    topic,
  )
  const prompts = topic
    ? TOPIC_PROMPTS.map((prompt) => t(prompt, { 0: topic.title }))
    : EVERYTHING_PROMPTS.map((prompt) => t(prompt))
  return (
    // As wide as the message box, so the brief and the chips line up with it.
    <div className="ramu-start mx-auto flex w-full max-w-[calc(var(--chat-column-width)+3rem)] flex-1 flex-col items-center justify-end gap-4 px-6 pb-4 text-center">
      <div className="flex flex-col items-center gap-1.5">
        {/* Who this chat is with: Ramu's logo for the main chat, a topic's emoji or # for a topic. */}
        <StartMark mark={startMark({ kind: 'chat', topic })} size={44} />
        <h2 className="m-0 text-heading font-medium text-foreground">
          {topic ? topic.title : t('What should Ramu look after?')}
        </h2>
        {/* The brief says what is going on, so the line about what the chat is for steps aside to keep it in view. */}
        {!brief && <p className="m-0 text-control text-muted-foreground">{intro(topic, threads.length)}</p>}
      </div>
      {!topic && !brief && <ChatFacts topic={null} />}
      {!topic && <MorningBriefCard hosts={[host.id]} />}
      <div className="flex flex-wrap justify-center gap-1.5" aria-label={t('Things to ask')}>
        {prompts.map((prompt) => (
          <Button
            key={prompt}
            variant="ghost"
            className={cn(CHIP_CLASS, 'max-w-full min-w-0')}
            onClick={() => onPrompt(prompt)}
          >
            <Sparkles size={13} aria-hidden />
            <span className="truncate">{prompt.trim()}</span>
          </Button>
        ))}
      </div>
    </div>
  )
}

/**
 * The start of a New topic draft, drawn as an empty topic's chat starts: the plain # mark, its name to be, and what a
 * topic is for. Nothing is made until its first message is sent, which also names it.
 */
export function TopicDraftStart() {
  useLanguage()
  return (
    <div className="ramu-start mx-auto flex w-full max-w-[640px] flex-1 flex-col items-center justify-end gap-5 px-6 pb-4 text-center">
      <div className="flex flex-col items-center gap-1.5">
        <StartMark mark={startMark({ kind: 'chat', topic: {} })} size={44} />
        <h2 className="m-0 text-heading font-medium text-foreground">{t('New topic')}</h2>
        <p className="m-0 text-control text-muted-foreground">
          {t('A chat kept to this subject. Threads it starts report back here.')}
        </p>
      </div>
    </div>
  )
}

/**
 * Today's morning brief at the top of Ramu's main chat, the one place it shows; a topic's chat has none. Absent before
 * the brief goes out and once it is put away.
 */
export function MainChatBrief({ taskId }: { taskId: string }) {
  const host = useHost()
  const topics = useRamuTopics(host.id)
  if (!topics.data || topics.data.some((entry) => entry.taskId === taskId)) return null
  return (
    <div className="mx-auto w-full max-w-[calc(var(--chat-column-width)+3rem)] px-6 pt-4 pb-2">
      <MorningBriefCard hosts={[host.id]} />
    </div>
  )
}

/** One line under the heading: a topic's own instructions when it has them, else what this chat is for. */
function intro(topic: RamuTopic | null, threads: number): string {
  if (!topic)
    return t(
      'Ask about any project or thread, start work, or plan what comes next. Threads it starts report back here.',
    )
  if (topic.instructions?.trim()) return topic.instructions.trim()
  return threads
    ? t('A chat kept to this subject, with {0} threads of its own.', { 0: threads })
    : t('A chat kept to this subject. Threads it starts report back here.')
}
