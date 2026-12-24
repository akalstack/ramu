import { useEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from 'cn'
import { Check, ExternalLink, FolderGit2, FolderPlus, Laptop, RefreshCw, Smartphone } from '@/icons'
import { providerName, type LoginMethod, type ProviderStatus } from '@ramu/shared/providers/providers'
import type { RecentRepository } from '@ramu/shared/workspace/hostFolders'
import {
  clockText,
  FIRST_CHAT_EXAMPLES,
  FIRST_RUN_TARGET_MS,
  type FirstRunStep,
  type FirstRunView,
} from '@ramu/shared/firstRun'
import type { AgentProvider, Project } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Textarea } from '@/components/desktop-input'
import { BrandIcon } from '@/components/brand-icon'
import { invoke, ramu } from '../ipc'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { timeAgo } from '../Menu'
import { ProviderIcon } from '../models/ProviderIcon'
import { runProviderCommand, useSignInWatch } from '../models/ProviderSetupTerminal'
import { Choice, Group, Row, SetupSwitch } from './parts'
import { AntigravitySignIn } from '../settings/AntigravitySignIn'
import { GrokBuildSignIn } from '../settings/GrokBuildSignIn'
import { antigravityKeyName } from '@ramu/shared/providers/environment'

export function AgentsStep({
  statuses,
  enabled,
  onEnabled,
  lead,
  leads,
  onLead,
  onRefresh,
  onError,
  children,
}: {
  /** Set up right under the default agent, such as its model. */
  children?: ReactNode
  statuses: ProviderStatus[] | null
  enabled(provider: AgentProvider): boolean
  onEnabled(provider: AgentProvider, on: boolean): void
  /** The agent new threads start on. */
  lead?: AgentProvider
  /** The agents that can be the default: on, installed, with models to start on. */
  leads: AgentProvider[]
  onLead(provider: AgentProvider): void
  onRefresh(): Promise<void>
  onError(message: string): void
}) {
  const [checking, setChecking] = useState(false)
  /** Key variables the host already has, while Antigravity's sign-in dialog is open. */
  const [antigravityKeys, setAntigravityKeys] = useState<string[] | null>(null)
  /** The Grok Build row being signed in, while the person picks how. */
  const [grokBuild, setGrokBuild] = useState<ProviderStatus | null>(null)
  // The row turns to Signed in once the login holds, and the terminal closes, without pressing Check again.
  const signingIn = useRef<AgentProvider | null>(null)
  const watchSignIn = useSignInWatch(async () => {
    const provider = signingIn.current
    return provider ? (await invoke('providers.statusOf', provider)).signIn?.default : undefined
  }, onRefresh)
  const signIn = async (status: ProviderStatus, method?: LoginMethod) => {
    onError('')
    try {
      const command = await (method
        ? invoke('providers.loginCommand', status.provider, undefined, false, method)
        : invoke('providers.loginCommand', status.provider))
      if (command) {
        signingIn.current = status.provider
        runProviderCommand(`${providerName(status.provider)} · ${t('Sign in')}`, command)
        watchSignIn()
      } else if (status.provider === 'antigravity') {
        const environment = await Promise.resolve(invoke('providers.environment')).catch(() => null)
        setAntigravityKeys(environment?.keys.antigravity ?? [])
      } else await invoke('providers.signIn', status.provider)
    } catch (e) {
      onError(errorText(e))
    }
  }
  return (
    <div className="flex flex-col gap-3">
      {grokBuild && (
        <GrokBuildSignIn
          current={grokBuild.signIn?.default?.method}
          onClose={() => setGrokBuild(null)}
          onSubmit={(method) => {
            setGrokBuild(null)
            void signIn(grokBuild, method)
          }}
        />
      )}
      {antigravityKeys && (
        <AntigravitySignIn
          hasKey={(method) => antigravityKeys.includes(antigravityKeyName(method))}
          onClose={() => setAntigravityKeys(null)}
          onSubmit={async (input) => {
            const started = await invoke('providers.signIn', 'antigravity', 'default', input)
            if (!started) void onRefresh()
            return started
          }}
          onCode={async (code) => {
            await invoke('providers.completeSignIn', 'antigravity', 'default', code)
            if (code !== null) void onRefresh()
          }}
        />
      )}
      {/* The choice comes first; the list below is where an agent is signed in or turned on to join it. */}
      {leads.length > 0 && (
        <h3 id="onboarding-default-agent" className="m-0 mt-1 text-caption font-medium text-(--text-3)">
          {t('Default agent')}
        </h3>
      )}
      {leads.length > 0 && (
        <div
          role="radiogroup"
          aria-labelledby="onboarding-default-agent"
          className="overflow-hidden rounded-(--radius-m) shadow-[inset_0_0_0_1px_var(--line)] [&>*+*]:border-t [&>*+*]:border-(--line)"
        >
          {leads.map((provider) => (
            <Choice
              key={provider}
              selected={provider === lead}
              title={
                <>
                  <ProviderIcon provider={provider} size={15} />
                  {providerName(provider)}
                </>
              }
              onSelect={() => onLead(provider)}
            />
          ))}
        </div>
      )}
      {children}
      {statuses !== null && (
        <h3 className="m-0 mt-1 text-caption font-medium text-(--text-3)">
          {leads.length ? t('Agents on this host') : t('Sign in to an agent to choose your default')}
        </h3>
      )}
      {statuses === null ? (
        <p className="m-0 text-caption text-(--text-3)" role="status">
          {t('Looking for installed agents…')}
        </p>
      ) : (
        <Group>
          {statuses.map((status) => {
            const on = enabled(status.provider)
            // At least one agent stays on, as in Settings › Providers.
            const lastOn = on && statuses.filter((entry) => enabled(entry.provider)).length === 1
            return (
              <Row
                key={status.provider}
                title={
                  <>
                    <ProviderIcon provider={status.provider} size={15} className={on ? '' : 'opacity-40'} />
                    <span className={on ? '' : 'text-muted-foreground'}>{providerName(status.provider)}</span>
                  </>
                }
                help={
                  !on
                    ? t('Off: Ramu does not start it or show its models')
                    : status.installed
                      ? status.signIn?.default?.signedIn
                        ? t('Signed in')
                        : t(status.bundled ? 'Included with Ramu' : 'Installed')
                      : t('Not installed')
                }
              >
                {!on ? null : status.installed ? (
                  status.signIn?.default?.signedIn ? (
                    <Check size={16} className="text-ok" aria-label={t('Signed in')} />
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => (status.provider === 'cursor' ? setGrokBuild(status) : void signIn(status))}
                    >
                      {t('Sign in')}
                    </Button>
                  )
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void ramu.invoke('app.openExternal', status.docsUrl).catch(() => {})}
                  >
                    {t('Setup instructions')}
                    <ExternalLink size={13} />
                  </Button>
                )}
                <SetupSwitch
                  aria-label={t('Use {0}', { 0: providerName(status.provider) })}
                  title={lastOn ? t('At least one agent stays on') : undefined}
                  checked={on}
                  disabled={lastOn}
                  onCheckedChange={(checked) => onEnabled(status.provider, checked)}
                />
              </Row>
            )
          })}
        </Group>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          size="sm"
          variant="ghost"
          disabled={checking}
          onClick={() => {
            setChecking(true)
            void onRefresh().finally(() => setChecking(false))
          }}
        >
          <RefreshCw size={14} />
          {checking ? t('Checking…') : t('Check again')}
        </Button>
      </div>
    </div>
  )
}

