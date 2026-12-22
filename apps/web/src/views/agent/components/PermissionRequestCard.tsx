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
import { approvalInThread, approvalView, TRANSLATED_FACTS, type ApprovalIcon } from '@ramu/shared/approvalCard'
import { approvalOutcome } from '@ramu/shared/chat/resolvedApprovals'
import { FactChip, RequestCode, RequestDetails } from '@/components/request-card'
import { ApprovalCard, type ApprovalKeys } from '@/components/approval-card'
import { GHOST_TEXT_BUTTON_CLASS } from '@/components/button-classes'
import { ResolvedApprovalDetail } from './ResolvedApprovalDetail'
import { ResolvedRequestRow } from './ResolvedRequestRow'
import { MarkdownText } from '../../../chat/MarkdownText'
import { pickHostFolder } from '../../../workspace/addProject'
import { ProviderIcon } from '../../../models/ProviderIcon'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { AgentEvent, ApprovalFact, PermissionScope } from '@ramu/shared/types'
import type { ReportTone } from '@ramu/shared/chat/threadReport'
import { TranscriptRow } from '../../../chat/TranscriptRow'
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
  pattern,
  elsewhere = false,
  docked = false,
  place,
  keys,
  disabled = false,
}: {
  event: Extract<AgentEvent, { kind: 'permission-request' }>
  sessionId: string
  pending: boolean
  outcome: string | undefined
  /** Saved command pattern when one was recorded at resolution time. */
  pattern?: string
  /** Shown outside its thread (in Needs you): no keys, and no message box below it to type into. */
  elsewhere?: boolean
  /** The open card sits above the message box (the thread view), so the transcript keeps one quiet line for it. */
  docked?: boolean
  /**
   * Shown away from its thread with nothing else saying where it runs (Needs you): the host's name, with the folder the
   * agent works in beside it. `keys` then answers it with that page's own keys, and `disabled` keeps it unanswerable
   * while its host is offline or shared view-only.
   */
  place?: string
  keys?: ApprovalKeys
  disabled?: boolean
}) {
  useLanguage()
  const { invoke, id: host } = useHost()
  // A new project's folder: what the host proposed until the person picks another.
  const [parent, setParent] = useState(e.projectLocation?.parent ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The agent stopped waiting before this answer reached it: the card closes quietly instead of showing an error.
  const [expired, setExpired] = useState(false)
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
      if (requestGone(error)) setExpired(true)
      else setError(errorText(error))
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
  const [linkCode, setLinkCode] = useState('')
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
        const onProgress = (next: LinkProgress, code?: string) => {
          setLinking(next)
          if (code) setLinkCode(code)
        }
        await linkHost(target, onProgress, controller.signal)
      }
      await act(true)
    } catch (reason) {
      if (!controller.signal.aborted) setError(errorText(reason))
    } finally {
      setLinking(null)
    }
  }
  const outcomeInfo = approvalOutcome(outcome, pattern)
  const savedScope = outcomeInfo.savedScope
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
  const doneSubject = e.outward
    ? `${e.outward.destination}${e.outward.recipients.length ? ` → ${e.outward.recipients.join(', ')}` : ''}`
    : view.subject
      ? `${question.replace(/\?$/, '')}: ${view.subject}`
      : view.label
  const resolvedRow = (icon: ReactNode, state: { text: string; tone: ReportTone }) => (
    <ResolvedRequestRow
      openKey={`approval:${e.requestId}`}
      data={{ 'data-activity-request': e.requestId }}
      icon={icon}
      state={state}
      title={doneSubject}
      titleText={view.label}
      actions={
        savedScope && (
          <>
            <Button variant="ghost" size="xs" className="flex-none" disabled={busy} onClick={() => void forget()}>
              {translate('Forget')}
            </Button>
            <Button
              variant="ghost"
              size="xs"
              className="flex-none"
              onClick={() =>
                window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'agent-setup' } }))
              }
            >
              {translate('Manage approvals')}
            </Button>
          </>
        )
      }
      line={error ? { text: error, tone: 'bad' } : undefined}
    >
      <ResolvedApprovalDetail
        event={e}
        outcome={outcome}
        pattern={pattern}
        renderMarkdown={(text) => <MarkdownText density="compact">{text}</MarkdownText>}
      />
    </ResolvedRequestRow>
  )
  // Answered: one expandable line saying what it was and how it ended, opening to its full detail, with Forget for a saved rule.
  if (outcome && outcomeInfo.state === 'allowed')
    return resolvedRow(<Check size={13} className="text-ok" />, { text: translate(outcomeInfo.label), tone: 'good' })
  if (!pending || expired || outcome)
    return resolvedRow(<X size={13} className={outcomeInfo.state === 'denied' ? 'text-bad' : undefined} />, {
      text: translate(outcomeInfo.label),
      tone: outcomeInfo.state === 'denied' ? 'bad' : 'muted',
    })
  if (docked)
    return (
      <TranscriptRow
        label={view.label}
        glyph="needs-you"
        state={{ text: translate('Waiting for you below'), tone: 'warn' }}
        title={doneSubject}
        titleText={view.label}
        ongoing
        data-activity-request={e.requestId}
      />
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
    ...(e.approvalAlways && !sensitive
      ? [
          {
            key: 'always',
            label: translate('Always allow {0}', { '0': e.approvalAlways }),
            title: translate('Always allow lets this tool run without asking. Change it back in Customize.'),
            onSelect: () => void act(true, 'user'),
          },
        ]
      : []),
  ]
  // An outward action's card shows its content in full, so a clipped summary of it would only repeat it.
  const summary = e.outward && view.summary?.kind === 'text' ? null : view.summary
  const details =
    view.details ?? (e.outward && e.detail?.trim() ? { kind: 'code' as const, text: e.detail.trim() } : null)
  const alwaysInThread = approvalInThread(e)
  const allow = e.hostLink
    ? linking === 'waiting'
      ? () => stopLinking.current?.abort()
      : () => void linkAndAllow(e.hostLink!.name)
    : e.projectLocation
      ? () => void createProject()
      : () => void act(true)
  return (
    <ApprovalCard
      data-activity-request={e.requestId}
      shortcuts={pending && !disabled && (!elsewhere || !!keys)}
      hint={!elsewhere}
      busy={busy || disabled}
      {...(keys ? { keys } : {})}
      question={
        <span className="inline-flex min-w-0 flex-wrap items-baseline gap-x-1.5">
          <span className="inline-flex items-center gap-1.5">
            <Icon size={14} className="flex-none self-center text-muted-foreground" aria-hidden />
            {question}
          </span>
          {view.subject && <span className="font-normal text-muted-foreground">{view.subject}</span>}
        </span>
      }
      command={summary?.kind === 'code' ? summary.text : undefined}
      why={view.reason ?? undefined}
      allowLabel={
        e.hostLink
          ? translate(linking === 'waiting' ? 'Stop waiting' : linking ? 'Linking…' : 'Link {0}', {
              '0': e.hostLink.name,
            })
          : e.projectLocation
            ? translate('Create project')
            : undefined
      }
      allowDisabled={
        (e.hostLink ? linking !== 'waiting' && (!!linking || !linksHere) : false) || (sensitive && !confirmed)
      }
      allowTitle={
        e.hostLink
          ? translate('Linking lasts until you forget it under Settings → Hosts and phones → Linked hosts.')
          : e.projectLocation
            ? translate('Your next project goes in the same place unless you change it.')
            : translate('Applies to this request only.')
      }
      onAllow={allow}
      onAlways={alwaysInThread ? () => void act(true, 'thread') : undefined}
      alwaysLabel={e.productionDeploy ? translate('Allow production deploys in this thread') : undefined}
      denyLabel={e.projectLocation || e.hostLink ? translate('Not now') : undefined}
      onDeny={() => void act(false)}
      extra={
        always.length > 0 && (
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
        )
      }
      footer={
        (e.hostLink && (linking === 'waiting' || linking === 'approve' || !linksHere)) || sensitive || error ? (
          <>
            {e.hostLink && (linking === 'waiting' || linking === 'approve' || !linksHere) && (
              <p className="m-0 text-caption text-muted-foreground" role="status">
                {linking === 'approve'
                  ? translate('Allow it on {name}, or on a device paired with it, when it shows {code}', {
                      name: e.hostLink.name,
                      code: linkCode,
                    })
                  : linking === 'waiting'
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
        ) : undefined
      }
    >
      {(view.facts.length > 0 ||
        place !== undefined ||
        (summary && summary.kind !== 'code') ||
        e.outward ||
        details ||
        e.approvalFullAccess ||
        (e.projectLocation && parent) ||
        e.approvalReviewRule) && (
        <div className="flex min-w-0 flex-col gap-2">
          {place !== undefined && (place || e.cwd) && (
            <p className="m-0 flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground" data-approval-where>
              <FolderOpen size={13} className="flex-none" aria-hidden />
              {place && <span className="flex-none">{place}</span>}
              {place && e.cwd && <span aria-hidden>·</span>}
              {/* A long folder keeps its end, the part that tells checkouts apart. */}
              {e.cwd && (
                <span dir="rtl" className="min-w-0 truncate text-left font-mono" title={e.cwd}>
                  <bdi dir="ltr">{e.cwd}</bdi>
                </span>
              )}
            </p>
          )}
          {view.facts.length > 0 && (
            <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
              {view.facts.map((fact, index) => {
                const FactIcon = FACT_ICONS[fact.kind]
                return (
                  <FactChip
                    key={index}
                    icon={fact.provider ? <ProviderIcon provider={fact.provider} size={12} /> : <FactIcon />}
                  >
                    {TRANSLATED_FACTS.has(fact.kind) ? translate(fact.text) : fact.text}
                  </FactChip>
                )
              })}
            </ul>
          )}
          {summary?.kind === 'file' ? (
            <p className="m-0 flex min-w-0 items-center gap-2 text-control">
              <span className="min-w-0 truncate font-mono text-caption text-foreground" title={summary.path}>
                {summary.path}
              </span>
              {!!summary.added && <span className="flex-none text-caption text-ok">+{summary.added}</span>}
              {!!summary.removed && <span className="flex-none text-caption text-bad">−{summary.removed}</span>}
            </p>
          ) : summary?.kind === 'text' ? (
            <MarkdownText density="compact" className="line-clamp-3 text-control text-muted-foreground">
              {summary.text}
            </MarkdownText>
          ) : null}
          {e.outward && (
            <OutwardDetail action={e.outward} pending={pending} confirmed={confirmed} onConfirm={setConfirmed} />
          )}
          {details && (
            <RequestDetails>
              {details.kind === 'code' ? (
                <RequestCode>{details.text}</RequestCode>
              ) : (
                <MarkdownText density="compact">{details.text}</MarkdownText>
              )}
            </RequestDetails>
          )}
          {e.approvalFullAccess && <FullAccessWhy reason={e.approvalFullAccess.reason} />}
          {e.projectLocation && parent && (
            <p className="m-0 flex min-w-0 items-center gap-1 text-caption text-muted-foreground">
              <FolderOpen size={13} className="flex-none" aria-hidden />
              <span className="truncate" title={`${parent}/${e.projectLocation.name}`}>
                {translate('In {0}', { '0': parent })}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="px-1.5"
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
            <p className="m-0 text-caption text-muted-foreground">
              {translate('Always ask')}: {e.approvalReviewRule}
            </p>
          )}
        </div>
      )}
    </ApprovalCard>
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

/** The host's answer when the request was already answered, withdrawn or ended with its turn. */
export const requestGone = (error: unknown) =>
  /no longer pending|already closed/i.test(error instanceof Error ? error.message : String(error))
