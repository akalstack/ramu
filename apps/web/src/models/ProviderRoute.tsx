import { t, useLanguage } from '../i18n'
import { ArrowRight, Gauge } from '@/icons'
import { useEffect, useState } from 'react'
import type { AgentSettings, FallbackStep, NextMessageRoute } from '@ramu/shared/types'
import { providerName } from '@ramu/shared/providers/providers'
import { useAccountLabel } from '../settings/accountNames'
import { useAppSettings } from '../settings/AppSettings'
import { useHost } from '../workspace/HostProvider'
import { keepReading, lastReading } from '../lib/lastReading'
import { Menu, type MenuEntry } from '../Menu'
import { autoResumeSection, type AutoResumeControl } from './autoResumeMenu'
import { modelDisplayName, useModelSets } from './ModelSets'
import { ProviderIcon } from './ProviderIcon'
import { usageTone, useUsage, useAccountUsage, windowLabel } from '../settings/Usage'
import { usageLeftPercent } from '@ramu/shared/usage/presentation'
import { defaultOrder, ownPeak, ownReadings, planRoute } from '@ramu/shared/providers/routing'

/** Shows usage-limit fallback for the next message. */
/** The composer's filled chip: only the fill changes on hover, and there is no border, so nothing shifts. */
export const CHIP =
  'h-6 min-h-6 gap-[5px] rounded-(--radius-full) border-0 bg-hover px-2 text-caption font-normal text-muted-foreground [box-shadow:none] [transition:background-color_140ms_ease,color_140ms_ease] hover:bg-hover hover:text-foreground [&.on]:bg-hover [&.on]:text-foreground [&_svg]:flex-none [&_svg]:text-muted-foreground [&.warn]:text-need [&.bad]:bg-[color-mix(in_srgb,var(--bad)_12%,transparent)] [&.bad]:text-bad [&.bad:hover]:bg-[color-mix(in_srgb,var(--bad)_20%,transparent)] [&.warn_svg]:text-need [&.bad_svg]:text-bad [&.switching]:text-foreground [&_.route-reason]:text-muted-foreground'

const settingsItem = (): MenuEntry => ({
  key: 'settings',
  label: t('Fallback settings…'),
  onSelect: () =>
    window.dispatchEvent(
      new CustomEvent('ramu:settings', { detail: { section: 'models', target: 'Provider fallback' } }),
    ),
})
const autoResumeItems = (autoResume?: AutoResumeControl): MenuEntry[] =>
  autoResume ? [...autoResumeSection(autoResume), { key: 'auto-resume-sep', separator: true }] : []

