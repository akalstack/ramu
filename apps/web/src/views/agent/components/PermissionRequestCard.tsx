import { PRIMARY_ACTION_CLASS } from '@/components/button-classes'
import { t as translate, useLanguage } from '../../../i18n'
import { Button } from '@/components/desktop-button'
import {
  Check,
  ChevronDown,
  FileText,
  FlaskConical,
  Folder,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  GitBranch,
  GitFork,
  GitPullRequest,
  Globe,
  MessageSquarePlus,
  Monitor,
  Plug,
  Rocket,
  Server,
  ShieldCheck,
  ShieldQuestion,
  Smartphone,
  Sparkles,
  SquareTerminal,
  Target,
  X,
} from '@/icons'
import { approvalView, TRANSLATED_FACTS, type ApprovalIcon } from '@ramu/shared/approvalCard'
import { FactChip, RequestCard, RequestCardDone, RequestCode, RequestDetails } from '@/components/request-card'
import { GHOST_TEXT_BUTTON_CLASS } from '@/components/button-classes'
import { MarkdownText } from '../../../chat/MarkdownText'
import { pickHostFolder } from '../../../workspace/addProject'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { AgentEvent, ApprovalFact, PermissionScope } from '@ramu/shared/types'
import { errorText } from '../../../lib/errors'
import { useHost } from '../../../workspace/HostProvider'
import { Menu, type MenuEntry } from '../../../Menu'
import { FullAccessWhy } from './FullAccessWhy'
import { OutwardDetail } from './OutwardDetail'
import { ownHostId } from '../../../hosts'
import type { LinkProgress } from '../../../workspace/linkHost'
import { agentReachable, linkedAs, type LinkTarget } from '../../../settings/agentHostLinks'

