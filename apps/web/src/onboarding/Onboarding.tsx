import { useCallback, useEffect, useState } from 'react'
import { cn } from 'cn'
import { History } from '@/icons'
import { providerEnabled, type ProviderStatus } from '@ramu/shared/providers/providers'
import type { AgentProvider, FallbackStep } from '@ramu/shared/types'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { DEFAULT_APP_PREFERENCES, type AppPreferences } from '@ramu/shared/types'
import { threadNoticesOn, withThreadNotices } from '@ramu/shared/chat/noticeRouting'
import { Button } from '@/components/desktop-button'
import { PRIMARY_ACTION_CLASS } from '@/components/button-classes'
import { deviceStorage } from '../deviceStorage'
import { effortDisplayName, modelDisplayName, useModelSets } from '../models/ModelSets'
import { useAppSettings } from '../settings/AppSettings'
import { invoke } from '../ipc'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { activeProviders, providerChoice, withDefaultModel, withModelStep } from './defaultModel'
import { STEP_KINDS, stepIndex, type StepKind } from './flow'
import { AccessStep, AgentsStep, AwayStep, ReviewStep, TokensStep } from './OnboardingSteps'
import { applyTokenChoices, sameChoices, tokenChoicesOf, type TokenChoices } from './tokenChoices'
import { useWorkspace } from '../workspace/workspace'
import { focusComposer } from '../composer/ComposerInput'

const TEXT: Record<StepKind, { name: string; title: string; lead: string }> = {
  agents: {
    name: 'Sign in',
    title: 'Sign in to your agents',
    lead: 'Ramu runs the agents you already use, signed in with your own accounts. Each starts on its recommended model; change it later in Settings → Models.',
  },
  tokens: {
    name: 'Token use',
    title: 'Choose how many tokens agents spend',
    lead: 'These features help agents but spend model tokens. Change them later in Settings.',
  },
  review: {
    name: 'A second look',
    title: 'Get a second look',
    lead: 'Another model can read your changes before they go out. Change it later in Settings → Review before pull requests.',
  },
  access: {
    name: 'Access',
    title: 'Choose what agents do without asking',
    lead: 'New threads start with this access. Change it for one thread in the composer, or later in Settings.',
  },
  away: {
    name: 'While you’re away',
    title: 'Keep threads going while you’re away',
    lead: 'Ramu keeps working and tells you when something needs you, here or on your phone.',
  },
}

/** The step a reopened app returns to, on this device. */
const PROGRESS_KEY = 'ramu.onboarding-step'
const savedStep = (): string | null => deviceStorage.getItem(PROGRESS_KEY) || null

/** Typing in a field, or pressing a control or a menu item, keeps Enter's own meaning there. */
const OWN_ENTER = 'button, a, textarea, [role="combobox"], [role="listbox"], [role="option"], [role^="menu"]'

/**
 * First-run setup in five steps: signing in to the agents (each on its recommended model), the features that spend
 * tokens, a review before pull requests, default access, and what happens while the person is away (keep working,
 * notifications, the phone). Every step is prefilled, so Continue alone finishes it; everything else keeps its default
 * and changes in Settings. Finishing opens New thread in Threads, with no project and the message box focused, ready
 * for the first task. The language follows the system; it changes in Settings → Appearance.
 */
