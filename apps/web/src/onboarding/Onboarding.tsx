import { useCallback, useEffect, useRef, useState } from 'react'
import { History } from '@/icons'
import { providerEnabled, type ProviderStatus } from '@ramu/shared/providers/providers'
import {
  FIRST_CHAT_EXAMPLES,
  FIRST_CHAT_EXPLAINED,
  FIRST_THREAD_PROMPT,
  FIRST_THREAD_TITLE,
  FIRST_RUN_STEPS,
  type FirstRunStep,
  type FirstRunView,
} from '@ramu/shared/firstRun'
import type { AgentProvider } from '@ramu/shared/types'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/desktop-button'
import { effortDisplayName, modelDisplayName, useModelSets } from '../models/ModelSets'
import { useAppSettings } from '../settings/AppSettings'
import { invoke } from '../ipc'
import { ownHostId } from '../hosts'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import {
  activeProviders,
  asksAboutModels,
  providerChoice,
  suggestedFallback,
  withDefaultModel,
  withModelStep,
  withSuggestedFallback,
  type DefaultModelChoice,
} from './defaultModel'
import { ModelSetup } from './ModelSetup'
import { AgentsStep, ChatStep, FinishStep, ProjectsStep, StepList, stepName } from './OnboardingSteps'
import { beginChat } from '../chat/beginChat'
import { chatSentOn } from '../chat/newChat'
import { deviceStorage } from '../deviceStorage'
import { CHATS_FOLDED_KEY } from '../navigation/SidebarChats'
import { useWorkspace } from '../workspace/workspace'
import { useAddProject } from '../workspace/addProject'
import { beginThread } from '../workspace/beginThread'

type Shown = FirstRunStep | 'done'

const LEADS: Record<FirstRunStep, string> = {
  provider:
    'Ramu runs the agents you already use, with your own accounts. Agents signed in on this computer are connected already.',
  projects: 'Add the repositories you work in. The ones you used lately are listed first.',
  thread: FIRST_CHAT_EXPLAINED,
}

/** The step to show: the first one still to do, or the end once every step is done or skipped. */
const nextShown = (view: FirstRunView): Shown => view.steps.find((step) => step.state === 'current')?.step ?? 'done'

/** Help › Getting started opens setup again on this window. */
export const FIRST_RUN_EVENT = 'ramu:first-run'

/**
 * First run in three steps the host keeps track of: connect a provider (agents already signed in count with no click),
 * add projects (recent repositories one click each) and start a first chat, or a first thread in an added project. Each
 * step can be skipped; the step list shows which are done and how long each took. Finished or skipped, it does not open
 * on its own again, and Help › Getting started brings it back.
 */
