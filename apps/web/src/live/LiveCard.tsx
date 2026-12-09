import { useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { LIVE_HEALTH_LABEL, deployLines, liveCardLines, liveHealth, type LiveHealth } from '@ramu/shared/liveCard'
import type { LiveCard } from '@ramu/shared/types/deploy'
import { Button } from '@/components/desktop-button'
import { InlineAction } from '@/components/inline-action'
import { EllipsisVertical, Rocket } from '@/icons'
import { Dialog, Menu, type MenuEntry } from '../Menu'
import { t, useLanguage } from '../i18n'
import { invoke as invokeHere } from '../ipc'
import { errorText } from '../lib/errors'
import { notifyError } from '../chat/Notifications'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { useHost } from '../workspace/HostProvider'
import { useHostSelection } from '../workspace/HostSelection'
import { useWorkspace, useWorkspaceOf } from '../workspace/workspace'
import { showRoutine } from '../routines/routineLinks'
import { NeedsYouMark } from '../needs-you/NeedsYouParts'
import { CiSetupDialog } from '../sidebar/projects/CiSetup'
import { LiveAddressSection } from './LiveAddress'
import { LocalAppSection } from './LocalApp'
import { ProductionDatabaseSection } from './ProductionDatabase'
import { ShipSection } from './ShipSection'

const time = (at: number) => new Date(at).toLocaleString()
const openExternal = (url: string) => void invokeHere('app.openExternal', url).catch(() => {})

const TONE: Record<LiveHealth, 'bad' | 'ok' | 'neutral'> = {
  down: 'bad',
  up: 'ok',
  unknown: 'neutral',
  waiting: 'neutral',
  unwatched: 'neutral',
  none: 'neutral',
}

type Setting = 'address' | 'ship' | 'database' | 'local' | 'ci'

const SETTING_TITLE: Record<Exclude<Setting, 'ci'>, string> = {
  address: 'Live address · {0}',
  ship: 'Finish line · {0}',
  database: 'Production database · {0}',
  local: 'Run on this computer · {0}',
}

/** Every Live card read for a host, refreshed together after a change on any of them. */
const cardKeys = (host: string) => [ipcQueryKeyOn(host, 'deploy.cards'), ipcQueryKeyOn(host, 'deploy.card')]

/**
 * A project's Live card: whether its live app answers, the incident Ramu is looking into with Open and Fix it, the
 * latest deploy's checks, the last production deploy and the app on this computer, all from host state. Its menu holds
 * the project's live settings. Render it inside the `HostProvider` of the host the project is on.
 */
export function LiveCardView({ card }: { card: LiveCard }) {
  useLanguage()
  const host = useHost()
  const queries = useQueryClient()
  const { activeHost, select } = useHostSelection()
  const ws = useWorkspace()
  const { viewOnly, canWrite } = useHostWriteAccess()
  const repos = useWorkspaceOf(host.id)?.repos[card.projectId] ?? []
  const [setting, setSetting] = useState<Setting | null>(null)
  const [busy, setBusy] = useState(false)
  const health = liveHealth(card)
  const { uptime, local } = card
  const refresh = () => {
    for (const key of cardKeys(host.id)) void queries.invalidateQueries({ queryKey: key })
  }
  const act = (work: () => Promise<unknown>) => {
    if (!canWrite()) return
    setBusy(true)
    void work()
      .then(refresh)
      .catch((error) => notifyError(errorText(error), t('Live app')))
      .finally(() => setBusy(false))
  }
  const openThread = (taskId: string) => select(host.id, { kind: 'task', taskId })
  const incident = uptime.incident
  const lines = liveCardLines(card, t, time)
  const checks = deployLines(card, t)
  const items: MenuEntry[] = [
    {
      key: 'address',
      label: uptime.source === 'saved' ? t('Edit live address…') : t('Set live address…'),
      onSelect: () => setSetting('address'),
    },
    ...(uptime.source === 'saved'
      ? [
          {
            key: 'forget',
            label: t('Forget live address'),
            onSelect: () => act(() => host.invoke('deploy.setLiveAddress', card.projectId, null)),
          },
        ]
      : []),
    {
      key: 'watch',
      label: <Toggle label={t('Watch the live address')} on={uptime.enabled} />,
      onSelect: () => act(() => host.invoke('deploy.setUptime', card.projectId, !uptime.enabled)),
    },
    {
      key: 'auto-deploy',
      label: <Toggle label={t('Deploy to production without asking again')} on={card.autoDeploy} />,
      onSelect: () => act(() => host.invoke('ship.setOptions', card.projectId, { autoDeploy: !card.autoDeploy })),
    },
    { key: 'ship', label: t('Delivery…'), onSelect: () => setSetting('ship') },
    { key: 'separator-1', separator: true },
    card.dailyCheck
      ? {
          key: 'daily',
          label: t('Open daily check'),
          onSelect: () =>
            host.id === activeHost ? showRoutine(ws, card.dailyCheck!.routineId) : select(host.id, { kind: 'host' }),
        }
      : {
          key: 'daily',
          label: t('Check it daily'),
          disabled: !uptime.address,
          onSelect: () => act(() => host.invoke('deploy.checkDaily', card.projectId)),
        },
    { key: 'database', label: t('Production database…'), onSelect: () => setSetting('database') },
    { key: 'ci', label: t('Set up CI…'), onSelect: () => setSetting('ci') },
    { key: 'separator-2', separator: true },
    local && local.state !== 'off'
      ? {
          key: 'local',
          label: t('Stop running on this computer'),
          onSelect: () => act(() => host.invoke('deploy.localStop', card.projectId)),
        }
      : { key: 'local', label: t('Run on this computer…'), onSelect: () => setSetting('local') },
  ]
  return (
    <article
      className={`flex flex-col gap-2 rounded-(--radius-m) bg-card p-3 ${health === 'down' ? 'shadow-[inset_2px_0_0_var(--bad)]' : ''}`}
      aria-label={t('{0} live app', { 0: card.projectName })}
    >
      <div className="flex min-w-0 items-center gap-2">
        <NeedsYouMark tone={TONE[health]}>
          <Rocket />
        </NeedsYouMark>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-baseline gap-2">
            <strong className="truncate font-medium">{card.projectName}</strong>
            <span
              role="status"
              className={`flex-none text-caption ${health === 'down' ? 'text-bad' : health === 'up' ? 'text-(--ok)' : 'text-muted-foreground'}`}
            >
              {t(LIVE_HEALTH_LABEL[health])}
            </span>
          </span>
          {uptime.address && (
            <span className="truncate text-caption">
              <InlineAction tone="muted" onClick={() => openExternal(uptime.address!)}>
                {uptime.address}
              </InlineAction>
            </span>
          )}
        </span>
        {!viewOnly && (
          <Menu
            label={t('Live app settings')}
            align="end"
            disabled={busy}
            items={items}
            icon={<EllipsisVertical size={15} aria-hidden />}
          />
        )}
      </div>
      {lines.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-0.5 p-0 pl-10 text-caption text-muted-foreground">
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {checks.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-0.5 p-0 pl-10 text-caption" aria-label={t('Latest deploy')}>
          {checks.map((check) => (
            <li key={check.key} className="flex min-w-0 items-center gap-2">
              <span className={`min-w-0 flex-1 truncate ${check.failed ? 'text-bad' : 'text-muted-foreground'}`}>
                {check.text}
              </span>
              {check.url && (
                <Button size="xs" variant="ghost" onClick={() => openExternal(check.url!)}>
                  {t('Open')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {incident && (
        <div className="flex flex-wrap items-center gap-2 pl-10">
          <Button size="sm" variant="secondary" onClick={() => openThread(incident.taskId)}>
            {t('Open')}
          </Button>
          {!viewOnly && (
            <Button
              size="sm"
              disabled={busy || incident.fixAskedAt !== null}
              onClick={() => act(() => host.invoke('deploy.fixIncident', card.projectId))}
            >
              {incident.fixAskedAt !== null ? t('Asked to fix it') : t('Fix it')}
            </Button>
          )}
        </div>
      )}
      {setting === 'ci' ? (
        <CiSetupDialog
          project={{ id: card.projectId, name: card.projectName }}
          repos={repos}
          onClose={() => setSetting(null)}
          onOpened={(taskId) => openThread(taskId)}
        />
      ) : (
        setting && (
          <Dialog
            title={t(SETTING_TITLE[setting], { 0: card.projectName })}
            confirmLabel={t('Done')}
            cancellable={false}
            onConfirm={() => {
              setSetting(null)
              refresh()
            }}
            onCancel={() => {
              setSetting(null)
              refresh()
            }}
          >
            {SECTIONS[setting](card.projectId, repos[0]?.id ?? null)}
          </Dialog>
        )
      )}
    </article>
  )
}

/** A menu row that switches something, with its state at the end. */
function Toggle({ label, on }: { label: string; on: boolean }) {
  return (
    <>
      {label}
      <span className="muted">{on ? t('On') : t('Off')}</span>
    </>
  )
}

const SECTIONS: Record<Exclude<Setting, 'ci'>, (projectId: string, repoId: string | null) => ReactNode> = {
  address: (projectId) => <LiveAddressSection projectId={projectId} />,
  ship: (projectId) => <ShipSection projectId={projectId} />,
  database: (projectId) => <ProductionDatabaseSection projectId={projectId} />,
  local: (projectId, repoId) => <LocalAppSection projectId={projectId} repoId={repoId} />,
}

/**
 * The card as a thread's transcript shows it: what the agent read, then the project read again from the host while it is on
 * screen, so a card from this morning says how the app is doing now.
 */
export function LiveChatCard({ card }: { card: LiveCard }) {
  const host = useHost()
  const { data } = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'deploy.card', card.projectId),
    queryFn: () => queryInvokerFor(host.id)('deploy.card', card.projectId),
    staleTime: 60_000,
    retry: false,
  })
  return (
    <div className="my-3">
      <LiveCardView card={data ?? card} />
    </div>
  )
}