/** A tool permission request: Allow or Deny while it waits, the outcome afterwards. */
export function PermissionRequestCard({
  event: e,
  sessionId,
  pending,
  outcome,
}: {
  event: Extract<AgentEvent, { kind: 'permission-request' }>
  sessionId: string
  pending: boolean
  outcome: string | undefined
}) {
  useLanguage()
  const { invoke, id: host } = useHost()
  // A new project's folder: what the host proposed until the person picks another.
  const [parent, setParent] = useState(e.projectLocation?.parent ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Sensitive data goes out only after the person ticks that they checked it.
  const [confirmed, setConfirmed] = useState(false)
  const sensitive = !!e.outward?.sensitive.length
  const act = async (allow: boolean, scope: PermissionScope = 'once', pattern = 'exact') => {
    setBusy(true)
    setError(null)
    try {
      await invoke(
        'agent.replyPermission',
        sessionId,
        e.requestId,
        allow,
        undefined,
        scope,
        scope !== 'once' && pattern !== 'exact' ? pattern : undefined,
      )
    } catch (error) {
      setError(errorText(error))
    } finally {
      setBusy(false)
    }
  }
  const createProject = async () => {
    if (!parent || parent === e.projectLocation?.parent) return act(true)
    setBusy(true)
    setError(null)
    try {
      await invoke('agent.createProjectIn', sessionId, e.requestId, parent)
    } catch (error) {
      setError(errorText(error))
    } finally {
      setBusy(false)
    }
  }
  const [linking, setLinking] = useState<LinkProgress | null>(null)
  const stopLinking = useRef<AbortController | null>(null)
  useEffect(() => () => stopLinking.current?.abort(), [])
  // Links from this window: its own host's agents, through this window's pairing there or the Ramu account.
  const linksHere = host === ownHostId()
  const linkAndAllow = async (name: string) => {
    const controller = new AbortController()
    stopLinking.current = controller
    setError(null)
    try {
      const wanted = name.trim().toLowerCase()
      const pick = <T extends { name: string }>(entries: T[]) =>
        entries.find((entry) => entry.name.toLowerCase() === wanted) ??
        (entries.filter((entry) => entry.name.toLowerCase().includes(wanted)).length === 1
          ? entries.find((entry) => entry.name.toLowerCase().includes(wanted))
          : undefined)
      const { computers } = await invoke('computers.list')
      const connected = pick(agentReachable(computers))
      const listed = pick(await invoke('account.hosts').catch(() => []))
      const target: LinkTarget = {
        name,
        ...(connected?.url ? { computer: { ...connected, url: connected.url } } : {}),
        ...(listed ? { listed } : {}),
      }
      // Linked meanwhile, such as from Settings: nothing left to link.
      if (!linkedAs(target, await invoke('network.agentHosts'))) {
        // Loaded on use: it talks to other hosts through this window's own connections.
        const { linkHost } = await import('../../../workspace/linkHost')
        await linkHost(target, setLinking, controller.signal)
      }
      await act(true)
    } catch (reason) {
      if (!controller.signal.aborted) setError(errorText(reason))
    } finally {
      setLinking(null)
    }
  }
  const savedScope =
    outcome === 'allowed-project'
      ? 'project'
      : outcome === 'allowed-user'
        ? 'user'
        : outcome === 'allowed-destination'
          ? 'destination'
          : null
  const forget = async () => {
    if (!savedScope) return
    setBusy(true)
    setError(null)
    try {
      await invoke('agent.forgetPermission', sessionId, e.requestId, savedScope)
    } catch (error) {
      setError(errorText(error))
    } finally {
      setBusy(false)
    }
  }
  const view = approvalView(e)
  const question = translate(view.question.text, view.question.values)
  const done = (icon: ReactNode, text: string) => (
    <RequestCardDone
      data-activity-request={e.requestId}
      icon={icon}
      title={view.label}
      actions={
        <>
          {savedScope && (
            <>
              <Button
                variant="ghost"
                size="xs"
                className="h-5 flex-none px-1.5"
                disabled={busy}
                onClick={() => void forget()}
              >
                {translate('Forget')}
              </Button>
              <Button
                variant="ghost"
                size="xs"
                className="h-5 flex-none px-1.5"
                onClick={() =>
                  window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'agent-setup' } }))
                }
              >
                {translate('Manage approvals')}
              </Button>
            </>
          )}
          {error && <span className="text-bad">{error}</span>}
        </>
      }
    >
      {text} ·{' '}
      {e.outward
        ? `${e.outward.destination}${e.outward.recipients.length ? ` → ${e.outward.recipients.join(', ')}` : ''}`
        : view.subject
          ? `${question.replace(/\?$/, '')}: ${view.subject}`
          : view.label}
    </RequestCardDone>
  )
  // Answered: one quiet line saying what it was and how it ended, with Forget for an approval that was saved.
  if (outcome && (outcome.startsWith('allowed') || outcome === 'approved' || outcome === 'allow'))
    return done(
      <Check size={13} className="text-ok" />,
      translate(
        savedScope === 'project'
          ? 'Allowed for this project'
          : savedScope === 'user'
            ? 'Allowed for this user'
            : savedScope === 'destination'
              ? 'Allowed for this destination'
              : outcome === 'allowed-auto'
                ? 'Allowed by Auto'
                : 'Allowed',
      ),
    )
  if (!pending)
    return done(
      <X size={13} className={outcome === 'denied' ? 'text-bad' : undefined} />,
      translate(outcome === 'denied' ? 'Denied' : outcome ? 'Cancelled' : 'Not answered'),
    )
  const Icon = APPROVAL_ICONS[view.icon]
  const always: MenuEntry[] = [
    ...(e.outward && !sensitive
      ? [
          {
            key: 'destination',
            label: translate('Always allow this destination'),
            title: translate(
              'Always allow this destination covers only this place and these recipients. Remove it under Saved approvals in Settings.',
            ),
            onSelect: () => void act(true, 'destination'),
          },
        ]
      : []),
    ...(e.approvalKey
      ? (['exact', ...(e.approvalPatterns ?? [])] as const).flatMap((rule, index, rules): MenuEntry[] => [
          ...(rules.length > 1
            ? [{ key: `h-${rule}`, heading: rule === 'exact' ? translate('This exact request') : rule }]
            : []),
          ...(e.approvalProjectId
            ? [
                {
                  key: `project-${index}`,
                  label: translate('Allow for this project'),
                  onSelect: () => void act(true, 'project', rule),
                },
              ]
            : []),
          {
            key: `user-${index}`,
            label: translate('Allow for this user'),
            onSelect: () => void act(true, 'user', rule),
          },
        ])
      : []),
    ...(e.productionDeploy
      ? [
          {
            key: 'thread',
            label: translate('Allow production deploys in this thread'),
            title: translate(
              'Allow in this thread lasts until the thread ends or Ramu restarts; other threads still ask.',
            ),
            onSelect: () => void act(true, 'thread'),
          },
        ]
      : []),
    ...(e.approvalAlways && !sensitive
      ? [
          {
            key: 'always',
            label: translate('Always allow {0}', { '0': e.approvalAlways }),
            title: translate(
              'Always allow lets this tool run without asking. Change it back in Customize → Connectors.',
            ),
            onSelect: () => void act(true, 'user'),
          },
        ]
      : []),
  ]
  // An outward action's card shows its content in full, so a clipped summary of it would only repeat it.
  const summary = e.outward && view.summary?.kind === 'text' ? null : view.summary
  const details =
    view.details ?? (e.outward && e.detail?.trim() ? { kind: 'code' as const, text: e.detail.trim() } : null)
  return (
    <RequestCard
      data-activity-request={e.requestId}
      icon={<Icon size={15} />}
      question={question}
      subject={view.subject}
      facts={
        view.facts.length > 0 &&
        view.facts.map((fact, index) => {
          const FactIcon = FACT_ICONS[fact.kind]
          return (
            <FactChip key={index} icon={<FactIcon />}>
              {TRANSLATED_FACTS.has(fact.kind) ? translate(fact.text) : fact.text}
            </FactChip>
          )
        })
      }
      details={
        details && (
          <RequestDetails>
            {details.kind === 'code' ? (
              <RequestCode>{details.text}</RequestCode>
            ) : (
              <MarkdownText density="compact">{details.text}</MarkdownText>
            )}
          </RequestDetails>
        )
      }
      actions={
        <>
          {e.hostLink ? (
            linking === 'waiting' ? (
              <Button variant="secondary" onClick={() => stopLinking.current?.abort()}>
                {translate('Stop waiting')}
              </Button>
            ) : (
              <Button
                variant="default"
                className={PRIMARY_ACTION_CLASS}
                disabled={busy || !!linking || !linksHere}
                title={translate('Linking lasts until you forget it under Settings → Hosts and phones → Linked hosts.')}
                onClick={() => void linkAndAllow(e.hostLink!.name)}
              >
                {translate(linking ? 'Linking…' : 'Link {0}', { '0': e.hostLink.name })}
              </Button>
            )
          ) : e.projectLocation ? (
            <Button
              variant="default"
              className={PRIMARY_ACTION_CLASS}
              disabled={busy}
              title={translate('Your next project goes in the same place unless you change it.')}
              onClick={() => void createProject()}
            >
              {translate('Create project')}
            </Button>
          ) : (
            <Button
              variant="default"
              className={PRIMARY_ACTION_CLASS}
              disabled={busy || (sensitive && !confirmed)}
              title={translate('Applies to this request only.')}
              onClick={() => void act(true)}
            >
              {translate('Allow')}
            </Button>
          )}
          <Button variant="secondary" disabled={busy} onClick={() => void act(false)}>
            {translate(e.projectLocation || e.hostLink ? 'Not now' : 'Deny')}
          </Button>
          {always.length > 0 && (
            <Menu
              label={translate('Always allow…')}
              icon={
                <span className="inline-flex items-center gap-1 px-1">
                  {translate('Always allow…')}
                  <ChevronDown size={12} aria-hidden />
                </span>
              }
              className={`${GHOST_TEXT_BUTTON_CLASS} h-auto min-h-[26px] px-1.5`}
              disabled={busy}
              items={always}
            />
          )}
        </>
      }
      footer={
        <>
          {e.hostLink && (linking === 'waiting' || !linksHere) && (
            <p className="m-0 text-caption text-muted-foreground" role="status">
              {linking === 'waiting'
                ? translate(
                    'Waiting for {0} to allow it. There, answer the request under Settings → Hosts and phones.',
                    { '0': e.hostLink.name },
                  )
                : translate('Link it from Ramu on the computer this thread runs on.')}
            </p>
          )}
          {sensitive && (
            <p className="m-0 text-caption text-muted-foreground">
              {translate('Sensitive data is never allowed in advance; each send asks.')}
            </p>
          )}
          {error && (
            <p role="alert" className="m-0 text-caption text-bad">
              {error}
            </p>
          )}
        </>
      }
    >
      {summary && (
        <div className="flex flex-col gap-1.5">
          {summary.kind === 'code' ? (
            <RequestCode>{summary.text}</RequestCode>
          ) : summary.kind === 'file' ? (
            <p className="m-0 flex min-w-0 items-center gap-2 text-control">
              <span className="min-w-0 truncate font-mono text-caption text-foreground" title={summary.path}>
                {summary.path}
              </span>
              {!!summary.added && <span className="flex-none text-caption text-ok">+{summary.added}</span>}
              {!!summary.removed && <span className="flex-none text-caption text-bad">−{summary.removed}</span>}
            </p>
          ) : (
            <MarkdownText density="compact" className="line-clamp-3 text-control text-soft">
              {summary.text}
            </MarkdownText>
          )}
        </div>
      )}
      {e.outward && (
        <div className={summary ? 'mt-2' : undefined}>
          <OutwardDetail action={e.outward} pending={pending} confirmed={confirmed} onConfirm={setConfirmed} />
        </div>
      )}
      {view.reason && <p className="m-0 mt-1.5 line-clamp-2 text-caption text-muted-foreground">{view.reason}</p>}
      {e.approvalFullAccess && <FullAccessWhy reason={e.approvalFullAccess.reason} />}
      {e.projectLocation && parent && (
        <p className="m-0 mt-1.5 flex min-w-0 items-center gap-1 text-caption text-muted-foreground">
          <FolderOpen size={13} className="flex-none" aria-hidden />
          <span className="truncate" title={`${parent}/${e.projectLocation.name}`}>
            {translate('In {0}', { '0': parent })}
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-1.5"
            disabled={busy}
            aria-label={translate('Change where the project goes')}
            onClick={() =>
              void pickHostFolder(host, { purpose: 'parent', start: parent }).then((dir) => dir && setParent(dir))
            }
          >
            {translate('Change…')}
          </Button>
        </p>
      )}
      {e.approvalReviewRule && (
        <p className="m-0 mt-1.5 text-caption text-muted-foreground">
          {translate('Always ask')}: {e.approvalReviewRule}
        </p>
      )}
    </RequestCard>
  )
}

const APPROVAL_ICONS: Record<ApprovalIcon, typeof ShieldQuestion> = {
  thread: MessageSquarePlus,
  command: SquareTerminal,
  file: FileText,
  tool: Plug,
  browser: Globe,
  computer: Monitor,
  device: Smartphone,
  'pull-request': GitPullRequest,
  deploy: Rocket,
  project: FolderPlus,
  host: Server,
  access: ShieldQuestion,
}

const FACT_ICONS: Record<ApprovalFact['kind'], typeof ShieldQuestion> = {
  project: Folder,
  checkout: GitFork,
  branch: GitBranch,
  model: Sparkles,
  access: ShieldCheck,
  goal: Target,
  check: FlaskConical,
  host: Server,
  server: Plug,
  repo: FolderGit2,
}
