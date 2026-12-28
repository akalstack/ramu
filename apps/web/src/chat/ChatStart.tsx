import { useEffect, useRef, useState } from 'react'
import { chatHostBlock } from '@ramu/shared/chat/conversations'
import { issueForHost, issueHome, withIssueLine, withIssueRepository, type ProjectIssue } from '@ramu/shared/issueStart'
import { withHiddenContext } from '@ramu/shared/chat/visibleMessage'
import { flushSync } from 'react-dom'
import type { ChatContextItem } from '@ramu/shared/chat/chatContext'
import type { AgentSettings, Attachment, FileContext } from '@ramu/shared/types'
import { START_CHIP_CLASS } from '@/components/button-classes'
import { Button } from '@/components/desktop-button'
import { CircleDot, X } from '@/icons'
import { StartMark } from '@/components/start-mark'
import { Composer } from '../composer/Composer'
import { ComposerStack } from '../composer/ComposerStack'
import { draftKey, draftStore, loadDraft, saveDraft, saveJsonDraft, useDraftPersistence } from '../composer/drafts'
import { useJsonDraft } from '../composer/useJsonDraft'
import { isAttachmentList } from '../composer/pendingAttachments'
import { uploadsSettled } from '../composer/uploads'
import { isUploading } from '@ramu/shared/outbox'
import { dropMissing } from '../views/agent/lib/waitingSends'
import { withRecalled } from '../composer/pendingThreads'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { useModelSets } from '../models/ModelSets'
import { newThreadFromIssue } from '../NewThread'
import { useHostThreads } from '../work/hostThreads'
import { useInAppChatHosts, useIssueProjectHosts } from '../navigation/SidebarChats'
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
import { IssueNotice } from './IssueNotice'
import { projectIssues, useProjectIssue } from './issueProject'
import { chatSentOn, pickChatHost, useOpenedChat } from './newChat'
import { useWorkspace } from '../workspace/workspace'
import { NEW_CHAT } from '../workspace/workspaceModel'
import { AgentControls } from './AgentControls'
import { ChatContextChip } from './ChatContextDialog'

/** The new chat's text, kept on this device per host until it is sent. */
const DRAFT_KEY = draftKey.newChat(NEW_CHAT)
const FILES_KEY = `${DRAFT_KEY}:files`

/** The repositories and folders picked for the next chat, per host: kept while the window is open, like its text. */
const picked = new Map<string, ChatContextItem[]>()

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

/** Above a new project's message box: Ramu's mark, what to write and what Ramu does with it. */
export function ChatGreeting() {
  useLanguage()
  return (
    <div className="flex flex-col items-center gap-1.5 text-center">
      <StartMark mark={{ kind: 'ramu' }} size={44} />
      <h1 className="m-0 text-hero leading-[1.3] font-semibold tracking-[-0.022em]">
        {t('What do you want to get done?')}
      </h1>
      <p className="m-0 max-w-[540px] text-control text-muted-foreground">
        {t(
          'Ramu plans the work, starts threads in your repositories and keeps track of them. You can also just ask a question.',
        )}
      </p>
    </div>
  )
}

/** The message box styling the start screens share: chat-sized text in a roomier box. */
export const START_COMPOSER_CLASS =
  '[&_.composer_[data-composer-input]]:min-h-[26px] [&_.composer_[data-composer-input]]:p-[2px_4px_6px_0] [&_.composer_[data-composer-input]]:text-chat [&_.composer_[data-composer-input]]:leading-[1.55] [&_.composer_[data-composer-input]]:text-foreground'

/**
 * A new chat with Ramu before its first message: a greeting with the message box under it, in the middle. Nothing
 * exists on the host until the message is sent, so leaving it leaves no empty chat behind; the text waits here for the
 * person to come back. Sending makes the chat, starts its agent and opens it, with the box moving to where the chat
 * keeps it.
 */
