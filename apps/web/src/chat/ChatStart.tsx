import { useEffect, useRef, useState } from 'react'
import { chatHostBlock } from '@ramu/shared/chat/conversations'
import { chatGreeting, chatStarters } from '@ramu/shared/chat/chatStart'
import { flushSync } from 'react-dom'
import type { AgentSettings, Attachment, FileContext } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { CHIP_CLASS, START_CHIP_CLASS } from '@/components/button-classes'
import { StartMark } from '@/components/start-mark'
import { Composer } from '../composer/Composer'
import { focusComposer } from '../composer/ComposerInput'
import { ComposerStack } from '../composer/ComposerStack'
import { draftKey, draftStore, loadDraft, saveDraft, useDraftPersistence } from '../composer/drafts'
import { withRecalled } from '../composer/pendingThreads'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { useModelSets } from '../models/ModelSets'
import { useInAppChatHosts } from '../navigation/SidebarChats'
import { StartingThreadView } from '../views/agent/components/StartingThread'
import { useComputers } from '../workspace/computers'
import { useHost } from '../workspace/HostProvider'
import { useHostSelection } from '../workspace/HostSelection'
import { RunOnMenu } from '../workspace/RunOnMenu'
import { StartBar } from '../workspace/StartBar'
import { ComposerTray } from '../composer/ComposerTray'
import { StartNotice } from '../composer/StartNotice'
import { reducedMotion } from '../workspace/panelMotion'
import type { StartingThread } from '../workspace/startingThreads'
import { beginChat } from './beginChat'
import { chatSentOn, pickChatHost, useOpenedChat } from './newChat'
import { useWorkspace } from '../workspace/workspace'
import { NEW_CHAT } from '../workspace/workspaceModel'
import { AgentControls } from './AgentControls'

/** The new chat's text, kept on this device per host until it is sent. */
const DRAFT_KEY = draftKey.newChat(NEW_CHAT)

/** Sends still gliding: a failed send starts a second move before the first has ended. */
let moving = 0

/** Same-document view transition: the box glides from the middle to the thread's place instead of jumping there. */
function moveComposer(update: () => void) {
  const doc = document as Document & { startViewTransition?: (callback: () => void) => { finished: Promise<void> } }
  if (!doc.startViewTransition || reducedMotion()) return update()
  // Named only while it moves: a named box keeps the blur of its menus from reaching the page behind them.
  const root = document.documentElement
  moving++
  root.dataset.composerMoving = ''
  const settled = () => {
    if (!--moving) delete root.dataset.composerMoving
  }
  const { finished } = doc.startViewTransition(() => flushSync(update))
  void finished.then(settled, settled)
}

/** Above an empty chat's message box: Ramu's mark, a greeting for the time of day and what a chat can do. */
export function ChatGreeting() {
  useLanguage()
  const [hour] = useState(() => new Date().getHours())
  return (
    <div className="flex flex-col items-center gap-1.5 text-center">
      <StartMark mark={{ kind: 'ramu' }} size={44} />
      <h1 className="m-0 text-hero leading-[1.3] font-semibold tracking-[-0.022em]">{chatGreeting(hour, t)}</h1>
      <p className="m-0 max-w-[540px] text-control text-muted-foreground">
        {t('Ask a question, start work in a project, review pull requests or check on your threads.')}
      </p>
    </div>
  )
}

/** The message box styling the start screens share: chat-sized text in a roomier box. */
export const START_COMPOSER_CLASS =
  '[&_.composer_[data-composer-input]]:min-h-[26px] [&_.composer_[data-composer-input]]:p-[2px_4px_6px_0] [&_.composer_[data-composer-input]]:text-chat [&_.composer_[data-composer-input]]:leading-[1.55] [&_.composer_[data-composer-input]]:text-foreground'

/**
 * A new chat with Ramu before its first message: a greeting, the message box in the middle and a few starting points
 * that fill it. Nothing exists on the host until the message is sent, so leaving it leaves no empty chat behind; the
 * text waits here for the person to come back. Sending makes the chat, starts its agent and opens it, with the box
 * moving to where the chat keeps it.
 */
