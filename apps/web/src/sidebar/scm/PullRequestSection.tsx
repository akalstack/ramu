import { useEffect, useState } from 'react'
import { StatusGlyph } from '@/components/status-glyph'
import { SERVICE_LINK_TARGET } from '@ramu/shared/browserLinks'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, CircleHelp, GitPullRequest, MessageSquare, PanelRight, Wrench } from '@/icons'
import type {
  AgentSettings,
  ForgeCheck,
  GitStatus,
  PullRequestAutomation,
  PullRequestFeedbackKind,
  PullRequestInfo,
  RepositoryBinding,
} from '@ramu/shared/types'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { Dropdown } from '../../Menu'
import { forgeProblemText, problemOf } from '@ramu/shared/forgeScopes'
import { t } from '../../i18n'
import { keptPullRequestRead } from '../../git/keptPullRequests'
import { ipcQueryKeyOn } from '../../dataQueries'
import { useModelSets } from '../../models/ModelSets'
import { errorText } from '../../workspace/TaskPane'
import { useHostRuntime, useWorkspace } from '../../workspace/workspace'
import { CreatePullRequestDialog } from './CreatePullRequestDialog'
import { creationFor } from '@ramu/shared/pullRequestCreation'
import { PullRequestCreationRow } from '../../git/PullRequestCreationRow'
import { usePullRequestCreations } from '../../git/pullRequestCreations'
import { ForgeAccessPanel } from './ForgeAccessPanel'
import { startCheckoutChat } from './startCheckoutChat'
import { useHost } from '../../workspace/HostProvider'
import { queryInvokerFor } from '../../git/hostQuery'
import { BrandIcon } from '@/components/brand-icon'
import { forgeBrand } from '@ramu/shared/brands'
import { FORGE_NAMES, pullRequestWaitingLine } from '@ramu/shared/pullRequests'
import { repliedText, reviewTurn } from '@ramu/shared/pullRequestAnswers'
import { WatchSwitches } from './WatchSwitches'
import { useFoldChoice } from '../../lib/folds'

const STATE_LABEL: Record<PullRequestInfo['state'], string> = { open: 'Open', closed: 'Closed', merged: 'Merged' }

/** "2 failing, 1 pending, 5 passed", most urgent first. */
function checksSummary(checks: ForgeCheck[]): string {
  const count = (state: ForgeCheck['state']) => checks.filter((check) => check.state === state).length
  return [
    count('failure') && t('{0} failing', { '0': count('failure') }),
    count('pending') && t('{0} pending', { '0': count('pending') }),
    count('success') && t('{0} passed', { '0': count('success') }),
  ]
    .filter(Boolean)
    .join(' · ')
}

function ChecksIcon({ checks }: { checks: ForgeCheck[] }) {
  if (checks.some((check) => check.state === 'failure'))
    return <StatusGlyph status="failed" size={12} label={t('Checks failed')} />
  if (checks.some((check) => check.state === 'pending'))
    return <StatusGlyph status="running" size={12} label={t('Checks running')} />
  return <StatusGlyph status="done" size={12} label={t('Checks passed')} />
}

/**
 * The branch's pull request on GitHub: open one, follow its checks and reviews, and hand failing checks or
 * review comments to an agent in this checkout. Hidden when the repository is not on GitHub.
 */
