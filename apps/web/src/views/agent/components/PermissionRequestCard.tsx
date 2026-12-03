import { PRIMARY_ACTION_CLASS } from '@/components/button-classes'
import { t as translate, useLanguage } from '../../../i18n'
import { Button } from '@/components/desktop-button'
import { Check, FolderOpen, ShieldQuestion } from 'lucide-react'
import { pickHostFolder } from '../../../workspace/addProject'
import { useEffect, useRef, useState } from 'react'
import type { AgentEvent, PermissionScope } from '@ramu/shared/types'
import { errorText } from '../../../lib/errors'
import { useHost } from '../../../workspace/HostProvider'
import { Dropdown } from '../../../Menu'
import { FullAccessWhy } from './FullAccessWhy'
import { Outcome } from './Outcome'
import { REQUEST_CARD_CLASS } from '../styles'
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
  const [pattern, setPattern] = useState(e.approvalPatterns?.[0] ?? 'exact')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const act = async (allow: boolean, scope: PermissionScope = 'once') => {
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
  const savedScope = outcome === 'allowed-project' ? 'project' : outcome === 'allowed-user' ? 'user' : null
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
  // Allowed: one quiet line saying what ran on whose say, as on the phone, with Forget for an approval that was saved.
  if (outcome && (outcome.startsWith('allowed') || outcome === 'approved' || outcome === 'allow'))
    return (
      <div
        data-activity-request={e.requestId}
        className="flex min-w-0 items-center gap-2 text-caption text-muted-foreground"
        role="status"
      >
        <Check size={13} className="flex-none text-ok" aria-hidden />
        <span className="min-w-0 truncate font-mono" title={e.approvalCommand ?? e.title}>
          {translate(
            savedScope === 'project'
              ? 'Allowed for this project'
              : savedScope === 'user'
                ? 'Allowed for this user'
                : 'Allowed',
          )}
          {` · ${e.approvalCommand ?? e.title}`}
        </span>
        {savedScope && (
          <Button
            variant="ghost"
            size="xs"
            className="h-5 flex-none px-1.5"
            disabled={busy}
            onClick={() => void forget()}
          >
            {translate('Forget')}
          </Button>
        )}
        {error && <span className="text-bad">{error}</span>}
      </div>
    )
  return (
    <div data-activity-request={e.requestId} className={`${REQUEST_CARD_CLASS} [&_pre]:text-soft`}>
      <div className="card-title flex items-center gap-[7px] font-semibold">
        <ShieldQuestion size={15} /> {e.title}
      </div>
      {e.detail && <pre>{e.detail}</pre>}
      {e.approvalFullAccess && pending && <FullAccessWhy reason={e.approvalFullAccess.reason} />}
      {e.projectLocation && parent && pending && (
        <p className="m-0 mt-2 flex min-w-0 items-center gap-1 text-caption text-muted-foreground">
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
        <p className="m-0 mt-2 text-caption text-muted-foreground">
          {translate('Always ask')}: {e.approvalReviewRule}
        </p>
      )}
      {pending ? (
        <div className="mt-2 space-y-2">
          {!!e.approvalPatterns?.length && (
            <div className="flex flex-wrap items-center gap-2 text-caption">
              <span>{translate('Don’t ask again for')}</span>
              <Dropdown
                label={translate('Approval rule')}
                value={pattern}
                onChange={setPattern}
                options={[
                  { value: 'exact', label: translate('This exact request') },
                  ...e.approvalPatterns.map((value) => ({ value, label: value })),
                ]}
              />
            </div>
          )}
          <div className="row flex flex-wrap gap-1.5">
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
                onClick={() => void createProject()}
              >
                {translate('Create project')}
              </Button>
            ) : (
              <Button variant="default" className={PRIMARY_ACTION_CLASS} disabled={busy} onClick={() => void act(true)}>
                {translate('Allow once')}
              </Button>
            )}
            {e.approvalKey && e.approvalProjectId && (
              <Button variant="secondary" disabled={busy} onClick={() => void act(true, 'project')}>
                {translate('Allow for this project')}
              </Button>
            )}
            {e.approvalKey && (
              <Button variant="secondary" disabled={busy} onClick={() => void act(true, 'user')}>
                {translate('Allow for this user')}
              </Button>
            )}
            {e.productionDeploy && (
              <Button variant="secondary" disabled={busy} onClick={() => void act(true, 'thread')}>
                {translate('Allow production deploys in this thread')}
              </Button>
            )}
            {e.approvalAlways && (
              <Button variant="secondary" disabled={busy} onClick={() => void act(true, 'user')}>
                {translate('Always allow')}
              </Button>
            )}
            <Button
              variant="secondary"
              className="bg-fill hover:bg-fill-hover"
              disabled={busy}
              onClick={() => void act(false)}
            >
              {translate(e.projectLocation || e.hostLink ? 'Not now' : 'Deny')}
            </Button>
          </div>
          {e.hostLink && (linking === 'waiting' || !linksHere) && (
            <p className="m-0 text-caption text-muted-foreground" role="status">
              {linking === 'waiting'
                ? translate(
                    'Waiting for {0} to allow it. There, answer the request under Settings → Devices & access.',
                    {
                      '0': e.hostLink.name,
                    },
                  )
                : translate('Link it from Ramu on the computer this thread runs on.')}
            </p>
          )}
          <p className="m-0 text-caption text-muted-foreground">
            {translate(
              e.approvalKey
                ? 'Saved approvals apply to the selected rule. Allow once applies only to this request.'
                : e.approvalAlways
                  ? 'Always allow lets this tool run without asking. Change it back in Customize → MCP servers.'
                  : e.productionDeploy
                    ? 'Allow in this thread lasts until the thread ends or Ramu restarts; other threads still ask.'
                    : e.projectLocation
                      ? 'Your next project goes in the same place unless you change it.'
                      : e.hostLink
                        ? 'Linking lasts until you forget it under Settings → Devices & access → Linked hosts.'
                        : 'Applies to this request only.',
            )}
          </p>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Outcome outcome={outcome} />
          {savedScope && (
            <>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => void forget()}>
                {translate('Forget approval')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'access' } }))
                }
              >
                {translate('Manage approvals')}
              </Button>
            </>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="m-0 mt-2 text-caption text-bad">
          {error}
        </p>
      )}
    </div>
  )
}
