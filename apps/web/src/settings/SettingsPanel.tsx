import { SettingsScopeContext, useSettingsScope } from './SettingsScope'
import { AccountNamesToggle } from './accountNames'
import { sameValue, setSettingValue, settingValue } from '@ramu/shared/settingsCompatibility'
import { GrantsSettings } from './GrantsSettings'
import { SettingsAttentionNotice } from './SettingsAttention'
import { LearningSettings, MaintenanceModelSettings } from './IntelligenceSettings'
import { WORK_MODELS_TITLE, WorkModelSettings } from './WorkModels'
import { ThreadModelSettings } from './ThreadModelSettings'
import { t, useLanguage } from '../i18n'
import { ProviderSettings } from './ProviderSettings'
import { Button } from '@/components/desktop-button'
import { RotateCcw } from '@/icons'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { previewAppearance } from '../appearance'
import { endTrial } from '../theme/themes'
import { commitStaged, StagingContext, unsavedCount, withStaged, type StagedChanges } from './stagedChanges'
import { notify } from '@/components/app-toaster'
import { TOAST_MS } from '../chat/notificationCenter'
import { notifyError } from '../chat/Notifications'
import { showUsage } from '../usage/showUsage'
import { resetPanelLayouts } from '../workspace/panelLayout'
import { DEFAULT_SIDEBAR_WIDTH, type AppPreferences, type ModelPreferences } from '@ramu/shared/types'
import { GoalSettings } from './GoalSettings'
import { MemorySettings } from './MemorySettings'
import { AdvisorSettings, PullRequestReviewSettings } from './FallbackSettings'
import { DevicesAccessSettings } from './access/DevicesAccess'
import { ownHostId } from '../hosts'
import { modelStepName, recommendedSets, useModelSets, ModelSetsOverride } from '../models/ModelSets'
import { setHostModelSets, useHostModels } from '../models/modelSetsCache'
import { hasModels, modelListNotice } from '@ramu/shared/providers/hostCatalogs'
import { useAppSettings, AppSettingsOverride } from './AppSettings'
import { isTextField, SettingsPage, type SettingsSection } from './SettingsPage'
import { errorText } from '../workspace/TaskPane'
import { useWorkspace } from '../workspace/workspace'
import { SettingsDraftContext, SettingsThreadContext } from './settingsField'
import { AccessSettings, ProviderFallbackSettings } from './AccessSettings'
import { EnvironmentSettings, useProviderEnvironment } from './EnvironmentSettings'
import { AppearanceSettings } from './AppearanceSettings'
import { ThreadsSettings } from './ThreadsSettings'
import { GHOST_BUTTON_CLASS, RESET_KEYS, SETTINGS_FORM_CLASS } from './constants'
import { EditorSettings } from './EditorSettings'
import { BrowserSettings } from './BrowserSettings'
import { VoiceSettings } from './VoiceSettings'
import { ComputerUseSettings } from './ComputerSettings'
import { TestDevicesPage } from './TestDeviceSettings'
import { ProjectSettings } from './ProjectSettings'
import { GitSettings } from './GitSettings'
import { ModelSetsEditor } from './ModelSetsEditor'
import { ResetDialog, ShorterDeleteDialog, type ResetTarget } from './ResetDialog'
import {
  autoSaveStep,
  draftKey,
  restoreBefore,
  savedBefore,
  shortensDeleteWindow,
  undoTitle,
  type SavedBefore,
} from './applyAtOnce'
import { rebaseDraft } from '@ramu/shared/settingScopes'
import { inResetSection, resetSection } from './resetDefaults'
import { ShortcutsSettings, type Shortcut } from './ShortcutsSettings'
import { SystemSettings } from './SystemSettings'
import { NotificationSettings } from './NotificationSettings'
import { AgentSetup, type SetupView } from './AgentSetup'
import { openToolSettings, toolPageOf } from '../connectors/openToolSettings'
import { ChannelsSection } from '../connectors/ChannelsSection'
import { settingsLinkSection } from '@ramu/shared/settingsCatalog'
import { IdentitySettings } from './Identities'
import { AccountSettings } from './AccountSettings'
import { matchesKeys } from '../commands'
import { AboutSettings } from './AboutSettings'
import { SettingsTransfer } from './SettingsTransfer'