export function Onboarding() {
  useLanguage()
  const models = useModelSets()
  const app = useAppSettings()
  const ws = useWorkspace()
  const addProject = useAddProject(undefined, { stay: true })
  const [open, setOpen] = useState(false)
  const [view, setView] = useState<FirstRunView | null>(null)
  const [shown, setShown] = useState<Shown>('provider')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [statuses, setStatuses] = useState<ProviderStatus[] | null>(null)
  const [leadPick, setLeadPick] = useState<AgentProvider>(models.initialSettings.provider)
  /** The login picked for the default model, for that provider only; null until the person picks one. */
  const [loginPick, setLoginPick] = useState<Pick<DefaultModelChoice, 'provider' | 'accountId'> | null>(null)
  const [fallbackAnswer, setFallbackAnswer] = useState<'add' | 'skip' | null>(null)
  const [projectPick, setProjectPick] = useState<string | null>(null)
  const [threadPrompt, setThreadPrompt] = useState(() => t(FIRST_THREAD_PROMPT))
  const [wantsThread, setWantsThread] = useState(false)
  /** Null until the person types or picks: the box then follows whether there is a project to ask about. */
  const [typed, setTyped] = useState<string | null>(null)
  const [keepWorking, setKeepWorking] = useState(true)

  const all = models.catalogs.flatMap((catalog) => catalog.models)
  const enabled = (provider: AgentProvider) => providerEnabled(app.preferences.providerBinaries, provider)
  const installed =
    statuses?.filter((status) => status.installed && enabled(status.provider)).map((status) => status.provider) ?? []
  const providers = activeProviders(installed, all, leadPick)
  const lead = providers[0] ?? leadPick
  const savedLogin = models.initialSettings.provider === lead ? models.initialSettings.accountId : undefined
  const leadLogin = loginPick?.provider === lead ? loginPick.accountId : savedLogin
  const leadModel: DefaultModelChoice = {
    ...providerChoice(models.initialSettings, lead, all),
    ...(leadLogin ? { accountId: leadLogin } : {}),
  }
  const fallback = suggestedFallback(statuses ?? [], providers, leadModel, all, app.preferences.fallback.order)
  const choiceName = ({ provider, model, effort }: DefaultModelChoice) => {
    const found = all.find((entry) => entry.provider === provider && entry.id === model)
    return found ? `${modelDisplayName(found.name)} ${effortDisplayName(effort, provider)}`.trim() : ''
  }
  const projectId =
    projectPick && ws.projects.some((project) => project.id === projectPick)
      ? projectPick
      : (ws.projects[0]?.id ?? null)
  const thread = wantsThread && ws.projects.length > 0
  const chatPrompt = typed ?? (ws.projects.length ? t(FIRST_CHAT_EXAMPLES[0]) : '')

  // Read when setup opens, which a later change to the logins does not do again.
  const providerConfig = useRef(app.preferences.providerBinaries)
  useEffect(() => {
    providerConfig.current = app.preferences.providerBinaries
  }, [app.preferences.providerBinaries])
  const refresh = useCallback(async () => {
    setError('')
    try {
      setStatuses(await invoke('providers.status'))
      // A sign-in finished here turns the step done.
      setView(await invoke('firstRun.get'))
    } catch (e) {
      setError(errorText(e))
    }
  }, [])

  const show = useCallback(
    (always: boolean) =>
      void invoke('firstRun.get')
        .then(async (next) => {
          if (!always && !next.needed) return
          const first = nextShown(next)
          // Nothing past the first step is done yet, and that one was done with no click.
          const found = first === 'projects' ? await invoke('providers.status').catch(() => null) : null
          setView(next)
          setShown(found && asksAboutModels(found, providerConfig.current) ? 'provider' : first)
          setOpen(true)
          void refresh()
        })
        // A host that cannot answer leaves setup closed.
        .catch(() => {}),
    [refresh],
  )

  // A project added here or anywhere else (the sidebar, the phone) shows in the step list at once.
  const projectCount = ws.projects.length
  useEffect(() => {
    if (open) void invoke('firstRun.get').then(setView, () => {})
  }, [open, projectCount])

  useEffect(() => {
    show(false)
    const reopen = () => show(true)
    window.addEventListener(FIRST_RUN_EVENT, reopen)
    return () => window.removeEventListener(FIRST_RUN_EVENT, reopen)
  }, [show])

  /** Each provider's recommended model and effort, the default agent's where new threads start. */
  const saveModels = async () => {
    if (!all.some((entry) => installed.includes(entry.provider))) void models.reload().catch(() => {})
    let next = models.preferences
    for (const provider of providers) {
      const choice = provider === lead ? leadModel : providerChoice(models.initialSettings, provider, all)
      next = (provider === lead ? withDefaultModel : withModelStep)(next, choice, choiceName(choice))
    }
    if (next !== models.preferences) await models.save(next)
    if (fallback && fallbackAnswer === 'add')
      await app.save(withSuggestedFallback(app.preferences, leadModel, fallback))
  }

  /** The host keeps running after the app closes, starts at login where this computer can, and stays awake. */
  const keepHostWorking = async () => {
    const status = await invoke('background.status')
    if (status.keepRunning === false) await invoke('background.keepRunning', true)
    if (status.loginSupported && !status.loginEnabled) await invoke('background.login', true)
    if (!app.preferences.keepAwake) await app.save({ ...app.preferences, keepAwake: true })
  }

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  /** Records the step done or skipped on the host and moves to the next one still to do. */
  const complete = (step: FirstRunStep, skipped: boolean) =>
    run(async () => {
      if (step === 'provider' && !skipped) await saveModels()
      // Moving on with nothing connected passes the step over; it turns done once an agent signs in.
      const unmet = step === 'provider' && view?.steps[0]?.state !== 'done'
      const next = await invoke('firstRun.mark', step, skipped || unmet)
      setView(next)
      const after = FIRST_RUN_STEPS.slice(FIRST_RUN_STEPS.indexOf(step) + 1).find(
        (entry) => next.steps.find((candidate) => candidate.step === entry)?.state !== 'done',
      )
      setShown(after ?? 'done')
    })

  const stepDone = async () => {
    setView(await invoke('firstRun.mark', 'thread'))
    setShown('done')
  }

  const startChat = () =>
    run(async () => {
      if (!chatPrompt.trim()) return
      await beginChat(ws, invoke, {
        text: chatPrompt.trim(),
        attachments: [],
        sentAt: Date.now(),
        status: t('Starting the agent…'),
        settings: models.initialSettings,
        messageId: crypto.randomUUID(),
      })
      chatSentOn(ownHostId())
      // The chat is behind this dialog: the sidebar shows it under Chats, even if that was folded before.
      deviceStorage.removeItem(CHATS_FOLDED_KEY)
      await stepDone()
    })

  const startThread = () =>
    run(async () => {
      if (!projectId || !threadPrompt.trim()) return
      const input = { projectId, title: t(FIRST_THREAD_TITLE), mode: 'current' as const }
      await beginThread(ws, invoke, input, threadPrompt.trim())
      await stepDone()
    })

  /** Ends setup; from the last screen it also applies Keep working. Skipping setup leaves the thread list on screen. */
  const finish = (fromEnd: boolean) =>
    run(async () => {
      if (fromEnd && keepWorking) await keepHostWorking()
      setView(await invoke('firstRun.finish'))
      setOpen(false)
    })

  const setEnabled = (target: AgentProvider, on: boolean) => {
    const config = app.preferences.providerBinaries
    void app
      .save({
        ...app.preferences,
        providerBinaries: { ...config, [target]: { binary: '', ...config[target], enabled: on } },
      })
      .catch((e: unknown) => setError(errorText(e)))
  }

  const openSettings = (section: string, target?: string) => {
    setOpen(false)
    window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section, target } }))
  }

  if (!open || !view) return null
  const state = shown === 'done' ? null : view.steps.find((entry) => entry.step === shown)
  const primary =
    shown === 'provider'
      ? { label: t('Continue'), disabled: false, run: () => complete('provider', false) }
      : shown === 'projects'
        ? { label: t('Continue'), disabled: !ws.projects.length, run: () => complete('projects', false) }
        : shown === 'thread'
          ? thread
            ? { label: t('Start thread'), disabled: !projectId || !threadPrompt.trim(), run: startThread }
            : { label: t('Start chat'), disabled: !chatPrompt.trim(), run: startChat }
          : { label: t('Done'), disabled: false, run: () => finish(true) }
  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(next, details) => {
        if (next) return
        if (busy) details.cancel()
        else void finish(false)
      }}
    >
      <DialogContent
        showCloseButton={false}
        // Focus stays where setup leaves the person, such as the thread it started.
        finalFocus={false}
        aria-describedby="onboarding-lead"
        className="onboarding flex max-h-[calc(100vh-48px)] w-[min(640px,calc(100vw-48px))] sm:max-w-none flex-col gap-0 overflow-hidden rounded-(--radius-m) p-0 [background:var(--float-bg)] [-webkit-backdrop-filter:var(--float-blur)] [backdrop-filter:var(--float-blur)] [border:0] [box-shadow:var(--shadow-float),_var(--float-highlight)]"
      >
        <div className="flex-none px-6 pt-5 pb-3">
          <p className="m-0 mb-3 text-caption text-(--text-3)">
            {t('Welcome to Ramu')} · {t('About five minutes')}
          </p>
          <StepList view={view} shown={shown} disabled={busy} onShow={setShown} />
          <DialogTitle className="m-0 mt-4 text-heading font-semibold tracking-[-0.01em]">
            {shown === 'done' ? t('You’re set up') : stepName(shown)}
          </DialogTitle>
          <p id="onboarding-lead" className="m-0 mt-1.5 text-control text-muted-foreground">
            {shown !== 'done'
              ? t(LEADS[shown])
              : view.steps.at(-1)?.state === 'done'
                ? t('Your agent is working. Two more things, both optional.')
                : t('Two more things, both optional.')}
          </p>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-1 pb-4">
          {shown === 'provider' && (
            <>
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
                <Button size="sm" variant="secondary" onClick={() => openSettings('providers', 'Copy settings')}>
                  {t('From a backup')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => openSettings('providers', 'Copy settings')}>
                  {t('From another host')}
                </Button>
              </section>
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
              >
                {providers.length > 0 && (
                  <ModelSetup
                    model={leadModel}
                    modelName={choiceName(leadModel)}
                    onLogin={(accountId) => setLoginPick({ provider: lead, accountId })}
                    fallback={fallback}
                    fallbackName={fallback ? choiceName(fallback) : ''}
                    answer={fallbackAnswer}
                    onAnswer={setFallbackAnswer}
                  />
                )}
              </AgentsStep>
            </>
          )}
          {shown === 'projects' && (
            <ProjectsStep
              projects={ws.projects}
              onAddFolder={() => void addProject.add()}
              onClone={() => void addProject.clone()}
              onAdded={async () => void (await ws.refresh())}
              onError={setError}
            />
          )}
          {shown === 'thread' && (
            <ChatStep
              projects={ws.projects}
              thread={thread}
              onThread={setWantsThread}
              chatPrompt={chatPrompt}
              onChatPrompt={setTyped}
              projectId={projectId}
              onProject={setProjectPick}
              threadPrompt={threadPrompt}
              onThreadPrompt={setThreadPrompt}
            />
          )}
          {shown === 'done' && (
            <FinishStep
              view={view}
              keepWorking={keepWorking}
              onKeepWorking={setKeepWorking}
              onPair={() => openSettings('remote')}
            />
          )}
        </div>
        {error && (
          <p role="alert" className="m-0 px-6 pb-2 text-caption text-bad">
            {error}
          </p>
        )}
        <div className="flex h-14 flex-none items-center gap-2 border-t border-(--line) px-6">
          {shown !== 'done' && (
            <Button variant="ghost" disabled={busy} onClick={() => void finish(false)}>
              {t('Skip setup')}
            </Button>
          )}
          <span className="flex-1" />
          {state && state.state !== 'done' && (
            <Button variant="outline" disabled={busy} onClick={() => void complete(state.step, true)}>
              {t('Skip this step')}
            </Button>
          )}
          <Button
            variant="default"
            className="whitespace-nowrap"
            disabled={busy || primary.disabled}
            onClick={() => void primary.run()}
          >
            {primary.label}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