export function Onboarding() {
  useLanguage()
  const models = useModelSets()
  const app = useAppSettings()
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState(0)
  const [furthest, setFurthest] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [statuses, setStatuses] = useState<ProviderStatus[] | null>(null)
  const [leadPick, setLeadPick] = useState<AgentProvider>(models.initialSettings.provider)
  // Null until the person flips the switch, so the default can follow the providers signed in meanwhile.
  const [review, setReview] = useState<boolean | null>(null)
  // Setup suggests Auto, where the provider's own reviewer stops risky commands. A host that already chose a mode keeps
  // it; the stored default stays Full access so hosts set up before this keep what they had.
  const [access, setAccess] = useState<AppPreferences['defaultAccess']>(() =>
    app.preferences.defaultAccess === DEFAULT_APP_PREFERENCES.defaultAccess ? 'auto' : app.preferences.defaultAccess,
  )
  const [keepWorking, setKeepWorking] = useState(true)
  const [notify, setNotify] = useState(() => threadNoticesOn(app.preferences.notifications.muted))
  const [tokens, setTokens] = useState<TokenChoices>(() => tokenChoicesOf(app.preferences))
  const ws = useWorkspace()

  const all = models.catalogs.flatMap((catalog) => catalog.models)
  const enabled = (provider: AgentProvider) => providerEnabled(app.preferences.providerBinaries, provider)
  const installed =
    statuses?.filter((status) => status.installed && enabled(status.provider)).map((status) => status.provider) ?? []
  const providers = activeProviders(installed, all, leadPick)
  const lead = providers[0] ?? leadPick
  const signedIn = providers.filter(
    (provider) => statuses?.find((status) => status.provider === provider)?.signIn?.default?.signedIn !== false,
  )
  // A second look is worth its tokens by default when it comes from a different provider's model.
  const reviewOn = review ?? (app.preferences.pullRequestReview.enabled || signedIn.length > 1)
  const key = STEP_KINDS[step]!

  const refresh = useCallback(async () => {
    setError('')
    try {
      setStatuses(await invoke('providers.status'))
    } catch (e) {
      setError(errorText(e))
    }
  }, [])

  useEffect(() => {
    void invoke('onboarding.get')
      .then(({ needed }) => {
        setOpen(needed)
        if (!needed) return
        void refresh()
        const restored = savedStep()
        if (restored) {
          setStep(stepIndex(restored))
          setFurthest(stepIndex(restored))
        }
      })
      .catch(() => {})
  }, [refresh])

  const finish = async () => {
    try {
      await invoke('onboarding.complete')
      deviceStorage.removeItem(PROGRESS_KEY)
      setOpen(false)
    } catch (e) {
      setError(errorText(e))
    }
  }

  /** Each provider's recommended model and effort, the default agent's where new threads start. */
  const saveModels = async () => {
    let next = models.preferences
    for (const provider of providers) {
      const choice = providerChoice(models.initialSettings, provider, all)
      const model = all.find((entry) => entry.provider === provider && entry.id === choice.model)
      const name = model ? `${modelDisplayName(model.name)} ${effortDisplayName(choice.effort, provider)}` : ''
      next = (provider === lead ? withDefaultModel : withModelStep)(next, choice, name.trim())
    }
    if (next !== models.preferences) await models.save(next)
  }

  /** The advisor starts on the default agent's model, when setup turns it on and it has none yet. */
  const advisorStep = (): FallbackStep | null => {
    const choice = providerChoice(models.initialSettings, lead, all)
    return choice.model
      ? { id: crypto.randomUUID(), provider: choice.provider, model: choice.model, effort: choice.effort }
      : null
  }

  /** The host keeps running after the app closes, starts at login where this computer can, and stays awake. */
  const keepHostWorking = async () => {
    const status = await invoke('background.status')
    if (status.keepRunning === false) await invoke('background.keepRunning', true)
    if (status.loginSupported && !status.loginEnabled) await invoke('background.login', true)
  }

  // Each step saves what it changed when the person moves on, so leaving early keeps what they chose.
  const saveStep = async () => {
    if (key === 'agents') {
      if (!all.some((entry) => installed.includes(entry.provider))) void models.reload().catch(() => {})
      await saveModels()
    }
    if (key === 'review' && reviewOn !== app.preferences.pullRequestReview.enabled)
      await app.save({
        ...app.preferences,
        pullRequestReview: { ...app.preferences.pullRequestReview, enabled: reviewOn },
      })
    if (key === 'tokens' && !sameChoices(tokens, tokenChoicesOf(app.preferences)))
      await app.save(applyTokenChoices(app.preferences, tokens, advisorStep()))
    if (key === 'access' && access !== app.preferences.defaultAccess)
      await app.save({ ...app.preferences, defaultAccess: access })
    if (key === 'away') {
      if (keepWorking) await keepHostWorking()
      const keepAwake = keepWorking || app.preferences.keepAwake
      const { notifications } = app.preferences
      if (keepAwake !== app.preferences.keepAwake || notify !== threadNoticesOn(notifications.muted))
        await app.save({
          ...app.preferences,
          keepAwake,
          notifications: { ...notifications, muted: withThreadNotices(notifications.muted, notify) },
        })
    }
  }

  const go = async (target: number) => {
    setBusy(true)
    setError('')
    try {
      if (target > step) await saveStep()
      if (target >= STEP_KINDS.length) {
        await finish()
        // Setup ends on New thread in Threads, so the first task is one message away.
        ws.showSection('projects')
        ws.newTask()
        requestAnimationFrame(() => focusComposer(document.body))
        return
      }
      move(target)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  /** Moves on without saving this step, leaving its setting as it was. */
  const move = (next: number) => {
    setError('')
    setStep(next)
    setFurthest((reached) => Math.max(reached, next))
    deviceStorage.setItem(PROGRESS_KEY, STEP_KINDS[next]!)
  }

  /** Turning an agent on or off saves at once: the steps that follow ask only about the agents that run here. */
  const setEnabled = (target: AgentProvider, on: boolean) => {
    const config = app.preferences.providerBinaries
    void app
      .save({
        ...app.preferences,
        providerBinaries: { ...config, [target]: { binary: '', ...config[target], enabled: on } },
      })
      .catch((e: unknown) => setError(errorText(e)))
  }

  /** Restoring brings the choices these steps would make. Setup counts as done once a restore is applied. */
  const restore = (target?: string) => {
    setOpen(false)
    window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'providers', target } }))
  }

  if (!open) return null
  const last = step === STEP_KINDS.length - 1
  const text = TEXT[key]
  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(next, details) => {
        if (next) return
        if (busy) details.cancel()
        else void finish()
      }}
    >
      <DialogContent
        showCloseButton={false}
        // Focus stays where setup leaves the person, such as New thread's message box.
        finalFocus={false}
        aria-describedby="onboarding-lead"
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.defaultPrevented || busy) return
          if (event.target instanceof Element && event.target.closest(OWN_ENTER)) return
          event.preventDefault()
          void go(step + 1)
        }}
        className="onboarding flex max-h-[calc(100vh-48px)] w-[min(600px,calc(100vw-48px))] sm:max-w-none flex-col gap-0 overflow-hidden rounded-(--radius-m) p-0 [background:var(--float-bg)] [-webkit-backdrop-filter:var(--float-blur)] [backdrop-filter:var(--float-blur)] [border:0] [box-shadow:var(--shadow-float),_var(--float-highlight)]"
      >
        <div className="flex-none px-6 pt-5 pb-3">
          <nav aria-label={t('Setup steps')} className="mb-4 flex items-center gap-1.5">
            {STEP_KINDS.map((entry, at) => (
              <Button
                key={entry}
                variant="ghost"
                // Steps already seen are one click away; later ones open through Continue so each saves in order.
                disabled={busy || at > furthest || at === step}
                aria-current={at === step ? 'step' : undefined}
                aria-label={t('Step {0} of {1}: {2}', { 0: at + 1, 1: STEP_KINDS.length, 2: t(TEXT[entry].name) })}
                title={t(TEXT[entry].name)}
                onClick={() => void go(at)}
                className="h-auto min-h-0 flex-1 rounded-full p-0 py-1.5 hover:bg-transparent disabled:opacity-100"
              >
                <span
                  aria-hidden
                  className={cn(
                    'block h-1 w-full rounded-full transition-colors',
                    at <= step ? 'bg-primary' : at <= furthest ? 'bg-primary/40' : 'bg-(--line)',
                  )}
                />
              </Button>
            ))}
          </nav>
          <p className="m-0 mb-1 text-caption text-(--text-3)">
            {t('Welcome to Ramu')} · {t('Step {0} of {1}', { 0: step + 1, 1: STEP_KINDS.length })} · {t(text.name)}
          </p>
          <DialogTitle className="m-0 text-heading font-semibold tracking-[-0.01em]">{t(text.title)}</DialogTitle>
          <p id="onboarding-lead" className="m-0 mt-1.5 text-control text-muted-foreground">
            {t(text.lead)}
          </p>
        </div>
        {/* A little room at the top: the scroll area clips a first card's border and focus ring otherwise. */}
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-1 pb-4">
          {key === 'agents' && (
            <section
              className="mb-2.5 flex flex-wrap items-center gap-2 rounded-(--radius-m) bg-sunken px-3 py-2.5 shadow-[inset_0_0_0_1px_var(--line)]"
              aria-label={t('Restore your settings?')}
            >
              <History size={16} className="flex-none text-(--text-3)" />
              <div className="min-w-0 flex-1">
                <strong className="block font-semibold">{t('Restore your settings?')}</strong>
                <p className="m-0 text-caption text-(--text-3)">
                  {t(
                    'Bring theme, models, rules and identities from a backup or another of your hosts. Nothing changes until you review it.',
                  )}
                </p>
              </div>
              <Button size="sm" variant="secondary" onClick={() => restore()}>
                {t('From a backup')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => restore('Copy settings')}>
                {t('From another host')}
              </Button>
            </section>
          )}
          {key === 'agents' && (
            <AgentsStep
              statuses={statuses}
              enabled={enabled}
              onEnabled={setEnabled}
              lead={providers.length ? lead : undefined}
              // In the host's own order: the list stays put when another agent is picked.
              leads={installed.filter((entry) => providers.includes(entry))}
              onLead={setLeadPick}
              onRefresh={refresh}
              onError={setError}
            />
          )}
          {key === 'review' && <ReviewStep on={reviewOn} onChange={setReview} second={signedIn.length > 1} />}
          {key === 'tokens' && <TokensStep choices={tokens} onChoices={setTokens} />}
          {key === 'access' && <AccessStep access={access} onAccess={setAccess} />}
          {key === 'away' && (
            <AwayStep
              keepWorking={keepWorking}
              onKeepWorking={setKeepWorking}
              notify={notify}
              onNotify={setNotify}
              onError={setError}
            />
          )}
        </div>
        {error && (
          <p role="alert" className="m-0 px-6 pb-2 text-caption text-bad">
            {error}
          </p>
        )}
        <div className="flex h-14 flex-none items-center gap-2 border-t border-(--line) px-6">
          <Button variant="ghost" disabled={busy} onClick={() => void finish()}>
            {t('Set up later')}
          </Button>
          <span className="flex-1" />
          {step > 0 && (
            <Button variant="outline" disabled={busy} onClick={() => void go(step - 1)}>
              {t('Back')}
            </Button>
          )}
          <Button
            variant="default"
            className={cn(PRIMARY_ACTION_CLASS, 'whitespace-nowrap')}
            disabled={busy}
            onClick={() => void go(step + 1)}
          >
            {last ? t('Start working') : t('Continue')}
            <kbd aria-hidden>↩</kbd>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