/** A path under the home folder as `~/…`, shorter to read in a list. */
const tilde = (path: string, home: string | null) =>
  home && (path === home || path.startsWith(`${home}/`)) ? `~${path.slice(home.length)}` : path

/**
 * Repositories this computer worked in lately, newest first, each added with one click, and the folder picker or a
 * clone for the rest. Projects already added are listed first.
 */
export function ProjectsStep({
  projects,
  onAddFolder,
  onClone,
  onAdded,
  onError,
}: {
  projects: Project[]
  onAddFolder(): void
  onClone(): void
  onAdded(): Promise<void>
  onError(message: string): void
}) {
  const [recent, setRecent] = useState<RecentRepository[] | null>(null)
  const [home, setHome] = useState<string | null>(null)
  const [adding, setAdding] = useState<string | null>(null)
  const [added, setAdded] = useState<Set<string>>(new Set())
  useEffect(() => {
    let live = true
    void invoke('folders.recentRepositories').then(
      (found) => live && setRecent(found),
      () => live && setRecent([]),
    )
    void invoke('folders.places').then(
      (places) => live && setHome(places.find((place) => place.kind === 'home')?.path ?? null),
      () => {},
    )
    return () => {
      live = false
    }
  }, [])
  const add = async (repo: RecentRepository) => {
    setAdding(repo.path)
    onError('')
    try {
      await invoke('folders.addProject', repo.path)
      setAdded((current) => new Set(current).add(repo.path))
      await onAdded()
    } catch (e) {
      onError(errorText(e))
    } finally {
      setAdding(null)
    }
  }
  const roots = new Set(projects.flatMap((project) => (project.root ? [project.root] : [])))
  const offered = recent?.filter((repo) => !roots.has(repo.path) || added.has(repo.path)) ?? null
  return (
    <div className="flex flex-col gap-3">
      {projects.length > 0 && (
        <>
          <h3 className="m-0 mt-1 text-caption font-medium text-(--text-3)">{t('Your projects')}</h3>
          <Group>
            {projects.slice(0, 5).map((project) => (
              <Row
                key={project.id}
                title={
                  <>
                    <FolderGit2 size={14} className="flex-none text-(--text-3)" />
                    {project.name}
                  </>
                }
              >
                <Check size={16} className="text-ok" aria-label={t('Added')} />
              </Row>
            ))}
          </Group>
        </>
      )}
      <h3 className="m-0 mt-1 text-caption font-medium text-(--text-3)">{t('Recent repositories on this computer')}</h3>
      {offered === null ? (
        <p className="m-0 text-caption text-(--text-3)" role="status">
          {t('Looking for repositories…')}
        </p>
      ) : offered.length === 0 ? (
        <p className="m-0 text-caption text-(--text-3)">
          {t('No repositories found in your home folder or code folders. Add a folder or clone one.')}
        </p>
      ) : (
        <Group className="max-h-[248px] overflow-y-auto">
          {offered.map((repo) => {
            const done = added.has(repo.path)
            return (
              <Row
                key={repo.path}
                title={
                  <>
                    <FolderGit2 size={14} className="flex-none text-(--text-3)" />
                    <span className="truncate">{repo.name}</span>
                  </>
                }
                reason={timeAgo(repo.modifiedAt)}
                help={<span className="block truncate">{tilde(repo.path, home)}</span>}
              >
                {done ? (
                  <Check size={16} className="text-ok" aria-label={t('Added')} />
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={adding !== null}
                    aria-label={t('Add {0}', { 0: repo.name })}
                    onClick={() => void add(repo)}
                  >
                    {adding === repo.path ? t('Adding…') : t('Add')}
                  </Button>
                )}
              </Row>
            )
          })}
        </Group>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" onClick={onAddFolder}>
          <FolderPlus size={14} />
          {t('Add folder…')}
        </Button>
        <Button size="sm" variant="ghost" onClick={onClone}>
          <BrandIcon brand="github" />
          {t('Clone…')}
        </Button>
      </div>
    </div>
  )
}

/**
 * The first chat: a message and two starting points, needing no project. With a project added, a thread in it can be
 * started here instead, with a prefilled task that only reads the code.
 */
export function ChatStep({
  projects,
  thread,
  onThread,
  chatPrompt,
  onChatPrompt,
  projectId,
  onProject,
  threadPrompt,
  onThreadPrompt,
}: {
  projects: Project[]
  /** Whether a thread was chosen over a chat. */
  thread: boolean
  onThread(thread: boolean): void
  chatPrompt: string
  onChatPrompt(prompt: string): void
  projectId: string | null
  onProject(projectId: string): void
  threadPrompt: string
  onThreadPrompt(prompt: string): void
}) {
  return (
    <div className="flex flex-col gap-3">
      {thread && (
        <>
          <h3 id="first-run-project" className="m-0 mt-1 text-caption font-medium text-(--text-3)">
            {t('Project')}
          </h3>
          <div role="radiogroup" aria-labelledby="first-run-project">
            <Group className="max-h-[184px] overflow-y-auto">
              {projects.slice(0, 8).map((project) => (
                <Choice
                  key={project.id}
                  selected={project.id === projectId}
                  title={
                    <>
                      <FolderGit2 size={14} className="flex-none text-(--text-3)" />
                      {project.name}
                    </>
                  }
                  onSelect={() => onProject(project.id)}
                />
              ))}
            </Group>
          </div>
        </>
      )}
      <h3 className="m-0 mt-1 text-caption font-medium text-(--text-3)">{t('First message')}</h3>
      <Textarea
        aria-label={t('First message')}
        value={thread ? threadPrompt : chatPrompt}
        placeholder={thread ? undefined : t('Ask Ramu anything')}
        rows={3}
        onChange={(event) => (thread ? onThreadPrompt : onChatPrompt)(event.target.value)}
      />
      {thread ? (
        <p className="m-0 text-caption text-(--text-3)">
          {t('The suggested task only reads the code, so it is safe to try.')}
        </p>
      ) : (
        <div role="group" aria-label={t('Starting points')} className="flex flex-wrap gap-1.5">
          {FIRST_CHAT_EXAMPLES.map((example) => (
            <Button key={example} size="sm" variant="secondary" onClick={() => onChatPrompt(t(example))}>
              {t(example)}
            </Button>
          ))}
        </div>
      )}
      {projects.length > 0 && (
        <Button variant="link" className="self-start text-caption" onClick={() => onThread(!thread)}>
          {thread ? t('or start a chat instead') : t('or start a thread in this project')}
        </Button>
      )}
    </div>
  )
}

const STEP_NAMES: Record<FirstRunStep, string> = {
  provider: 'Connect a provider',
  projects: 'Add projects',
  thread: 'Start your first chat',
}

export const stepName = (step: FirstRunStep) => t(STEP_NAMES[step])

/** The three steps, each done, skipped, on screen or still to come, with the time a finished one took. */
export function StepList({
  view,
  shown,
  disabled,
  onShow,
}: {
  view: FirstRunView
  shown: FirstRunStep | 'done'
  disabled: boolean
  onShow(step: FirstRunStep): void
}) {
  return (
    <nav aria-label={t('Setup steps')}>
      <ol className="m-0 flex list-none items-stretch gap-1.5 p-0">
        {view.steps.map(({ step, state, ms }, at) => (
          <li key={step} className="min-w-0 flex-1">
            <Button
              variant="ghost"
              disabled={disabled}
              aria-current={step === shown ? 'step' : undefined}
              onClick={() => onShow(step)}
              className={cn(
                'h-auto w-full min-w-0 flex-col items-start gap-0.5 rounded-(--radius-m) px-2.5 py-2 text-left',
                step === shown && 'bg-hover',
              )}
            >
              <span className="flex w-full min-w-0 items-center gap-1.5">
                <span
                  aria-hidden
                  className={cn(
                    'flex size-4.5 flex-none items-center justify-center rounded-full text-micro font-semibold',
                    state === 'done'
                      ? 'bg-ok/15 text-ok'
                      : state === 'current' || step === shown
                        ? 'bg-primary text-primary-foreground'
                        : 'text-(--text-3) shadow-[inset_0_0_0_1.5px_var(--line-2)]',
                  )}
                >
                  {state === 'done' ? <Check size={11} /> : at + 1}
                </span>
                <span className="truncate text-control font-medium">{stepName(step)}</span>
              </span>
              <span className="pl-6 text-caption font-normal text-(--text-3)">
                {state === 'done'
                  ? ms === null
                    ? t('Done')
                    : t('Done in {0}', { 0: clockText(ms) })
                  : state === 'skipped'
                    ? t('Skipped')
                    : state === 'current'
                      ? t('Next')
                      : t('Later')}
              </span>
            </Button>
          </li>
        ))}
      </ol>
    </nav>
  )
}

/**
 * The end of setup: how long it took, and the two things worth doing before leaving the computer: keep threads going
 * while away, and pair a phone.
 */
export function FinishStep({
  view,
  keepWorking,
  onKeepWorking,
  onPair,
}: {
  view: FirstRunView
  keepWorking: boolean
  onKeepWorking(on: boolean): void
  onPair(): void
}) {
  const total = view.totalMs
  return (
    <div className="flex flex-col gap-3">
      {total !== null && (
        <p className="m-0 text-control" role="status">
          {total <= FIRST_RUN_TARGET_MS
            ? t('Set up in {0}, under five minutes.', { 0: clockText(total) })
            : t('Set up in {0}.', { 0: clockText(total) })}
        </p>
      )}
      <Group>
        {view.steps.map(({ step, state, ms }) => (
          <Row key={step} title={stepName(step)}>
            <span className="text-caption text-(--text-3)">
              {state === 'skipped' ? t('Skipped') : state === 'done' && ms !== null ? clockText(ms) : '–'}
            </span>
          </Row>
        ))}
      </Group>
      <Group>
        <Row
          title={
            <>
              <Laptop size={14} className="flex-none text-(--text-3)" />
              {t('Keep working while I’m away')}
            </>
          }
          reason={t('starts at login, stays awake on power')}
          tooltip={t(
            'Ramu starts at login and keeps this computer awake while it is plugged in, so threads and routines go on when the app is closed.',
          )}
        >
          <SetupSwitch
            aria-label={t('Keep working while I’m away')}
            checked={keepWorking}
            onCheckedChange={onKeepWorking}
          />
        </Row>
        <Row
          title={
            <>
              <Smartphone size={14} className="flex-none text-(--text-3)" />
              {t('Your phone')}
            </>
          }
          reason={t('follow threads and answer approvals')}
        >
          <Button size="sm" variant="secondary" onClick={onPair}>
            {t('Pair your phone')}
          </Button>
        </Row>
      </Group>
      <p className="m-0 text-caption text-(--text-3)">
        {t('Step times stay on this computer. Open these steps again from Help › Getting started.')}
      </p>
    </div>
  )
}