export function PullRequestSection({
  taskId,
  binding,
  status,
  busy,
  settings,
  reportError,
}: {
  taskId: string
  binding: RepositoryBinding
  status: GitStatus | null
  busy: boolean
  settings: AgentSettings
  reportError: (message: string) => void
}) {
  const ws = useWorkspace()
  const host = useHost()
  const { invoke } = host
  const call = queryInvokerFor(host.id)
  const { on } = useHostRuntime()
  const { initialSettings } = useModelSets()
  const [creating, setCreating] = useState(false)
  const [starting, setStarting] = useState<PullRequestFeedbackKind | null>(null)
  const [watching, setWatching] = useState(false)
  // Closed until the person opens it, for each repository; its heading says when checks fail or changes are asked for.
  const [choice, toggle] = useFoldChoice(`pull-request-card:${binding.repoId}`)
  // Opens on what this device last saw for the branch, then reads it again. While open and the window is in front it is
  // read every 30 seconds and on coming back to the window; the host shares one read between views and announces
  // pushes and `gh pr` commands itself (forge:changed). A merged or closed one is not polled.
  const query = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'forge.pullRequest', taskId, binding.repoId, status?.branch ?? null),
    queryFn: () => call('forge.pullRequest', taskId, binding.repoId),
    ...keptPullRequestRead(host.id, 'forge.pullRequest', taskId, binding.repoId, status?.branch ?? null),
    enabled: !!status?.remote,
    refetchOnWindowFocus: true,
    refetchInterval: (current) =>
      current.state.data?.pullRequest?.state === 'open' && document.hasFocus() ? 30_000 : false,
  })
  const branchInfo = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'git.commitBranchInfo', taskId, binding.repoId, status?.branch ?? null),
    queryFn: () => call('git.commitBranchInfo', taskId, binding.repoId),
    enabled: !!status?.remote,
  })
  const pr = query.data?.pullRequest ?? null
  const creation = creationFor(usePullRequestCreations(), taskId, binding.repoId)
  const watchQuery = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'forge.watchStatus', taskId, binding.repoId, pr?.url ?? ''),
    queryFn: () => call('forge.watchStatus', taskId, binding.repoId, pr!.url),
    enabled: pr?.state === 'open',
  })
  const { refetch: refreshWatch } = watchQuery
  const drafts = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'forge.drafts', pr?.url ?? ''),
    queryFn: () => call('forge.drafts', pr!.url),
    enabled: pr?.state === 'open',
  })
  const { refetch: refreshDrafts } = drafts
  useEffect(() => {
    if (pr?.state !== 'open') return
    return on('workspace:changed', () => {
      void refreshWatch()
      void refreshDrafts()
    })
  }, [on, refreshWatch, refreshDrafts, pr?.state])
  const { refetch } = query
  // Opened while this is shown: the branch has a pull request now.
  const created = creation?.state === 'done' ? creation.id : null
  useEffect(() => {
    if (created) void refetch()
  }, [created, refetch])

  // A git action in this window (push, pull, commit) may change the pull request; opted-in feedback delivery belongs
  // to the background service.
  useEffect(() => {
    const refresh = () => void refetch()
    window.addEventListener('ramu:git-updated', refresh)
    return () => window.removeEventListener('ramu:git-updated', refresh)
  }, [refetch])

  // The thread's own pull request row carries what the pull request waits on people for, read with the list.
  const linked = ws.task(taskId)?.pullRequest
  const waiting =
    pr?.state === 'open' && !pr.draft && pr.reviewDecision !== 'approved' && linked?.url === pr.url
      ? linked.waiting
      : undefined
  if (!status?.remote || !status.branch || !query.data) return null
  const { availability } = query.data
  if (availability === 'not-github' || availability === 'no-remote') return null
  if (availability !== 'ready')
    return (
      <div className="m-[0_2px_8px]">
        <ForgeAccessPanel
          taskId={taskId}
          repoId={binding.repoId}
          unavailable={availability}
          service={query.data.service}
        />
      </div>
    )

  const handOff = async (kind: PullRequestFeedbackKind) => {
    if (!pr) return
    setStarting(kind)
    try {
      const sessionId = await invoke('forge.sendFeedback', taskId, binding.repoId, kind)
      if (sessionId) {
        const session = await invoke('agent.get', sessionId)
        await ws.refresh()
        ws.openTask(session.taskId)
        ws.openView(session.taskId, { kind: 'agent', sessionId })
        return
      }
      const prompt = await invoke('forge.pullRequestFeedback', taskId, binding.repoId, kind)
      await startCheckoutChat(
        ws,
        taskId,
        kind === 'checks'
          ? t('Fix checks on #{0}', { '0': pr.number })
          : t('Address review on #{0}', { '0': pr.number }),
        prompt,
        settings.model ? settings : initialSettings,
        invoke,
      )
    } catch (error) {
      reportError(errorText(error))
    } finally {
      setStarting(null)
    }
  }

  const setWatch = async (sessionId: string) => {
    if (!pr) return
    setWatching(true)
    try {
      await invoke('forge.watch', taskId, binding.repoId, pr.url, sessionId || null)
      await refreshWatch()
    } catch (error) {
      reportError(errorText(error))
    } finally {
      setWatching(false)
    }
  }

  const setAutomation = async (kind: PullRequestAutomation, on: boolean) => {
    if (!pr) return
    setWatching(true)
    try {
      await invoke('forge.setWatchAutomation', taskId, binding.repoId, pr.url, kind, on)
      await refreshWatch()
    } catch (error) {
      reportError(errorText(error))
    } finally {
      setWatching(false)
    }
  }

  // The list's word on the review; the branch's own read of the pull request has no conversations.
  const review = watchQuery.data?.review
  const reviewDecision = pr?.reviewDecision ?? review?.reviewDecision ?? null
  const turn = pr?.state === 'open' ? reviewTurn({ openThreads: null, ...review, reviewDecision }) : null
  const canAddress = !!turn?.canAddress
  const replied = turn?.waitingOn && reviewDecision !== 'approved' ? repliedText(turn.waitingOn) : null
  const failing = !!pr?.checks.some((check) => check.state === 'failure')
  const open = choice ?? false
  // Checks the service refused or failed to send are said as such, never as "No checks".
  const checksProblem = problemOf(pr?.problems, 'checks')
  const checksProblemText = checksProblem
    ? checksProblem.kind === 'unavailable'
      ? t('Couldn’t load checks')
      : t(forgeProblemText(checksProblem).title, forgeProblemText(checksProblem).values)
    : ''
  // On the default branch only commits the remote lacks can be proposed; they move to a new branch.
  // A merged pull request is finished.
  const onBase = !!branchInfo.data && status.branch === branchInfo.data.defaultBranch
  const canCreate = !!branchInfo.data && (!pr || pr.state === 'closed') && !onBase
  if (!pr && !canCreate) return null
  // The title opens the pull request here; only the service mark leaves the app.
  const openInApp = () =>
    pr &&
    ws.openView(taskId, {
      kind: 'pull-request',
      repoId: binding.repoId,
      url: pr.url,
      number: pr.number,
      title: pr.title,
    })
  const service = query.data?.service ?? 'github'
  const serviceLink = pr && (
    <a
      href={pr.url}
      target={SERVICE_LINK_TARGET}
      rel="noreferrer"
      className="flex flex-none items-center rounded-(--radius-s) p-0.5 text-muted-foreground hover:bg-hover hover:text-foreground"
      title={t('Open on {0}', { '0': FORGE_NAMES[service] })}
      aria-label={t('Open on {0}', { '0': FORGE_NAMES[service] })}
    >
      <BrandIcon brand={forgeBrand(service)} size={11} />
    </a>
  )
  return (
    <div
      className={cn(
        'scm-pull-request flex flex-col gap-1.5 mb-2 text-control leading-[18px]',
        pr && 'p-2 rounded-(--radius-s) bg-fill',
      )}
    >
      {creating && (
        <CreatePullRequestDialog
          taskId={taskId}
          repoId={binding.repoId}
          onDone={(created) => {
            setCreating(false)
            if (created) void refetch()
          }}
        />
      )}
      {!pr || pr.state !== 'open' ? (
        <>
          {pr && (
            <span className="flex items-center gap-1.5 min-w-0">
              <Button
                variant="ghost"
                size="sm"
                className="h-auto min-h-0 min-w-0 flex-1 justify-start gap-1.5 rounded-none border-0 bg-transparent! p-0 text-left text-control font-normal"
                title={pr.title}
                onClick={openInApp}
              >
                <GitPullRequest size={13} className="flex-none" />
                <span className="truncate">
                  #{pr.number} · {t(STATE_LABEL[pr.state])}
                </span>
              </Button>
              {serviceLink}
            </span>
          )}
          {creation && creation.state !== 'done' && <PullRequestCreationRow creation={creation} />}
          {canCreate && creation?.state !== 'running' && creation?.state !== 'failed' && (
            <Button
              variant="outline"
              size="sm"
              className="h-(--action-size) min-h-(--action-size) w-full justify-center gap-2 border border-line bg-transparent! text-control text-foreground hover:bg-hover! disabled:opacity-50"
              disabled={busy || !!status.operation}
              title={status.operation ? t('Finish the {0} in progress first', { '0': status.operation }) : undefined}
              onClick={() => setCreating(true)}
            >
              <GitPullRequest size={13} />
              {t('Create pull request')}
            </Button>
          )}
        </>
      ) : (
        <>
          <div className="flex min-w-0 items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              className="h-6 min-h-0 min-w-0 flex-1 justify-start gap-1.5 rounded-(--radius-s) px-1 text-left text-control font-normal text-foreground aria-expanded:bg-transparent hover:aria-expanded:bg-fill-hover"
              aria-expanded={open}
              title={open ? t('Hide pull request details') : t('Show pull request details')}
              onClick={() => toggle(!open)}
            >
              <GitPullRequest size={13} className="flex-none text-ok" />
              <span className="min-w-0 truncate" title={pr.title}>
                #{pr.number} {pr.title}
              </span>
              {pr.draft && <span className="flex-none text-caption text-muted-foreground">{t('Draft')}</span>}
              {pr.reviewDecision === 'approved' && (
                <span className="flex-none text-caption text-ok">{t('Approved')}</span>
              )}
              {replied ? (
                <span
                  className="min-w-0 truncate text-caption text-muted-foreground"
                  title={t(replied.label, replied.values)}
                >
                  {t(replied.label, replied.values)}
                </span>
              ) : (
                pr.reviewDecision === 'changes-requested' && (
                  <span className="flex-none text-caption text-need">{t('Changes requested')}</span>
                )
              )}
              {pr.checks.length ? (
                <span
                  className="flex flex-none items-center gap-1 text-caption text-muted-foreground"
                  title={pr.checks.map((check) => `${check.name}: ${check.state}`).join('\n')}
                >
                  <ChecksIcon checks={pr.checks} />
                  {checksSummary(pr.checks).split(' · ')[0]}
                </span>
              ) : checksProblem ? (
                <span className="flex-none truncate text-caption text-need" title={checksProblemText}>
                  {checksProblemText}
                </span>
              ) : null}
              <ChevronDown
                size={13}
                className={cn('ml-auto flex-none text-muted-foreground transition-transform', !open && '-rotate-90')}
              />
            </Button>
            {!open && failing && (
              <Button
                variant="ghost"
                size="icon-xs"
                className="flex-none text-muted-foreground"
                aria-label={t('Fix failing checks')}
                title={t('Fix failing checks')}
                disabled={!!starting}
                onClick={() => void handOff('checks')}
              >
                <Wrench size={13} />
              </Button>
            )}
            {!open && canAddress && (
              <Button
                variant="ghost"
                size="icon-xs"
                className="flex-none text-muted-foreground"
                aria-label={t('Address review comments')}
                title={t('Address review comments')}
                disabled={!!starting}
                onClick={() => void handOff('reviews')}
              >
                <MessageSquare size={13} />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon-xs"
              className="flex-none text-muted-foreground"
              aria-label={drafts.data ? t('Replies ready · open pull request') : t('Open pull request')}
              title={drafts.data ? t('Replies ready · open pull request') : t('Open pull request')}
              onClick={openInApp}
            >
              <PanelRight size={13} />
            </Button>
            {serviceLink}
          </div>
          {open && (
            <div className="flex flex-col gap-2 px-1 pb-1">
              {/* On whom it waits and for what, as the Git host's own rules say; nothing to press, so it reads as a line. */}
              {waiting && (
                <p className="m-0 text-caption text-muted-foreground" role="status">
                  {t('Waiting: {0}', { 0: pullRequestWaitingLine(waiting, t) })}
                </p>
              )}
              <div className="flex flex-wrap gap-1.5 empty:hidden [&_button]:flex-1 [&_button]:justify-center [&_button]:whitespace-nowrap">
                {failing && (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="bg-raised hover:bg-hover small"
                    disabled={!!starting}
                    onClick={() => void handOff('checks')}
                  >
                    <Wrench size={13} />
                    {starting === 'checks' ? t('Starting…') : t('Fix failing checks')}
                  </Button>
                )}
                {canAddress && (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="bg-raised hover:bg-hover small"
                    disabled={!!starting}
                    onClick={() => void handOff('reviews')}
                  >
                    <MessageSquare size={13} />
                    {starting === 'reviews' ? t('Starting…') : t('Address review comments')}
                  </Button>
                )}
              </div>
              {watchQuery.data && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-1.5">
                    <Dropdown
                      className="h-7! min-h-7! min-w-0 flex-1 rounded-(--radius-s)! text-control"
                      label={t('Watch in thread')}
                      placeholder={t('Watch in thread')}
                      value={watchQuery.data.sessionId ?? ''}
                      options={[
                        { value: '', label: t('Watch off'), title: t('Do not watch this pull request automatically') },
                        ...watchQuery.data.threads.map((thread) => ({
                          value: thread.id,
                          label: thread.title,
                          group: t('Watch PR #{0} in thread', { 0: String(pr.number) }),
                        })),
                      ]}
                      onChange={(value) => void setWatch(value)}
                      disabled={watching || (!watchQuery.data.threads.length && !watchQuery.data.sessionId)}
                    />
                    <span
                      className="flex-none text-muted-foreground"
                      title={
                        watchQuery.data.sessionId
                          ? t(
                              'This thread watches the pull request, even with the window closed. The switches choose what it acts on; replies to reviewers wait for you to send.',
                            )
                          : t('Choose a thread to handle new failing checks and review comments automatically.')
                      }
                    >
                      <CircleHelp size={13} aria-label={t('About watching')} />
                    </span>
                  </div>
                  {watchQuery.data.sessionId && (
                    <WatchSwitches status={watchQuery.data} disabled={watching} onChange={setAutomation} />
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