// The one host each every-host page was set to while this window is open; nothing is stored.
const pageHosts = new Map<string, string>()

const SETUP_TABS: Record<string, SetupView> = {
  'Environment variables': 'environment',
  Rules: 'rules',
}
export function SettingsPanel({
  open = true,
  onClose,
  onClosed,
  initialSection = 'appearance',
  initialTarget,
  initialHost,
  shortcuts = [],
}: {
  /** Closed, the panel stays only until its last changes are saved, then asks to be removed (`onClosed`). */
  open?: boolean
  onClose: () => void
  onClosed: () => void
  /** A section id, or the id of one folded into another (`settingsLinkSection`). */
  initialSection?: string
  initialTarget?: string
  /** The host Settings edits, instead of the one the sidebar shows. */
  initialHost?: string
  shortcuts?: Shortcut[]
}) {
  useLanguage()

  const app = useAppSettings()
  const [page, showPage] = useState<SettingsSection>(
    () => settingsLinkSection(initialSection, initialTarget) ?? 'appearance',
  )
  useEffect(
    () => showPage(settingsLinkSection(initialSection, initialTarget) ?? 'appearance'),
    [initialSection, initialTarget],
  )
  // Connectors, MCP servers, Skills and saved memories are the Customize place: a search result or link naming one closes Settings
  // and opens it there.
  const setPage = (section: SettingsSection, title?: string) => {
    const toolPage = toolPageOf(section, title)
    if (toolPage) return openToolSettings(toolPage)
    // Usage and limits is its own window, which opens over Settings.
    if (section === 'usage') return showUsage()
    showPage(section)
  }
  // The row to scroll to; a new object each time, so the same link pressed twice scrolls twice.
  const [jump, setJump] = useState<{ title: string } | undefined>(undefined)
  useEffect(() => setJump(initialTarget ? { title: initialTarget } : undefined), [initialTarget])
  const openAt = (section: SettingsSection, title: string) => {
    setPage(section, title)
    setJump({ title })
  }
  const openWorkModels = () => openAt('models', WORK_MODELS_TITLE)
  // A link to a section while Settings is open, such as a Skills link on Memory and learning, moves to it here: the
  // section Settings opened on may already be the one asked for, so the opening section alone would not change.
  useEffect(() => {
    const show = (event: Event) => {
      const detail = (event as CustomEvent<{ section?: string; target?: string } | undefined>).detail
      const section = detail?.section && settingsLinkSection(detail.section, detail.target)
      // The window sends Connectors, MCP servers and Skills to the Customize place.
      if (!section || toolPageOf(section)) return
      setPage(section)
      setJump(detail.target ? { title: detail.target } : undefined)
    }
    window.addEventListener('ramu:settings', show)
    return () => window.removeEventListener('ramu:settings', show)
  }, [])
  // The host Settings edits: the one it was opened for, until the person picks another at the top of the page.
  const [host, setHost] = useState(initialHost)
  useEffect(() => setHost(initialHost), [initialHost])
  // An every-host page set to one host: its changes go there alone until the person picks every host again.
  const [, setPageHostRevision] = useState(0)
  const pageHost = pageHosts.get(page)
  const setPageHost = (next: string | undefined) => {
    if (next) pageHosts.set(page, next)
    else pageHosts.delete(page)
    setPageHostRevision((value) => value + 1)
  }
  const scope = useSettingsScope(page, host, pageHost)
  const [appDraft, setAppDraft] = useState<AppPreferences>(() => structuredClone(scope.preferences))
  const store = useModelSets()
  // Settings answers with that host's models too. A host that had none for it shows the ones last read from it.
  const known = useHostModels(scope.primaryId || ownHostId())
  const catalogs = hasModels(scope.catalogs) ? scope.catalogs : known.catalogs
  const modelList = { state: hasModels(catalogs) ? ('ready' as const) : known.state, reading: known.reading }
  const [draft, setDraft] = useState<ModelPreferences>(() => structuredClone(scope.models))
  const [selected, setSelected] = useState(draft.defaultSetId)
  const [busy, setBusy] = useState(false)
  const ws = useWorkspace()
  const [reset, setReset] = useState<ResetTarget | null>(null)
  const [sizesReset, setSizesReset] = useState(false)
  const [error, setError] = useState<string | null>(store.error)
  // The drafts are taken from the loaded settings in an effect below. Until they are, the draft still holds what this
  // screen opened with, and comparing it would apply that as a change of its own.
  const [draftedFrom, setDraftedFrom] = useState<{
    key: string
    preferences: AppPreferences
    models: ModelPreferences
  } | null>(null)
  const drafted = !scope.loading && draftedFrom?.key === scope.loadKey
  // The saved settings also change under an open page (a host connects, another device or an agent changes one). The
  // drafts follow while rendering, so nothing below ever sees the old value as an unsaved change and saves it back.
  if (
    drafted &&
    !(sameValue(draftedFrom.preferences, scope.preferences) && sameValue(draftedFrom.models, scope.models))
  ) {
    setDraftedFrom({ key: scope.loadKey, preferences: scope.preferences, models: scope.models })
    setAppDraft((current) => rebaseDraft(current, draftedFrom.preferences, scope.preferences))
    setDraft((current) => rebaseDraft(current, draftedFrom.models, scope.models))
  }
  const paths = !drafted
    ? []
    : (scope.targets
        .find((entry) => entry.id === scope.primaryId)
        ?.snapshot?.settings.filter(
          (field) =>
            field.path !== '$models' &&
            !sameValue(settingValue(appDraft, field.path), settingValue(scope.preferences, field.path)),
        )
        .map((field) => field.path) ?? [])
  const modelsChanged = !sameValue(draft, scope.models)
  const environment = useProviderEnvironment(scope, page === 'agent-setup')
  // Search and Connectors land on a tab of Agent setup by its title; a new object each time, as `jump` is.
  const setupTab = useMemo(() => {
    const view = jump && SETUP_TABS[jump.title]
    return view ? { view } : undefined
  }, [jump])
  const settingsChanged = paths.length > 0 || modelsChanged || scope.edited.size > 0
  const [staged, setStaged] = useState<StagedChanges>(new Map())
  const stage = useCallback(
    <T,>(key: string, value: T, saved: T, apply: (value: T) => unknown) =>
      setStaged((current) => withStaged(current, key, value, saved, apply as (value: never) => unknown)),
    [],
  )
  const staging = useMemo(() => ({ changes: staged, stage }), [staged, stage])
  // Previews last only as long as the panel: closing it without saving shows what is saved.
  useEffect(
    () => () => {
      endTrial()
      previewAppearance(null)
    },
    [],
  )
  const unsaved = unsavedCount({
    paths,
    marked: scope.edited,
    models: modelsChanged,
    environment: environment.changed,
    staged: staged.size,
  })
  const hasChanges = unsaved > 0
  scope.dirty.current = !scope.loading && hasChanges
  useEffect(() => {
    if (scope.loading) return
    setAppDraft(structuredClone(scope.preferences))
    setDraft(structuredClone(scope.models))
    setSelected(scope.models.defaultSetId)
    setStaged(new Map())
    setError(null)
    setDraftedFrom({ key: scope.loadKey, preferences: scope.preferences, models: scope.models })
    // A host never read in this window is still loading when it is chosen; the drafts are taken once it has loaded.
    // Taking them only when the host changed left the last host's drafts against this host's settings, which read as
    // unsaved changes and locked the host picker.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [scope.loadKey, scope.loading] by design; the values it reads beyond these are current as of that run
  }, [scope.loadKey, scope.loading])
  const latestOpen = useRef(open)
  latestOpen.current = open
  /** Set while saving what an Undo put back, which offers no Undo of its own. */
  const undoing = useRef(false)
  /** The Undo toast of the last save; it closes with Settings, whose drafts its Undo puts back. */
  const undoToast = useRef<string | null>(null)
  useEffect(
    () => () => {
      if (undoToast.current) notify.close(undoToast.current)
    },
    [],
  )
  /** Puts back what a save replaced, which the auto-save below then saves. */
  const undo = (before: SavedBefore) => {
    undoToast.current = null
    if (before.paths.length || before.models) undoing.current = true
    if (before.paths.length) setAppDraft((current) => restoreBefore(current, before))
    if (before.models) {
      setDraft(before.models)
      setSelected(before.models.defaultSetId)
    }
    for (const change of before.staged)
      void Promise.resolve(change.apply(change.saved as never)).catch((reason: unknown) =>
        notifyError(errorText(reason)),
      )
  }
  /** Says what a save changed, with Undo for a few seconds, as the phone does. */
  const offerUndo = (before: SavedBefore) => {
    const said = undoTitle(before)
    if (!said) return
    if (undoToast.current) notify.close(undoToast.current)
    undoToast.current = notify.add({
      timeout: TOAST_MS.info,
      title: 'title' in said ? t('{0} changed', { 0: t(said.title) }) : t('Settings changed'),
      actionProps: { children: t('Undo'), onClick: () => undo(before) },
    })
  }
  /** Saves every change on the page at once; false when something could not be saved, which the page then shows. */
  const save = async (): Promise<boolean> => {
    if (busy || !hasChanges) return true
    if (!scope.editable || scope.stale || scope.saving) return false
    const quiet = undoing.current
    undoing.current = false
    setBusy(true)
    setError(null)
    const modelsSaved = modelsChanged || scope.edited.has('$models')
    // What this save replaces, for its Undo.
    const before = savedBefore(
      scope.preferences,
      [...paths, ...scope.edited],
      modelsSaved ? scope.models : null,
      staged.values(),
    )
    try {
      if (modelsChanged && draft.sets.some((entry) => !entry.name.trim()))
        throw new Error(t('Name each preset before saving.'))
      const models = modelsSaved
        ? {
            ...draft,
            sets: draft.sets.map((entry) => ({
              ...entry,
              steps: entry.steps.map((step) => ({ ...step, name: modelStepName(step, catalogs) })),
            })),
          }
        : draft
      if (environment.changed) await environment.save()
      if (staged.size) {
        const { left, error: failed } = await commitStaged(staged)
        setStaged(left)
        if (failed) throw failed
      }
      if (settingsChanged) {
        const saved = await scope.save(appDraft, models, [...paths, ...(modelsChanged ? ['$models'] : [])])
        if (!saved) return false
        setDraft(models)
        if (modelsSaved)
          // Model sets are kept on every host, so each host's cached copy takes the saved sets.
          for (const entry of [...scope.targets, ...scope.peers]) if (entry.id) setHostModelSets(entry.id, models)
        // A save reaches this window's own host for anything kept everywhere or on this device, not only when it is
        // the page's host.
        await app.reload()
        // Save is done; the lists catch up behind it. The host already drops its catalog when providers change.
        void store.reload({ rediscover: false }).catch(() => {})
      }
      if (!quiet && latestOpen.current) offerUndo(before)
      return true
    } catch (reason) {
      setError(errorText(reason))
      return false
    } finally {
      setBusy(false)
    }
  }
  const saveNow = useRef(save)
  saveNow.current = save
  /** A shorter delete window waits for one confirmation; `allowedShorter` is the window confirmed. */
  const [askShorter, setAskShorter] = useState<number | null>(null)
  const allowedShorter = useRef<number | null>(null)
  const [commits, setCommits] = useState(0)
  const committing = useRef(false)
  const commit = () => {
    committing.current = true
    setCommits((count) => count + 1)
  }
  /**
   * The drafts a save could not write. They are not tried again by themselves, which would repeat a refused write on
   * every refresh; the next change, or leaving a text field, tries again.
   */
  const failedDrafts = useRef<string | null>(null)
  const drafts = hasChanges
    ? draftKey(appDraft, draft, [...paths, ...scope.edited, ...(modelsChanged ? ['$models'] : [])], staged.entries())
    : ''
  /**
   * Every change applies at once, as on the phone. A field being typed in waits until it loses focus or Enter is
   * pressed (`commit`), so a half-typed value is never saved; a change made while a save runs is saved after it.
   */
  // A window shortened elsewhere to the one being asked about leaves nothing to confirm.
  useEffect(() => {
    if (askShorter !== null && !shortensDeleteWindow(scope.preferences.cleanupArchivedDays, askShorter))
      setAskShorter(null)
  }, [askShorter, scope.preferences])
  useEffect(() => {
    if (!hasChanges || busy || scope.saving || scope.loading || scope.stale || !scope.editable || !drafted) return
    if (askShorter !== null) return
    const step = autoSaveStep({
      typing: isTextField(document.activeElement) && !!document.activeElement?.closest('.settings-page-content'),
      committing: committing.current,
      failed: failedDrafts.current === drafts,
      savedDays: scope.preferences.cleanupArchivedDays,
      days: appDraft.cleanupArchivedDays,
      allowedDays: allowedShorter.current,
    })
    if (step === 'wait') return
    committing.current = false
    if (step === 'confirm-shorter') return setAskShorter(appDraft.cleanupArchivedDays)
    void saveNow.current().then((saved) => {
      failedDrafts.current = saved ? null : drafts
    })
  }, [
    drafts,
    hasChanges,
    unsaved,
    appDraft,
    draft,
    staged,
    environment.changed,
    scope.edited,
    busy,
    scope.saving,
    scope.loading,
    scope.stale,
    scope.editable,
    drafted,
    commits,
    askShorter,
    scope.preferences,
  ])
  /**
   * Closing never waits: a save can take as long as the slowest host. A field still being typed in gives its value
   * first, and what is not saved yet is saved behind the closed window.
   */
  const close = () => {
    const field = document.activeElement
    if (field instanceof HTMLElement && field.closest('.settings-page-content')) field.blur()
    commit()
    onClose()
  }
  const latestClose = useRef(close)
  latestClose.current = close
  const openKeys = shortcuts.find((shortcut) => shortcut.id === 'settings.open')?.keys
  // The shortcut that opens Settings closes it too, except while a new shortcut is being recorded.
  useEffect(() => {
    if (!open || !openKeys) return
    const onKey = (event: KeyboardEvent) => {
      if (!matchesKeys(event, openKeys)) return
      if (event.target instanceof Element && event.target.closest('[data-records-keys]')) return
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat) latestClose.current()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, openKeys])
  // Closed: the panel goes once its last changes are saved, or cannot be.
  useEffect(() => {
    if (open) return
    if (askShorter !== null) {
      // Nobody is left to confirm deleting threads sooner, so the saved window stays.
      setAskShorter(null)
      setAppDraft((current) => ({ ...current, cleanupArchivedDays: scope.preferences.cleanupArchivedDays }))
      return
    }
    if (busy || scope.saving || scope.loading || scope.stale) return
    if (hasChanges) {
      // The save above starts on this same render, unless these changes cannot be saved.
      if (scope.editable && failedDrafts.current !== drafts) return
      const title = t('Settings closed without saving your last changes')
      const reason = error ?? scope.error
      if (reason) notifyError(reason, title)
      else notify.add({ timeout: TOAST_MS.info, title })
    }
    onClosed()
  }, [
    open,
    askShorter,
    busy,
    scope.saving,
    scope.loading,
    scope.stale,
    scope.editable,
    scope.error,
    scope.preferences.cleanupArchivedDays,
    hasChanges,
    drafts,
    error,
    onClosed,
  ])
  const draftProps = { draft: appDraft, onChange: setAppDraft, busy }
  const pageKeys = RESET_KEYS[page]
  const resetPage = (section: SettingsSection) => {
    if (!RESET_KEYS[section]) return
    for (const field of scope.targets.find((entry) => entry.id === scope.primaryId)?.snapshot?.settings ?? []) {
      if (field.path.includes('.accounts') || field.path.includes('.accountOrder')) continue
      if (inResetSection(section, field.path) && !scope.field(field.path).disabled) scope.mark(field.path)
    }
    setAppDraft((current) => resetSection(current, section))
  }
  const confirmReset = () => {
    if (reset && reset !== 'models' && reset !== 'sizes') resetPage(reset)
    // Presets are made from the host's own models: without a list there is nothing to put back.
    if (reset === 'models' && !hasModels(catalogs)) setError(t(modelListNotice(modelList.state) ?? ''))
    else if (reset === 'models') {
      scope.mark('$models')
      const next = recommendedSets(catalogs)
      setDraft(next)
      setSelected(next.defaultSetId)
    }
    if (reset === 'sizes') {
      ws.resetLayoutSizes()
      resetPanelLayouts()
      setAppDraft((current) => ({ ...current, sidebarWidth: DEFAULT_SIDEBAR_WIDTH }))
      scope.mark('sidebarWidth')
      setSizesReset(true)
    }
    setReset(null)
  }
  /** What a row shows, and the default its Reset puts back (the host's advertised one). */
  const rowDraft = {
    value: (path: string) => settingValue(appDraft, path),
    defaultOf: (path: string) => (scope.field(path).schema as { default?: unknown } | undefined)?.default,
    reset: (path: string) => {
      const fallback = (scope.field(path).schema as { default?: unknown } | undefined)?.default
      if (fallback === undefined) return
      setAppDraft((current) => {
        const next = structuredClone(current) as unknown as Record<string, unknown>
        setSettingValue(next, path, structuredClone(fallback))
        return next as unknown as AppPreferences
      })
    },
  }
  const threads = {
    open: (taskId: string) => {
      close()
      ws.openTask(taskId)
    },
    has: (taskId: string) => ws.tasks.some((task) => task.id === taskId),
  }
  return (
    <StagingContext.Provider value={staging}>
      <SettingsScopeContext.Provider value={scope}>
        <SettingsThreadContext.Provider value={threads}>
          <SettingsDraftContext.Provider value={rowDraft}>
            <AppSettingsOverride value={{ ...app, preferences: appDraft }}>
              <ModelSetsOverride value={{ ...store, ...modelList, catalogs, preferences: draft }}>
                <SettingsPage
                  open={open}
                  section={page}
                  target={jump}
                  onSection={setPage}
                  onHost={setHost}
                  onPageHost={setPageHost}
                  busy={busy || scope.saving}
                  changes={unsaved}
                  error={error ?? scope.error}
                  onCommit={commit}
                  onClose={close}
                >
                  <SettingsAttentionNotice
                    section={page}
                    onOpen={(section, title) => (title ? openAt(section, title) : setPage(section))}
                  />
                  {page === 'account' && (
                    <>
                      <AccountSettings />
                      {/* Copying settings acts on the window's own host, so it shows only while that host is selected. */}
                      {scope.primaryId === scope.currentId && <SettingsTransfer />}
                    </>
                  )}
                  {page === 'providers' && (
                    <>
                      <div className="flex justify-end">
                        <AccountNamesToggle place="accounts" />
                      </div>
                      <ProviderSettings value={appDraft} onChange={setAppDraft} onOpenSection={setPage} />
                    </>
                  )}
                  {page === 'remote' && <DevicesAccessSettings {...draftProps} />}
                  {page === 'agent-setup' && <AccessSettings {...draftProps} />}
                  {page === 'agent-setup' && (
                    <AgentSetup
                      show={setupTab}
                      environment={<EnvironmentSettings environment={environment} preferences={appDraft} busy={busy} />}
                    />
                  )}
                  {page === 'chat-apps' && <ChannelsSection />}
                  {page === 'notifications' && <NotificationSettings {...draftProps} />}
                  {page === 'identities' && <IdentitySettings />}
                  {page === 'system' && <SystemSettings {...draftProps} />}
                  {page === 'about' && <AboutSettings {...draftProps} />}
                  {page === 'appearance' && (
                    <AppearanceSettings
                      {...draftProps}
                      sizesReset={sizesReset}
                      onResetSizes={() => setReset('sizes')}
                    />
                  )}
                  {page === 'editor' && <EditorSettings {...draftProps} />}
                  {page === 'browser' && <BrowserSettings {...draftProps} />}
                  {page === 'computer' && <ComputerUseSettings />}
                  {page === 'devices' && <TestDevicesPage onLeave={close} />}
                  {page === 'projects' && <ProjectSettings onLeave={close} />}
                  {page === 'memory' && (
                    <>
                      <MemorySettings
                        value={appDraft.memory}
                        onChange={(memory) => setAppDraft({ ...appDraft, memory })}
                      />
                      <LearningSettings
                        value={appDraft.intelligence}
                        memory={appDraft.memory.enabled}
                        onChange={(intelligence) => setAppDraft({ ...appDraft, intelligence })}
                      />
                      <MaintenanceModelSettings
                        value={appDraft.intelligence}
                        cleanup={appDraft.memory.enabled && appDraft.memory.dream}
                        onOpenModels={openWorkModels}
                      />
                    </>
                  )}
                  {page === 'workflows' && <GrantsSettings {...draftProps} onOpen={openAt} />}
                  {page === 'goals' && (
                    <>
                      <GoalSettings value={appDraft.goals} onChange={(goals) => setAppDraft({ ...appDraft, goals })} />
                      <AdvisorSettings value={appDraft} onChange={setAppDraft} busy={busy} />
                    </>
                  )}
                  {page === 'review' && (
                    <PullRequestReviewSettings value={appDraft} onChange={setAppDraft} busy={busy} />
                  )}
                  {page === 'threads' && (
                    <>
                      <ThreadsSettings {...draftProps} />
                      <div className={SETTINGS_FORM_CLASS}>
                        <VoiceSettings />
                      </div>
                    </>
                  )}
                  {page === 'git' && <GitSettings {...draftProps} onOpenModels={openWorkModels} />}
                  {page === 'shortcuts' && <ShortcutsSettings shortcuts={shortcuts} />}
                  {page === 'models' && (
                    <ModelSetsEditor
                      draft={draft}
                      setDraft={setDraft}
                      selected={selected}
                      setSelected={setSelected}
                      catalogs={catalogs}
                      busy={busy}
                      onRestore={() => setReset('models')}
                      onRefresh={() => {
                        setBusy(true)
                        void store
                          .reload()
                          .catch((reason) => setError(errorText(reason)))
                          .finally(() => setBusy(false))
                      }}
                    />
                  )}
                  {page === 'models' && <ProviderFallbackSettings {...draftProps} />}
                  {page === 'models' && <ThreadModelSettings draft={appDraft} onChange={setAppDraft} />}
                  {page === 'models' && <WorkModelSettings draft={appDraft} onChange={setAppDraft} />}
                  {pageKeys && (
                    <div className="settings-maintenance flex items-center gap-2 pt-3 justify-between">
                      <Button
                        variant="ghost"
                        className={GHOST_BUTTON_CLASS}
                        disabled={busy}
                        onClick={() => setReset(page)}
                      >
                        <RotateCcw size={13} />
                        {t('Reset this page')}
                      </Button>
                    </div>
                  )}
                  <ResetDialog reset={reset} onCancel={() => setReset(null)} onConfirm={confirmReset} />
                  <ShorterDeleteDialog
                    days={askShorter}
                    onCancel={() => {
                      setAskShorter(null)
                      setAppDraft((current) => ({
                        ...current,
                        cleanupArchivedDays: scope.preferences.cleanupArchivedDays,
                      }))
                    }}
                    onConfirm={() => {
                      allowedShorter.current = askShorter
                      setAskShorter(null)
                    }}
                  />
                </SettingsPage>
              </ModelSetsOverride>
            </AppSettingsOverride>
          </SettingsDraftContext.Provider>
        </SettingsThreadContext.Provider>
      </SettingsScopeContext.Provider>
    </StagingContext.Provider>
  )
}
