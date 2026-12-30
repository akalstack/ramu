import { t, useLanguage } from '../i18n'
import { choosesSpeed } from '@ramu/shared/providers/routing'
import { providerName } from '@ramu/shared/providers/providers'
import { Button } from '@/components/desktop-button'
import { Check, ChevronDown, Clock3, X, Zap } from '@/icons'
import { useEffect, useRef, useState } from 'react'
import type { AgentSettings } from '@ramu/shared/types'
import { EffortRow } from './EffortRow'
import { AccountList, AccountRow, useLoginChoices } from './AccountPicker'
import { LoginBadge } from './LoginBadge'
import { ModelPicker } from './ModelPicker'
import { takeModelListRequest } from './modelPickerRequest'
import { ProviderIcon } from './ProviderIcon'
import { Menu } from '../Menu'
import { effortDisplayName, modelDisplayName, useModelSets } from './ModelSets'
import { modelLabel } from '@ramu/shared/providers/modelLabel'
import { withOwnLogin } from '@ramu/shared/providers/workModel'
import { useModelLimits } from '../settings/modelLimits'
import { resetText, useUsage } from '../settings/Usage'

/** `current` is what the chat runs now; a different choice waiting for the next send shows in the transcript. */
export function ModelBar({
  settings: value,
  current,
  onChange,
  disabled,
  running = false,
  settingsHost,
  loginPending = false,
  showLogin = true,
}: {
  settings: AgentSettings
  current?: AgentSettings
  onChange: (settings: AgentSettings) => void
  disabled: boolean
  running?: boolean
  /** The host whose Settings › Model sets the settings button opens, for a bar on another host's models. */
  settingsHost?: string
  /** The thread has not started: a login it does not name is chosen when it starts, so none is shown as its own. */
  loginPending?: boolean
  /** Off where the login is set up beside the bar; see `LoginPicker`. */
  showLogin?: boolean
}) {
  useLanguage()
  const { preferences, catalogs } = useModelSets()
  type PendingModel = { choice: Pick<AgentSettings, 'provider' | 'model' | 'effort' | 'serviceTier'>; deadline: number }
  const [pending, setPending] = useState<PendingModel | null>(null)
  const pendingRef = useRef<PendingModel | null>(null)
  const [seconds, setSeconds] = useState(5)
  const latest = useRef({ value, onChange, running, disabled })
  latest.current = { value, onChange, running, disabled }
  const settings = pending ? withOwnLogin(value, { ...value, ...pending.choice }) : value
  const clearPending = () => {
    pendingRef.current = null
    setPending(null)
  }
  const stage = (next: AgentSettings, deadline: number) => {
    const choice = { provider: next.provider, model: next.model, effort: next.effort, serviceTier: next.serviceTier }
    const update = { choice, deadline }
    pendingRef.current = update
    setPending(update)
  }
  const applyPending = () => {
    const next = pendingRef.current
    clearPending()
    if (next && latest.current.running && !latest.current.disabled)
      latest.current.onChange(withOwnLogin(latest.current.value, { ...latest.current.value, ...next.choice }))
  }
  const change = (next: AgentSettings) => {
    if (pendingRef.current) stage(next, pendingRef.current.deadline)
    else onChange(next)
  }
  const selectModel = (next: AgentSettings) => {
    if (!running) {
      clearPending()
      onChange(next)
      return
    }
    const applied = current ?? value
    if (next.provider === applied.provider && next.model === applied.model) {
      clearPending()
      return
    }
    const deadline = Date.now() + 5000
    setSeconds(5)
    stage(next, deadline)
  }
  const applied = current ?? value
  const appliedKey = `${applied.provider}:${applied.model}:${applied.effort ?? ''}`
  const seen = useRef({ appliedKey, disabled })
  useEffect(() => {
    const next = pendingRef.current
    const unchanged = seen.current.appliedKey === appliedKey && seen.current.disabled === disabled
    seen.current = { appliedKey, disabled }
    clearPending()
    // The turn ended or stopped to ask during the countdown: the choice is kept for what comes next, not dropped.
    if (next && unchanged && !running && !disabled)
      latest.current.onChange(withOwnLogin(latest.current.value, { ...latest.current.value, ...next.choice }))
  }, [running, disabled, appliedKey])
  useEffect(() => {
    if (!pending || !running || disabled) return
    const tick = () => {
      const next = pendingRef.current
      if (!next) return
      setSeconds(Math.max(0, Math.ceil((next.deadline - Date.now()) / 1000)))
      if (Date.now() >= next.deadline) {
        applyPending()
      }
    }
    const timer = window.setInterval(tick, 100)
    return () => window.clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [pending?.deadline, running, disabled] by design; the values it reads beyond these are current as of that run
  }, [pending?.deadline, running, disabled])

  const [picker, setPicker] = useState<'model' | 'account'>('model')
  const [presets, setPresets] = useState(false)
  const ownLogins = useLoginChoices(value, loginPending)
  const logins = showLogin ? ownLogins : null
  // The login this thread uses is at its usage limit: the chip marks it, as the phone's does, before a message is sent
  // into the wait. With several logins only the chosen one counts; another login's limit says nothing about this one.
  const provider = useModelLimits().model(
    useUsage().filter((reading) => reading.provider === settings.provider),
    settings.provider,
    settings.model,
  )
  const own = logins && !logins.undecided ? logins.usage(logins.current) : undefined
  const limited = logins
    ? own?.limited
      ? own.reading
      : undefined
    : provider?.status === 'limited'
      ? provider
      : undefined
  const limit = limited ? [t('Limit reached'), resetText(limited.resetsAt)].filter(Boolean).join(' · ') : null
  const models = catalogs.flatMap((catalog) => catalog.models)
  const model =
    models.find((entry) => entry.provider === settings.provider && entry.id === settings.model) ??
    (!settings.model ? models.find((entry) => entry.provider === settings.provider && entry.isDefault) : undefined)
  const shownEffort = settings.effort ?? model?.defaultEffort ?? null
  const effortName = effortDisplayName(shownEffort, settings.provider)
  const modelName = model
    ? modelLabel(model).name
    : modelDisplayName(settings.model || `${providerName(settings.provider)} default`)
  const fastSupported = choosesSpeed(settings.provider, model)
  const fast = fastSupported && settings.serviceTier === 'fast'
  /** Whether a preset names just this model and effort, so the menu can open on it. */
  const inPreset = preferences.sets.some((set) =>
    set.steps.some(
      (step) =>
        step.provider === settings.provider &&
        (step.model === settings.model || step.model === model?.id) &&
        (step.effort ?? model?.defaultEffort ?? null) === shownEffort,
    ),
  )
  const open = () => {
    const asked = takeModelListRequest()
    setPicker('model')
    // "Presets" as the picker style opens on them while one is in use; every model is one press away either way.
    setPresets(!asked && (preferences.defaultBarMode ?? 'model') === 'model' && inPreset)
  }
  const openSettings = (section: string, target?: string) =>
    window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section, target, host: settingsHost } }))
  return (
    <>
      <Menu
        standard
        label={t('Model and effort controls')}
        className="control-btn model-bar-trigger h-8 min-w-0 gap-2 px-2 text-sm [&>span]:truncate"
        disabled={disabled}
        onOpen={open}
        menuClassName={`model-controls-menu ${picker === 'model' ? 'model-menu w-[256px] max-h-[min(420px,_calc(100vh_-_24px))] overflow-y-auto embedded-model-menu [&:has(.model-picker)]:w-[420px] [&:has(.model-picker)]:p-0 [&:has(.model-picker)]:max-h-[none] [&:has(.model-picker)]:overflow-hidden w-[300px] max-w-[calc(100vw_-_16px)] max-h-[min(480px,_calc(100vh_-_16px))] overflow-y-auto' : 'w-[300px] max-w-[calc(100vw_-_16px)]'}`}
        icon={
          <>
            {fast ? <Zap size={13} /> : <ProviderIcon provider={settings.provider} size={14} />}
            <span
              className="flex min-w-0 items-baseline gap-1"
              title={
                pending
                  ? t('Applying model in {0}s', { 0: seconds })
                  : limit
                    ? `${modelName} · ${limit}`
                    : logins
                      ? `${modelName} · ${logins.undecided ? t('Login chosen when it starts') : logins.name(logins.current)}`
                      : modelName
              }
            >
              {/* A long model id (an OpenCode route) is cut short so the effort and the rest of the bar stay visible. */}
              <span className={`max-w-[180px] truncate ${limit ? 'text-need' : ''}`}>{modelName}</span>
              <span className="muted flex-none text-muted-foreground">{effortName}</span>
            </span>
            {logins && !logins.undecided && (
              <LoginBadge badge={logins.badge(logins.current)} name={logins.name(logins.current)} />
            )}
            {limit && <Clock3 size={12} className="flex-none text-need" role="img" aria-label={limit} />}
            <ChevronDown size={12} />
          </>
        }
        items={[]}
        header={
          picker === 'account' && logins ? (
            <AccountList
              settings={value}
              choices={logins}
              // A login is not a model: it applies like any other setting, not through the running-model countdown.
              onChange={(next) => latest.current.onChange(next)}
              onDone={() => setPicker('model')}
            />
          ) : (
            <ModelPicker
              settings={settings}
              onChange={selectModel}
              onStep={(next) => {
                clearPending()
                onChange(next)
              }}
              presets={presets}
              onPresets={() => openSettings('models', 'Model sets')}
              onProviders={() => openSettings('providers')}
              effort={<EffortRow settings={settings} model={model} disabled={disabled} onChange={change} />}
              account={
                logins && <AccountRow choices={logins} disabled={disabled} onOpen={() => setPicker('account')} />
              }
            />
          )
        }
      />
      {pending && running && (
        <span
          className="inline-flex flex-wrap items-center gap-1 text-caption text-muted-foreground"
          data-model-countdown
        >
          <span className="inline-flex items-center gap-1.5 px-1 tabular-nums" role="status">
            <Clock3 size={13} aria-hidden="true" />
            {t('Applying model in {0}s', { 0: seconds })}
          </span>
          <Button
            variant="secondary"
            size="sm"
            className="small gap-1.5 text-muted-foreground"
            aria-label={t('Apply model change now')}
            onClick={applyPending}
          >
            <Check className="size-3.5" aria-hidden="true" />
            {t('Apply now')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="ghost small gap-1.5 border-transparent bg-transparent hover:bg-hover"
            aria-label={t('Cancel model change')}
            onClick={clearPending}
          >
            <X className="size-3.5" aria-hidden="true" />
            {t('Cancel')}
          </Button>
        </span>
      )}
    </>
  )
}