export function ProviderRouteChip({
  sessionId,
  settings,
  limited = false,
  autoResume,
  readOnly = false,
}: {
  readOnly?: boolean
  sessionId: string
  settings: AgentSettings
  /** The thread is at a usage limit right now: the chip marks "Limit reached" and always shows. */
  limited?: boolean
  /** This thread's Auto-resume choice, offered in the menu so it can be set before a limit too. */
  autoResume?: AutoResumeControl
}) {
  useLanguage()
  const { invoke, id: host } = useHost()
  const scope = `${host}:${sessionId}`
  const selectedUsage = useUsage()
  const allUsage = useAccountUsage()
  const usage = allUsage.length ? allUsage : selectedUsage
  const { preferences } = useAppSettings()
  const mention = useAccountLabel('mention')
  const { catalogs } = useModelSets()
  // Both of the host's answers are kept, so a thread opened again draws the same chip at once.
  const [hold, setHold] = useState<'message' | 'chat' | 'picked' | null>(() => lastReading('route-hold', scope) ?? null)
  // Refresh any explicit usage-limit hold when the model changes.
  useEffect(() => {
    void invoke('agent.providerHold', sessionId).then(
      (next) => {
        keepReading('route-hold', scope, next)
        setHold(next)
      },
      () => {},
    )
  }, [sessionId, scope, settings.provider, settings.model, invoke])
  // The host's own answer for the next message; without one, the local estimate below stands.
  const [hosted, setHosted] = useState<NextMessageRoute | null>(() => lastReading('next-route', scope) ?? null)
  const usageKey = usage
    .map((r) => `${r.provider}:${r.accountId ?? ''}:${r.window}:${r.usedPercent}:${r.status}`)
    .join()
  useEffect(() => {
    let current = true
    void invoke('agent.nextRoute', sessionId).then(
      (projection) => {
        if (!current) return
        const next = projection.state === 'unknown' ? null : projection
        keepReading('next-route', scope, next)
        setHosted(next)
      },
      // A failed read keeps the answer already shown.
      () => {},
    )
    return () => {
      current = false
    }
  }, [
    sessionId,
    settings.provider,
    settings.model,
    settings.accountId,
    settings.autoFallback,
    usageKey,
    hold,
    scope,
    invoke,
  ])
  const now = Date.now()
  // Readings count only until their window resets, exactly as the main process sees them.
  const ownUsage = ownReadings(usage, settings, preferences.providerBinaries)
  const peak = ownPeak(usage, settings, preferences.providerBinaries, catalogs, now)
  const order = preferences.fallback.order ?? defaultOrder(catalogs)
  // The chat's own flag decides: the global default only seeds it when a chat starts.
  const estimate = planRoute(settings, order, {
    usage: ownUsage,
    accounts: { configuration: preferences.providerBinaries, usage },
    catalogs,
    switchAt: preferences.fallback.switchAt,
    now,
  })
  const route = hosted
    ? hosted.state === 'switch'
      ? { step: { id: '', provider: hosted.provider, model: hosted.model, effort: null, accountId: hosted.accountId } }
      : null
    : estimate
  const resumeItems = autoResumeItems(autoResume)
  const next = route?.step
  const held = hold === 'message' || hold === 'chat' || (hosted?.state === 'switch' && !!hosted.held)
  const switching = !!route && !held
  // Only a limit, a kept route or a switch has a chip above the composer; near-limit usage alone stays in the meters.
  if (!limited && !switching && !held) return null
  const reason = peak
    ? `${providerName(settings.provider)} ${windowLabel(peak, true)} ${peak.status === 'limited' ? t('limited') : t('{0}% left', { '0': usageLeftPercent(peak) ?? 0 })}`
    : t('Plan usage')
  const tone = peak ? usageTone(peak) : ''
  const keep = (chosen: 'message' | 'chat' | null) => {
    setHold(chosen)
    keepReading('route-hold', scope, chosen)
    void invoke('agent.holdProvider', sessionId, chosen).catch(() => {})
  }
  const name = (step: FallbackStep & { accountId?: string }) => {
    const model = catalogs.find((c) => c.provider === step.provider)?.models.find((m) => m.id === step.model)
    const name = model ? modelDisplayName(model.name) : providerName(step.provider)
    const account = step.accountId === undefined ? null : mention(step.provider, step.accountId)
    return account ? `${name} · ${account}` : name
  }
  if (limited)
    return (
      <Menu
        disabled={readOnly}
        label={t('{0} · Limit reached', { '0': providerName(settings.provider) })}
        className={`route-chip warn ${CHIP}`}
        // The tray above the composer says "Limit reached" and when it lifts; the chip names it in a word and keeps the
        // switches.
        icon={
          <>
            <Gauge size={13} /> <span className="chip-label">{t('Limit')}</span>
          </>
        }
        items={[
          { key: 'about', heading: t('{0} · Limit reached', { '0': providerName(settings.provider) }) },
          ...resumeItems,
          settingsItem(),
        ]}
      />
    )
  const release =
    held && next
      ? [
          {
            key: 'release',
            label: t('Use the fallback ({0}) again', { '0': providerName(next.provider) }),
            onSelect: () => keep(null),
          },
        ]
      : held
        ? [{ key: 'release', label: t('Use the fallback again'), onSelect: () => keep(null) }]
        : []
  if (!switching)
    return (
      <Menu
        disabled={readOnly}
        label={t('Keeping {0}', { '0': providerName(settings.provider) })}
        className={`route-chip ${CHIP}`}
        icon={
          <>
            <Gauge size={13} />
            <span>{t('Keeping {0}', { '0': providerName(settings.provider) })}</span>
          </>
        }
        items={[...release, ...resumeItems, settingsItem()]}
      />
    )
  return (
    <Menu
      disabled={readOnly}
      label={t('Sending with {0}: {1}', { '0': providerName(next!.provider), '1': reason })}
      className={`route-chip switching ${tone} ${CHIP}`}
      icon={
        <>
          <ArrowRight size={13} />
          <ProviderIcon provider={next!.provider} size={13} />
          <span>{name(next!)}</span>
          <span className="route-reason">{reason}</span>
        </>
      }
      items={[
        {
          key: 'about',
          heading: t('Next message goes to {0} with the conversation handed over', {
            '0': providerName(next!.provider),
          }),
        },
        {
          key: 'message',
          label: t('Keep {0} for this message', { '0': providerName(settings.provider) }),
          onSelect: () => keep('message'),
        },
        {
          key: 'chat',
          label: t('Keep {0} for this thread', { '0': providerName(settings.provider) }),
          title: t('Until its limit resets'),
          onSelect: () => keep('chat'),
        },
        { key: 'sep', separator: true },
        ...resumeItems,
        settingsItem(),
      ]}
    />
  )
}