export function ChatStart() {
  useLanguage()
  const ws = useWorkspace()
  const host = useHost()
  const [prompt, setPrompt] = useState(() => loadDraft(DRAFT_KEY, draftStore(host.id)))
  const consumeDraft = useDraftPersistence(DRAFT_KEY, prompt, host.id)
  const [attachments, setAttachments] = useJsonDraft<Attachment[]>(
    FILES_KEY,
    host.id,
    [],
    isAttachmentList,
    (files) => files.length === 0,
  )
  const { initialSettings } = useModelSets()
  const [settings, setSettings] = useState<AgentSettings>(initialSettings)
  const chosen = useRef(false)
  useEffect(() => {
    if (!chosen.current) setSettings(initialSettings)
  }, [initialSettings])
  const [works, setWorks] = useState(() => picked.get(host.id) ?? [])
  const [pending, setPending] = useState<StartingThread | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { select } = useHostSelection()
  const computers = useComputers()?.computers ?? []
  const inAppOn = useInAppChatHosts(computers.map((computer) => computer.id))
  const missed = useOpenedChat(host.id, !!prompt.trim() || attachments.length > 0)
  const wanted = computers.find((computer) => computer.id === missed)
  const missing = wanted && chatHostBlock(wanted.status === 'connected', inAppOn(wanted.id))

  const issue = useProjectIssue(host.id)
  const others = useHostThreads(computers.filter((computer) => computer.id !== host.id))
  const takesIssues = useIssueProjectHosts(computers.map((computer) => computer.id))
  const hostName = (id: string) => computers.find((computer) => computer.id === id)?.name ?? t('This host')
  const home =
    issue &&
    issueHome(issue.row, host.id, [
      { host: host.id, online: true, projects: ws.projects },
      ...others.map((entry) => ({
        host: entry.host,
        online: computers.find((computer) => computer.id === entry.host)?.status === 'connected',
        projects: entry.projects,
      })),
    ])
  const pick = (next: ChatContextItem[]) => {
    picked.set(host.id, next)
    setWorks(next)
  }
  const place = (current: ProjectIssue, repositoryId: string) => {
    pick(withIssueRepository(works, current, repositoryId))
    projectIssues.set(host.id, { ...current, placed: repositoryId, replaces: null })
  }
  const found = home?.kind === 'here' ? home.project.id : null
  useEffect(() => {
    if (!issue) return
    if (!issue.filled) {
      setPrompt((current) => withIssueLine(current, issue))
      pick(withIssueRepository(works, issue, found))
      projectIssues.set(host.id, { ...issue, filled: true, placed: found, replaces: null })
    } else if (found && !issue.placed) place(issue, found)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- acts once per issue and once its repository is known here
  }, [issue, found])
  /** Goes on without the issue: its untouched line and the repository added for it leave with it. */
  const dropIssue = () => {
    if (!issue) return
    if (prompt === issue.typed) setPrompt('')
    pick(withIssueRepository(works, { replaces: issue }, null))
    projectIssues.set(host.id, null)
  }

  /** Starts the chat on another host instead: its screen opens there with the message being written. */
  const runOn = (target: string) => {
    pickChatHost(target)
    if (target === host.id) return
    if (issue) {
      projectIssues.set(target, issueForHost(issue, !!prompt.trim()))
      pick(withIssueRepository(works, { replaces: issue }, null))
      projectIssues.set(host.id, null)
    }
    if (prompt.trim()) {
      consumeDraft()
      const store = draftStore(target)
      saveDraft(DRAFT_KEY, withRecalled(loadDraft(DRAFT_KEY, store), prompt), store)
    }
    select(target, { kind: 'new', projectId: NEW_CHAT })
  }

  const send = async (context: FileContext[], files: Attachment[]) => {
    if (pending) return
    const upload = new AbortController()
    const opening: StartingThread = {
      text: prompt,
      attachments: files,
      ...(files.some(isUploading)
        ? {
            back: {
              edit: () => upload.abort(),
              cancel: () => {
                upload.abort()
                dropMissing(files, [])
                setAttachments([])
                setPrompt('')
              },
            },
          }
        : {}),
      sentAt: Date.now(),
      status: t('Starting the agent…'),
      settings,
      messageId: crypto.randomUUID(),
    }
    setError(null)
    moveComposer(() => setPending(opening))
    try {
      const ready = { ...opening, attachments: await uploadsSettled(files, upload.signal), back: undefined }
      setPending(ready)
      await beginChat(ws, host.invoke, ready, {
        context,
        works,
        issue,
        onSent: () => {
          consumeDraft()
          saveJsonDraft(FILES_KEY, host.id, [], () => true)
          setAttachments([])
          projectIssues.set(host.id, null)
          picked.delete(host.id)
        },
      })
      chatSentOn(host.id)
    } catch (cause) {
      moveComposer(() => {
        setPending(null)
        // Taken back by the person, which needs no reason.
        if (!upload.signal.aborted) setError(errorText(cause))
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
          {/* Sits a little above the middle, where the eye lands. */}
          <div className={`m-auto flex w-full max-w-[720px] flex-col gap-4 pb-[10vh] ${START_COMPOSER_CLASS}`}>
            <ChatGreeting />
            <ComposerStack className="chat-composer-glide">
              <ComposerTray className="start-chips">
                {wanted && missing && (
                  <StartNotice>
                    {missing === 'offline'
                      ? t('{0} is offline', { 0: wanted.name })
                      : t('Projects are off on {0}', { 0: wanted.name })}
                  </StartNotice>
                )}
                {issue && home && !issue.placed && (home.kind !== 'unknown' || !works.length) && (
                  <IssueNotice
                    issue={issue}
                    home={home}
                    hostId={host.id}
                    hostName={hostName}
                    onPlace={(id) => place(issue, id)}
                    onStartThere={(target, projectId) => {
                      if (takesIssues(target) !== false) return runOn(target)
                      const { id, url, key, tracker } = issue.row.issue
                      newThreadFromIssue({
                        id,
                        prompt: withHiddenContext(prompt, issue.hidden),
                        host: target,
                        projectId,
                        ...(target === issue.row.host ? {} : { known: { url, key, tracker } }),
                      })
                      select(target, { kind: 'new', projectId })
                    }}
                  />
                )}
                <StartBar>
                  {/* The same bar New thread has above its box: the host the chat runs on, offline hosts and those with chats turned off greyed. */}
                  <RunOnMenu
                    className={START_CHIP_CLASS}
                    onPick={(computer) => runOn(computer.id)}
                    unavailable={(computer) => {
                      const block = chatHostBlock(computer.status === 'connected', inAppOn(computer.id))
                      return block === 'offline' ? t('Offline') : block === 'chats-off' ? t('Projects off') : null
                    }}
                  />
                  <ChatContextChip hostId={host.id} items={works} onChange={pick} />
                  {issue && (
                    <Button
                      variant="ghost"
                      className={START_CHIP_CLASS}
                      title={issue.row.issue.title}
                      aria-label={t('Remove {0}', { 0: issue.row.issue.key })}
                      onClick={dropIssue}
                    >
                      <CircleDot size={13} /> <span className="chip-label">{issue.row.issue.key}</span> <X size={12} />
                    </Button>
                  )}
                </StartBar>
              </ComposerTray>
              <Composer
                autoFocus
                value={prompt}
                onChange={setPrompt}
                attachments={attachments}
                onAttachmentsChange={setAttachments}
                attachmentsDraft={{ key: FILES_KEY, host: host.id }}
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
                placeholder={t('Describe the work, or ask a question')}
                submitLabel="Send"
              />
            </ComposerStack>
            {error && (
              <p role="alert" className="m-0 text-control text-bad">
                {error}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
