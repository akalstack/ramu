import { StartMark } from '@/components/start-mark'
import { startMark } from '@ramu/shared/startMark'
import type { RamuTopic } from '@ramu/shared/types'
import { topicNeedsYou } from '@ramu/shared/needsYou'
import { isRamuChat, threadsOfTopic } from '@ramu/shared/workThreads'
import { Button } from '@/components/desktop-button'
import { CircleAlert, Eye, LoaderCircle, Sparkles, type LucideIcon } from '@/icons'
import { t, useLanguage } from '../i18n'
import { useNeedsYouModel } from '../needs-you/useNeedsYou'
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

/**
 * The start of an empty Ramu chat: in Everything, what is going on (what waits on the person, what is working, what
 * is ready to review), each opening its section; in a topic, its instructions and threads. Below, a few things to ask,
 * each put in the message box to edit or send, so the empty screen always has a next step.
 */
export function RamuStart({ taskId, onPrompt }: { taskId: string; onPrompt: (text: string) => void }) {
  useLanguage()
  const host = useHost()
  const ws = useWorkspace()
  const topic = useRamuTopics(host.id).data?.find((entry) => entry.taskId === taskId) ?? null
  const { model } = useNeedsYouModel({ everyHost: true })
  const threads = threadsOfTopic(
    ws.tasks.filter((task) => !isRamuChat(task)),
    topic,
  )
  const working = threads.filter((task) => task.status === 'running').length
  const review = threads.filter((task) => task.status === 'ready-for-review').length
  // Counted as Needs you and the topic list count them, so the three never disagree.
  const waiting = topic ? (topicNeedsYou(model, host.id).topics[topic.id] ?? 0) : model.needsYou
  const facts: { key: string; Icon: LucideIcon; label: string; tone?: string; open: () => void }[] = [
    ...(waiting
      ? [
          {
            key: 'waiting',
            Icon: CircleAlert,
            label: t('{0} need you', { 0: waiting }),
            tone: 'text-bad',
            open: () => ws.showSection('needs-you', null),
          },
        ]
      : []),
    ...(working
      ? [
          {
            key: 'working',
            Icon: LoaderCircle,
            label: t('{0} working', { 0: working }),
            open: () => ws.showSection('projects'),
          },
        ]
      : []),
    ...(review
      ? [
          {
            key: 'review',
            Icon: Eye,
            label: t('{0} ready for review', { 0: review }),
            open: () => ws.showSection('projects'),
          },
        ]
      : []),
  ]
  const prompts = topic
    ? TOPIC_PROMPTS.map((prompt) => t(prompt, { 0: topic.title }))
    : EVERYTHING_PROMPTS.map((prompt) => t(prompt))
  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col justify-end gap-5 px-6 pb-6">
      <div className="flex flex-col items-start gap-1.5">
        {/* Who this chat is with: Ramu's logo for the main chat, a topic's emoji or # for a topic. */}
        <StartMark mark={startMark({ kind: 'chat', topic })} size={44} />
        <h2 className="m-0 text-heading font-medium text-foreground">
          {topic ? topic.title : t('What should Ramu look after?')}
        </h2>
        <p className="m-0 text-control text-muted-foreground">{intro(topic, threads.length)}</p>
      </div>
      {facts.length > 0 && (
        <div className="flex flex-wrap gap-1.5" aria-label={t('What is going on')}>
          {facts.map(({ key, Icon, label, tone, open }) => (
            <Button key={key} variant="secondary" size="sm" className="gap-1.5" onClick={open}>
              <Icon size={13} className={tone} aria-hidden />
              {label}
            </Button>
          ))}
        </div>
      )}
      <div className="flex flex-col gap-1" aria-label={t('Things to ask')}>
        {prompts.map((prompt) => (
          <Button
            key={prompt}
            variant="ghost"
            size="sm"
            className="justify-start gap-2 text-soft"
            onClick={() => onPrompt(prompt)}
          >
            <Sparkles size={13} className="text-muted-foreground" aria-hidden />
            {prompt.trim()}
          </Button>
        ))}
      </div>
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