export function ChatStart() {
  useLanguage()
  const ws = useWorkspace()
  const host = useHost()
  const [prompt, setPrompt] = useState(() => loadDraft(DRAFT_KEY, draftStore(host.id)))
  const consumeDraft = useDraftPersistence(DRAFT_KEY, prompt, host.id)
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const { initialSettings } = useModelSets()
  const [settings, setSettings] = useState<AgentSettings>(initialSettings)
  const chosen = useRef(false)
  useEffect(() => {
    if (!chosen.current) setSettings(initialSettings)
  }, [initialSettings])
  const [pending, setPending] = useState<StartingThread | null>(null)
  const [error, setError] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const starters = chatStarters(ws.tasks, ws.projects, t)
  const { select } = useHostSelection()
  const computers = useComputers()?.computers ?? []
  const inAppOn = useInAppChatHosts(computers.map((computer) => computer.id))
  const missed = useOpenedChat(host.id, !!prompt.trim() || attachments.length > 0)
  const wanted = computers.find((computer) => computer.id === missed)
  const missing = wanted && chatHostBlock(wanted.status === 'connected', inAppOn(wanted.id))

  /** Starts the chat on another host instead: its screen opens there with the message being written. */
  const runOn = (target: string) => {
    pickChatHost(target)
    if (target === host.id) return
    if (prompt.trim()) {
      consumeDraft()
      const store = draftStore(target)
      saveDraft(DRAFT_KEY, withRecalled(loadDraft(DRAFT_KEY, store), prompt), store)
    }
    select(target, { kind: 'new', projectId: NEW_CHAT })
  }

  const fill = (text: string) => {
    setPrompt(text)
    requestAnimationFrame(() => focusComposer(box.current, text.length))
  }

  const send = async (context: FileContext[]) => {
    if (pending) return
    const opening: StartingThread = {
      text: prompt,
      attachments,
      sentAt: Date.now(),
      status: t('Starting the agent…'),
      settings,
      messageId: crypto.randomUUID(),
    }
    setError(null)
    moveComposer(() => setPending(opening))
    try {
      await beginChat(ws, host.invoke, opening, { context, onSent: consumeDraft })
      chatSentOn(host.id)
    } catch (cause) {
      moveComposer(() => {
        setPending(null)
        setError(errorText(cause))
      })
    }
  }

  return (
    <div className="chat-start flex h-full w-full min-h-0 min-w-0 flex-col">
      {pending ? (
        <div className="flex flex-1 min-h-0 min-w-0 flex-col chat-composer-glide">
          <StartingThreadView thread={pending} />
        </div>
      ) : (
        <div className="flex flex-1 min-h-0 overflow-auto p-[0_24px_24px]">
          {/* Sits a little above the middle, where the eye lands, and keeps the box still while starting points wrap. */}
          <div className={`m-auto flex w-full max-w-[720px] flex-col gap-4 pb-[10vh] ${START_COMPOSER_CLASS}`}>
            <ChatGreeting />
            <ComposerStack ref={box} className="chat-composer-glide">
              <ComposerTray className="start-chips">
                {wanted && missing && (
                  <StartNotice>
                    {missing === 'offline'
                      ? t('{0} is offline', { 0: wanted.name })
                      : t('Chats are off on {0}', { 0: wanted.name })}
                  </StartNotice>
                )}
                <StartBar>
                  {/* The same bar New thread has above its box: the host the chat runs on, offline hosts and those with chats turned off greyed. A chat has no project, so no project chip. */}
                  <RunOnMenu
                    className={START_CHIP_CLASS}
                    onPick={(computer) => runOn(computer.id)}
                    unavailable={(computer) => {
                      const block = chatHostBlock(computer.status === 'connected', inAppOn(computer.id))
                      return block === 'offline' ? t('Offline') : block === 'chats-off' ? t('Chats off') : null
                    }}
                  />
                </StartBar>
              </ComposerTray>
              <Composer
                autoFocus
                value={prompt}
                onChange={setPrompt}
                attachments={attachments}
                onAttachmentsChange={setAttachments}
                controls={
                  <AgentControls
                    settings={settings}
                    onChange={(next) => {
                      chosen.current = true
                      setSettings(next)
                    }}
                  />
                }
                onSubmit={send}
                placeholder={t('Ask Ramu anything')}
                submitLabel="Send"
              />
            </ComposerStack>
            {error && (
              <p role="alert" className="m-0 text-control text-bad">
                {error}
              </p>
            )}
            <div role="group" aria-label={t('Starting points')} className="flex flex-wrap justify-center gap-1.5">
              {starters.map((starter) => (
                <Button
                  key={starter.key}
                  variant="ghost"
                  size="sm"
                  className={CHIP_CLASS}
                  title={starter.text}
                  onClick={() => fill(starter.text)}
                >
                  {starter.label}
                </Button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
