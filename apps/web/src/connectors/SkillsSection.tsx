import { LoadingLine } from '@/components/loading-line'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Input, Textarea } from '@/components/desktop-input'
import { BookOpen, ChevronDown, Sparkle } from '@/icons'
import { LoadingIcon } from '@/components/loading-icon'
import type { AgentModel, DirectorySkill, ManagedSkill, Project, SkillInstallPreview } from '@ramu/shared/types'
import { installsText, skillPlugin } from '@ramu/shared/pluginOrigin'
import type { ToolAudit } from '@ramu/shared/toolAudit'
import { AGENT_PROVIDERS } from '@ramu/shared/providers/providers'
import { Button } from '@/components/desktop-button'
import { Badge } from '@/components/ui/badge'
import { Dialog, Dropdown, Menu } from '../Menu'
import { useHost } from '../workspace/HostProvider'
import { errorText } from '../lib/errors'
import { formatLocale, t, useLanguage } from '../i18n'
import { InstalledSkills } from '../settings/InstalledSkills'
import { bundleFiles, SkillFiles } from './SkillFiles'
import { SkillsElsewhere } from './SkillsElsewhere'
import type { WaitingTool } from '@ramu/shared/toolSync'
import { skillFileText, type SkillFiles as SupportingFiles } from '@ramu/shared/skillBundle'
import { CatalogDetail, ToolSettingsHeader, ExtensionGrid, ExtensionItem, Quiet, SectionTitle } from './parts'
import { AvailableOn, RemoveElsewhere, useRemoveElsewhere, useToolSync, WaitingTools } from './toolSync'
import { SafetyCheck } from './SafetyCheck'
import { EVERY_USE, UseFor, useChatApps, type UseChoice } from './UseFor'
import { CHAT_APPS_PLACE } from '@ramu/shared/chatAppTools'
import {
  LEARNED_STATUSES,
  LEARNED_STATUS_LABELS,
  LearnedSkillDetail,
  SkillHistory,
  type LearnedStatus,
} from './LearnedSkills'
import { learnedByRamu } from './toolCounts'
import { helperFields, SkillHelperChoice, skillHelperSummary, useHelperModels } from './SkillHelperChoice'
import { onHostChanges } from '../workspace/hostChanges'
import { useHostRuntime } from '../workspace/workspace'
import { useLeavable } from './hostWork'

/** The project a Where choice puts a skill in: none for every project or for chat apps alone. */
const projectOfUse = (use: UseChoice) => (use.place && use.place !== CHAT_APPS_PLACE ? use.place : null)
const fromConnector = (skill: ManagedSkill) => skill.installation?.source.startsWith('plugin:') === true
const words = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean)
const matches = (skill: ManagedSkill, query: string) =>
  words(query).every((word) => `${skill.name} ${skill.description}`.toLowerCase().includes(word))
const installs = (count: number) => installsText(t, count, formatLocale())

type Draft = {
  id?: string
  revision?: number
  name: string
  description: string
  content: string
  projectId: string
  /** Supporting files another host sent with its version, saved with the skill; null removes this host's. */
  files?: SupportingFiles | null
}

/**
 * Skills: the ones you wrote, the ones installed from a repository or with a connector, the ones Ramu learned from finished
 * threads, and the skills.sh directory to add more from, searched as you type.
 */
export function SkillsSection({
  onOpenConnectors,
  open: shown,
  install: requested,
  onTaken,
}: {
  onOpenConnectors: () => void
  /** A skill whose details open on arrival, such as one a connector's card links to. */
  open?: { id: string } | null
  /** A directory skill whose install review opens on arrival, such as one a thread suggested. */
  install?: { source: string; skill: string; projectId?: string } | null
  /** Called once `open` or `install` is answered, so closing it is final. */
  onTaken: () => void
}) {
  useLanguage()
  const { invoke } = useHost()
  const [skills, setSkills] = useState<ManagedSkill[] | null>(null)
  const [projects, setProjects] = useState<Project[]>([])
  const [popular, setPopular] = useState<DirectorySkill[] | null>(null)
  const [results, setResults] = useState<{ query: string; skills: DirectorySkill[] } | null>(null)
  const [searching, setSearching] = useState(false)
  const [query, setQuery] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [directoryError, setDirectoryError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [preview, setPreview] = useState<SkillInstallPreview | null>(null)
  // A directory skill opened from its row, shown before anything is fetched.
  const [looking, setLooking] = useState<DirectorySkill | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  useEffect(() => {
    if (!shown) return
    setOpenId(shown.id)
    onTaken()
  }, [shown, onTaken])
  const [draft, setDraft] = useState<Draft | null>(null)
  const [adding, setAdding] = useState(false)
  const [elsewhere, setElsewhere] = useState(false)
  const [learnedStatus, setLearnedStatus] = useState<LearnedStatus>('active')
  const { status: sync, reload: reloadSync } = useToolSync()
  const leavable = useLeavable()
  /** Counts the source dialogs closed, so one closed while it was fetching opens no review afterwards. */
  const sourcesLeft = useRef(0)
  const models = useHelperModels()
  const load = useCallback(async () => {
    const snapshot = await invoke('learning.get')
    setSkills(snapshot.skills)
    reloadSync()
  }, [invoke, reloadSync])
  useEffect(() => {
    load().catch((reason) => setError(errorText(reason)))
    void invoke('projects.list').then(setProjects, () => {})
    invoke('skills.popular').then(setPopular, (reason) => setDirectoryError(errorText(reason)))
  }, [load, invoke])
  const { on } = useHostRuntime()
  // Ramu learns skills and agents change them while this is open.
  useEffect(() => onHostChanges(on, ['memory:changed'], () => void load().catch(() => {})), [on, load])
  // The directory is searched once typing pauses, and only for two letters or more.
  const latest = useRef('')
  useEffect(() => {
    const text = query.trim()
    latest.current = text
    if (text.length < 2) {
      setResults(null)
      return
    }
    const timer = setTimeout(() => {
      setSearching(true)
      invoke('skills.search', text)
        .then(
          (found) => {
            if (latest.current === text) setResults({ query: text, skills: found })
          },
          (reason) => setDirectoryError(errorText(reason)),
        )
        .finally(() => setSearching(false))
    }, 300)
    return () => clearTimeout(timer)
  }, [query, invoke])
  /** Runs one action; false when it failed, so a dialog that started it stays open with what was typed. */
  const act = async (key: string, work: () => Promise<unknown>) => {
    setBusy(key)
    setError(null)
    try {
      await work()
      await load()
      return true
    } catch (reason) {
      if (!leavable.failedLater(reason)) setError(errorText(reason))
      return false
    } finally {
      setBusy((current) => (current === key ? null : current))
    }
  }
  const install = (key: string, source: string, skill?: string, updatingId?: string, projectId: string | null = null) =>
    act(key, async () => {
      const asked = sourcesLeft.current
      const staged = await invoke('skills.stage', { source, skill, projectId, ...(updatingId ? { updatingId } : {}) })
      if (asked === sourcesLeft.current && leavable.open()) setPreview(staged)
      else await invoke('skills.cancel', staged.id).catch(() => {})
    })
  useEffect(() => {
    if (!requested) return
    void install(
      `directory:${requested.source}/${requested.skill}`,
      requested.source,
      requested.skill,
      undefined,
      requested.projectId ?? null,
    )
    onTaken()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- opens once for each request
  }, [requested])
  /** A skill another host sent: an installed one is fetched from its source again, a written one opens in the editor. */
  const reviewWaiting = (entry: WaitingTool) => {
    if (entry.tool.kind !== 'skill') return
    const tool = entry.tool
    // A project's skill goes to the project here on the same remote.
    const projectId = entry.projectId ?? null
    const here = (skills ?? []).find((skill) => skill.name === tool.name && (skill.projectId ?? null) === projectId)
    if (tool.source)
      void install(entry.key, tool.source, tool.name, here?.installation ? here.id : undefined, projectId)
    else
      setDraft({
        ...(here && !here.installation ? { id: here.id, revision: here.revision } : {}),
        name: tool.name,
        description: tool.description,
        content: tool.content ?? '',
        projectId: projectId ?? '',
        files: tool.files,
      })
  }
  const all = skills ?? []
  const own = all.filter((skill) => !skill.installation && !learnedByRamu(skill) && matches(skill, query))
  const learnedAll = all.filter(learnedByRamu)
  const learned = learnedAll.filter(
    (skill) => (learnedStatus === 'all' || skill.status === learnedStatus) && matches(skill, query),
  )
  const installed = all.filter((skill) => skill.installation && matches(skill, query))
  const have = new Set(all.flatMap((skill) => [skill.name, skill.installation?.source ?? '']))
  const directory = (results?.skills ?? popular ?? []).filter((entry) => !have.has(entry.name))
  const open = all.find((skill) => skill.id === openId) ?? null
  const scopeOf = (skill: ManagedSkill) =>
    skill.projectId ? (projects.find((project) => project.id === skill.projectId)?.name ?? t('One repository')) : null
  const skillItem = (skill: ManagedSkill) => (
    <ExtensionItem
      key={skill.id}
      name={skill.name}
      icon={<BookOpen size={16} />}
      subtitle={skill.description}
      muted={skill.status !== 'active'}
      badge={
        <>
          {fromConnector(skill) && <Badge variant="outline">{skill.installation!.source.slice(7)}</Badge>}
          {scopeOf(skill) && <Badge variant="outline">{scopeOf(skill)}</Badge>}
          {skill.status !== 'active' && <Badge variant="outline">{t('Off')}</Badge>}
          {skill.pinned && learnedByRamu(skill) && <Badge variant="outline">{t('Pinned')}</Badge>}
          {skillHelperSummary(skill, models) && (
            <Badge variant="outline" title={t('As a helper')}>
              {skillHelperSummary(skill, models)}
            </Badge>
          )}
        </>
      }
      onOpen={() => setOpenId(skill.id)}
    />
  )
  const directoryItem = (entry: DirectorySkill) => (
    <ExtensionItem
      key={entry.id}
      name={entry.name}
      icon={<Sparkle size={16} />}
      subtitle={[entry.source, installs(entry.installs)].filter(Boolean).join(' · ')}
      onOpen={() => setLooking(entry)}
      action={
        <Button
          size="sm"
          variant="secondary"
          aria-label={t('Install {name}', { name: entry.name })}
          disabled={busy !== null}
          onClick={() => void install(entry.id, entry.source, entry.skill)}
        >
          {busy === entry.id && <LoadingIcon />}
          {t('Install')}
        </Button>
      }
    />
  )
  return (
    <div className="flex flex-col">
      <ToolSettingsHeader
        title={t('Skills')}
        description={t('Instructions an agent picks up when a task needs them. Search to find more on skills.sh.')}
        query={query}
        onQuery={setQuery}
        placeholder={t('Search your skills and skills.sh')}
        actions={
          <Menu
            label={t('Add')}
            icon={
              <>
                {t('Add')}
                <ChevronDown size={13} />
              </>
            }
            className=""
            align="end"
            items={[
              {
                key: 'write',
                label: t('Write a skill…'),
                onSelect: () => setDraft({ name: '', description: '', content: '', projectId: '' }),
              },
              { key: 'source', label: t('From a repository, address or folder…'), onSelect: () => setAdding(true) },
              { key: 'elsewhere', label: t('From Hermes or OpenClaw…'), onSelect: () => setElsewhere(true) },
            ]}
          />
        }
      />
      {error && <Quiet alert>{error}</Quiet>}
      {!skills ? (
        <LoadingLine label={t('Loading skills…')} />
      ) : (
        <>
          <WaitingTools
            kind="skill"
            status={sync}
            busy={busy}
            onReview={reviewWaiting}
            onRemove={(entry) => {
              const here = all.find(
                (skill) =>
                  skill.name === entry.tool.name &&
                  (skill.projectId ?? null) === (entry.projectId ?? null) &&
                  !fromConnector(skill),
              )
              if (here) void act(entry.key, () => invoke('skills.remove', here.id))
            }}
          />
          {own.length > 0 && (
            <>
              <SectionTitle title={t('Your skills')} count={own.length} help={t('Learning never changes them.')} />
              <ExtensionGrid label={t('Your skills')}>{own.map(skillItem)}</ExtensionGrid>
            </>
          )}
          {learnedAll.length > 0 && (
            <>
              <SectionTitle
                title={t('Learned by Ramu')}
                count={learned.length}
                help={t('From finished threads. Ramu keeps them current unless you pin them.')}
                action={
                  <Dropdown
                    label={t('Status')}
                    className="w-auto min-w-28"
                    value={learnedStatus}
                    options={LEARNED_STATUSES.map((value) => ({ value, label: t(LEARNED_STATUS_LABELS[value]) }))}
                    onChange={(next) => setLearnedStatus(next as LearnedStatus)}
                  />
                }
              />
              {learned.length ? (
                <ExtensionGrid label={t('Learned by Ramu')}>{learned.map(skillItem)}</ExtensionGrid>
              ) : (
                <Quiet>{t('No skills match your search.')}</Quiet>
              )}
            </>
          )}
          <SectionTitle title={t('Installed')} count={installed.length} />
          {installed.length ? (
            <ExtensionGrid label={t('Installed')}>{installed.map(skillItem)}</ExtensionGrid>
          ) : (
            <Quiet>{query ? t('No installed skill matches.') : t('Nothing installed yet. Pick one below.')}</Quiet>
          )}
          <SectionTitle
            title={results ? t('On skills.sh') : t('Popular on skills.sh')}
            help={results ? undefined : t('The most installed skills in the open directory.')}
          />
          {directoryError && !directory.length ? (
            <Quiet>{directoryError}</Quiet>
          ) : searching && !results ? (
            <Quiet>{t('Searching skills.sh…')}</Quiet>
          ) : directory.length ? (
            <ExtensionGrid label={t('skills.sh')}>{directory.map(directoryItem)}</ExtensionGrid>
          ) : (
            <Quiet>{results ? t('No skill on skills.sh matches "{0}".', { '0': results.query }) : t('Loading…')}</Quiet>
          )}
        </>
      )}
      <SectionTitle title={t('Copies and supporting files')} />
      <InstalledSkills />
      {looking && (
        <CatalogDetail
          name={looking.name}
          icon={<Sparkle size={18} />}
          description={t(
            'A skill from skills.sh. Install shows its files and a safety check before anything is added.',
          )}
          facts={[
            { label: t('From'), value: looking.source },
            ...(looking.installs ? [{ label: t('Installs'), value: installs(looking.installs)! }] : []),
          ]}
          actionLabel={t('Install')}
          onAction={() => {
            setLooking(null)
            void install(looking.id, looking.source, looking.skill)
          }}
          onClose={() => setLooking(null)}
        />
      )}
      {preview && (
        <SkillReview
          preview={preview}
          projects={projects}
          busy={busy === 'confirm'}
          onCancel={() => {
            // One already being installed goes on.
            if (busy !== 'confirm') void invoke('skills.cancel', preview.id).catch(() => {})
            setPreview(null)
          }}
          onCleaned={setPreview}
          onConfirm={(use) =>
            void act('confirm', async () => {
              const saved = await invoke('skills.confirm', preview.id, {
                projectId: projectOfUse(use),
                providers: use.providers,
              })
              if (use.place === CHAT_APPS_PLACE) await invoke('skills.setChannels', saved.id, use.channels)
              setPreview((current) => (current === preview ? null : current))
            })
          }
        />
      )}
      {open && learnedByRamu(open) && (
        <LearnedSkillDetail
          skill={open}
          projects={projects}
          models={models}
          busy={busy}
          act={act}
          onClose={() => setOpenId(null)}
        />
      )}
      {open && !learnedByRamu(open) && (
        <SkillDetail
          skill={open}
          sync={sync}
          projects={projects}
          models={models}
          busy={busy}
          onClose={() => setOpenId(null)}
          onOpenConnectors={onOpenConnectors}
          act={act}
          onEdit={(skill) =>
            setDraft({
              id: skill.id,
              revision: skill.revision,
              name: skill.name,
              description: skill.description,
              content: skill.content,
              projectId: skill.projectId ?? '',
            })
          }
          onUpdate={(skill) =>
            void act('update', async () => setPreview(await invoke('skills.updateSource', skill.id)))
          }
        />
      )}
      {draft && (
        <SkillEditor
          draft={draft}
          projects={projects}
          busy={busy === 'save'}
          onCancel={() => setDraft(null)}
          onSave={(value, use) =>
            void act('save', async () => {
              if (value.id)
                await invoke(
                  'skills.edit',
                  value.id,
                  { description: value.description, content: value.content, files: value.files },
                  value.revision ?? 0,
                )
              else {
                const created = await invoke('skills.create', {
                  name: value.name,
                  description: value.description,
                  content: value.content,
                  projectId: projectOfUse(use),
                  files: value.files ?? undefined,
                })
                if (use.providers.length < AGENT_PROVIDERS.length)
                  await invoke('skills.setProviders', created.id, use.providers)
                if (use.place === CHAT_APPS_PLACE) await invoke('skills.setChannels', created.id, use.channels)
              }
              setDraft((current) => (current === draft ? null : current))
            })
          }
        />
      )}
      {elsewhere && (
        <SkillsElsewhere
          have={have}
          busy={busy}
          error={error}
          onChoose={(skill) =>
            void install(skill.path, skill.path, skill.name).then((done) => done && setElsewhere(false))
          }
          onCancel={() => {
            sourcesLeft.current++
            setElsewhere(false)
            setError(null)
          }}
        />
      )}
      {adding && (
        <AddSkillSource
          busy={busy === 'source'}
          error={error}
          onCancel={() => {
            sourcesLeft.current++
            setAdding(false)
            setError(null)
          }}
          onSubmit={(source, name) =>
            void install('source', source, name || undefined).then((done) => done && setAdding(false))
          }
        />
      )}
    </div>
  )
}

/** An installed or written skill: who uses it and where, and what to do with it. */
function SkillDetail({
  skill,
  sync,
  projects,
  models,
  busy,
  onClose,
  onOpenConnectors,
  act,
  onEdit,
  onUpdate,
}: {
  skill: ManagedSkill
  sync: ReturnType<typeof useToolSync>['status']
  projects: Project[]
  models: AgentModel[]
  busy: string | null
  onClose: () => void
  onOpenConnectors: () => void
  act: (key: string, work: () => Promise<unknown>) => Promise<unknown>
  onEdit: (skill: ManagedSkill) => void
  onUpdate: (skill: ManagedSkill) => void
}) {
  useLanguage()
  const { invoke } = useHost()
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [showFiles, setShowFiles] = useState(false)
  const elsewhere = useRemoveElsewhere(`skill:${skill.name}`, sync)
  const chatApps = useChatApps(invoke)
  const read = useCallback((path: string) => invoke('skills.fileText', { skillId: skill.id }, path), [invoke, skill.id])
  const bundle = skill.installation ?? skill.bundle
  const connector = fromConnector(skill)
  const plugin = skillPlugin(skill.installation?.source)
  const chosen = skill.providers?.length
    ? AGENT_PROVIDERS.filter((provider) => skill.providers!.includes(provider))
    : [...AGENT_PROVIDERS]
  if (confirmRemove)
    return (
      <Dialog
        title={t('Remove {name}?', { name: skill.name })}
        confirmLabel={t('Remove')}
        danger
        busy={busy === 'remove'}
        leavable
        onCancel={() => setConfirmRemove(false)}
        onConfirm={() =>
          void act('remove', async () => {
            await elsewhere.before()
            await invoke('skills.remove', skill.id)
            onClose()
          })
        }
      >
        <p className="m-0 text-control">{t('Agents stop using it in new turns.')}</p>
        <RemoveElsewhere control={elsewhere} />
      </Dialog>
    )
  return (
    <Dialog
      title={skill.name}
      confirmLabel={t('Done')}
      cancellable={false}
      onConfirm={onClose}
      onCancel={onClose}
      footerLeading={
        connector ? undefined : (
          <Button size="sm" variant="ghost" className="hover:text-bad" onClick={() => setConfirmRemove(true)}>
            {t('Remove')}
          </Button>
        )
      }
    >
      <div className="flex min-w-0 flex-col gap-3">
        {skill.description && <p className="m-0 text-control text-muted-foreground">{skill.description}</p>}
        {skill.installation && (
          <p className="m-0 truncate text-caption text-muted-foreground" title={plugin ?? skill.installation.source}>
            {connector
              ? t('Comes with the {0} connector: it updates, turns off and is removed with it.', {
                  '0': skill.installation.source.slice(7),
                })
              : plugin
                ? t('Comes with the {0} plugin: it updates and is removed with it.', { '0': plugin })
                : t('From {source}. Update brings in its changes; make a copy to edit it yourself.', {
                    source: skill.installation.source,
                  })}
          </p>
        )}
        {showFiles ? (
          <div className="dialog-wide">
            <SkillFiles
              markdown={bundle?.markdown ?? skill.content}
              files={bundle ? bundleFiles(bundle) : []}
              read={read}
            />
          </div>
        ) : (
          <Button size="sm" variant="ghost" className="self-start" onClick={() => setShowFiles(true)}>
            <BookOpen size={13} />
            {t('Show what it tells agents')}
          </Button>
        )}
        <UseFor
          value={{
            providers: chosen,
            place: skill.channels ? CHAT_APPS_PLACE : (skill.projectId ?? ''),
            channels: skill.channels ?? [],
          }}
          projects={projects}
          chatApps={chatApps}
          disabled={busy !== null}
          placeLocked={
            connector ? t('Used where the {0} connector is.', { '0': skill.installation!.source.slice(7) }) : undefined
          }
          onChange={(next) =>
            void act('use', async () => {
              if (next.providers.join() !== chosen.join()) await invoke('skills.setProviders', skill.id, next.providers)
              if (next.place === CHAT_APPS_PLACE) {
                if (next.channels.join() !== (skill.channels ?? []).join())
                  await invoke('skills.setChannels', skill.id, next.channels)
                return
              }
              if (skill.channels) await invoke('skills.setChannels', skill.id, null)
              if (next.place !== (skill.projectId ?? '')) await invoke('skills.move', skill.id, next.place || null)
            })
          }
        />
        <SkillHelperChoice
          value={helperFields(skill)}
          models={models}
          disabled={busy !== null}
          onChange={(helper) => void act('helper', () => invoke('skills.setHelper', skill.id, helper))}
        />
        <SafetyCheck target={{ kind: 'skill', skillId: skill.id }} />
        {!skill.installation && <SkillHistory skill={skill} busy={busy} act={act} />}
        {!connector && <AvailableOn toolKey={`skill:${skill.name}`} status={sync} />}
        <div className="flex flex-wrap gap-1.5">
          {connector ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                onClose()
                onOpenConnectors()
              }}
            >
              {t('Open in Connectors')}
            </Button>
          ) : (
            <>
              {skill.installation ? (
                <>
                  {!plugin && (
                    <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => onUpdate(skill)}>
                      {t('Check for update')}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy !== null}
                    onClick={() =>
                      void act('fork', async () => {
                        onEdit(await invoke('skills.fork', skill.id))
                        onClose()
                      })
                    }
                  >
                    {t('Edit a copy')}
                  </Button>
                </>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy !== null}
                  onClick={() => {
                    onEdit(skill)
                    onClose()
                  }}
                >
                  {t('Edit')}
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                disabled={busy !== null}
                onClick={() =>
                  void act('toggle', () =>
                    invoke('learning.control', skill.id, skill.status === 'active' ? 'disable' : 'restore'),
                  )
                }
              >
                {skill.status === 'active' ? t('Turn off') : t('Turn on')}
              </Button>
            </>
          )}
        </div>
      </div>
    </Dialog>
  )
}

/**
 * What a skill would add, before it is saved: what it tells agents, the files it brings, which agents use it and where,
 * and a safety read on request. Its scripts come with it, since its instructions call them.
 */
function SkillReview({
  preview,
  projects,
  busy,
  onConfirm,
  onCancel,
  onCleaned,
}: {
  preview: SkillInstallPreview
  projects: Project[]
  busy: boolean
  onConfirm: (use: UseChoice) => void
  onCancel: () => void
  /** The cleaned copy, staged under a new id, takes the place of the one under review. */
  onCleaned: (preview: SkillInstallPreview) => void
}) {
  useLanguage()
  const { invoke } = useHost()
  const [use, setUse] = useState<UseChoice>({ ...EVERY_USE, place: preview.projectId ?? '' })
  const chatApps = useChatApps(invoke)
  const [audit, setAudit] = useState<ToolAudit | null>(null)
  const [cleaning, setCleaning] = useState(false)
  const [cleanError, setCleanError] = useState<string | null>(null)
  const findings = audit?.findings ?? []
  const clean = async () => {
    setCleaning(true)
    setCleanError(null)
    try {
      const { preview: next } = await invoke('tools.clean', { kind: 'skill', stageId: preview.id }, findings)
      onCleaned(next)
    } catch (reason) {
      setCleanError(errorText(reason))
    } finally {
      setCleaning(false)
    }
  }
  const cleaned = preview.cleaned
  const scriptFiles = preview.files.filter((file) => file.script)
  const read = useCallback(
    (path: string) => invoke('skills.fileText', { stageId: preview.id }, path),
    [invoke, preview.id],
  )
  return (
    <Dialog
      title={
        preview.updatingId ? t('Update {name}', { name: preview.name }) : t('Install {name}', { name: preview.name })
      }
      confirmLabel={
        findings.length && !cleaned ? t('Install as it is') : preview.updatingId ? t('Update') : t('Install')
      }
      busy={busy}
      leavable
      confirmDisabled={cleaning}
      onCancel={onCancel}
      onConfirm={() => onConfirm(use)}
    >
      <div className="dialog-wide flex min-w-0 flex-col gap-3">
        {preview.description && <p className="m-0 text-control text-muted-foreground">{preview.description}</p>}
        <p className="m-0 truncate text-caption text-muted-foreground" title={preview.source}>
          {preview.source}
        </p>
        {preview.updatingId && (
          <p className="m-0 text-caption text-muted-foreground">
            {[
              preview.changes.added.length ? t('{0} added', { '0': preview.changes.added.length }) : '',
              preview.changes.changed.length ? t('{0} changed', { '0': preview.changes.changed.length }) : '',
              preview.changes.removed.length ? t('{0} removed', { '0': preview.changes.removed.length }) : '',
            ]
              .filter(Boolean)
              .join(' · ') || t('No file changes')}
          </p>
        )}
        {!preview.updatingId && (
          <UseFor value={use} onChange={setUse} projects={projects} chatApps={chatApps} disabled={busy} />
        )}
        {cleaned && (
          <section
            aria-label={t('Cleaned by AI')}
            className="flex min-w-0 flex-col gap-1 rounded-(--radius-s) bg-fill px-3 py-2.5 text-caption"
          >
            <span className="text-control text-foreground">{t('Cleaned by AI')}</span>
            {cleaned.summary && <span className="text-muted-foreground">{cleaned.summary}</span>}
            <span className="text-muted-foreground">
              {[
                cleaned.changed.length ? t('Changed: {0}', { 0: cleaned.changed.join(', ') }) : '',
                cleaned.removed.length ? t('Removed: {0}', { 0: cleaned.removed.join(', ') }) : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
            <span className="text-muted-foreground">
              {t('This copy is no longer the source’s. Read the changed files, and check it again before installing.')}
            </span>
          </section>
        )}
        <SafetyCheck target={{ kind: 'skill', stageId: preview.id }} disabled={busy || cleaning} onResult={setAudit} />
        {findings.length > 0 && (
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex min-w-0 items-center justify-between gap-3">
              <span className="min-w-0 text-caption text-muted-foreground">
                {t('Install it as it is, or have AI remove what it found and review the cleaned copy first.')}
              </span>
              <Button
                size="sm"
                variant="secondary"
                className="flex-none"
                disabled={busy || cleaning}
                onClick={() => void clean()}
              >
                {cleaning && <LoadingIcon />}
                {cleaning ? t('Removing…') : t('Remove with AI')}
              </Button>
            </div>
            {cleanError && (
              <p role="alert" className="m-0 text-caption text-bad">
                {cleanError}
              </p>
            )}
          </div>
        )}
        <SkillFiles
          markdown={preview.markdown}
          files={preview.files}
          read={read}
          changed={
            cleaned
              ? new Set(cleaned.changed)
              : preview.updatingId
                ? new Set([...preview.changes.added, ...preview.changes.changed])
                : undefined
          }
        />
        {scriptFiles.length > 0 && (
          <p className="m-0 text-caption text-muted-foreground">
            {scriptFiles.length === 1
              ? t('It comes with 1 script its instructions call. Ramu never runs it itself.')
              : t('It comes with {0} scripts its instructions call. Ramu never runs them itself.', {
                  '0': scriptFiles.length,
                })}
          </p>
        )}
      </div>
    </Dialog>
  )
}

function SkillEditor({
  draft,
  projects,
  busy,
  onSave,
  onCancel,
}: {
  draft: Draft
  projects: Project[]
  busy: boolean
  onSave: (draft: Draft, use: UseChoice) => void
  onCancel: () => void
}) {
  useLanguage()
  const [value, setValue] = useState(draft)
  const [use, setUse] = useState<UseChoice>({ ...EVERY_USE, place: draft.projectId })
  const { invoke } = useHost()
  const chatApps = useChatApps(invoke)
  const sent = draft.files
  const readSent = useCallback(async (path: string) => skillFileText(sent?.files[path] ?? ''), [sent])
  return (
    <Dialog
      title={draft.id ? t('Edit {name}', { name: draft.name }) : t('Write a skill')}
      confirmLabel={t('Save')}
      busy={busy}
      leavable
      confirmDisabled={!value.name.trim() || !value.description.trim() || !value.content.trim()}
      onCancel={onCancel}
      onConfirm={() => onSave(value, use)}
    >
      <div className="flex min-w-0 flex-col gap-2.5">
        {!draft.id && (
          <Input
            autoFocus
            aria-label={t('Name')}
            placeholder={t('Name, such as release-notes')}
            value={value.name}
            onChange={(event) => setValue({ ...value, name: event.target.value })}
          />
        )}
        <Input
          aria-label={t('When to use it')}
          placeholder={t('When an agent should use it, in one sentence')}
          value={value.description}
          onChange={(event) => setValue({ ...value, description: event.target.value })}
        />
        <Textarea
          aria-label={t('Instructions')}
          placeholder={t('The steps an agent follows, in plain sentences')}
          className="min-h-48 font-mono text-caption"
          value={value.content}
          onChange={(event) => setValue({ ...value, content: event.target.value })}
        />
        {sent && (
          <div className="dialog-wide">
            <SkillFiles markdown={value.content} files={bundleFiles(sent)} read={readSent} />
          </div>
        )}
        {!draft.id && <UseFor value={use} onChange={setUse} projects={projects} chatApps={chatApps} disabled={busy} />}
      </div>
    </Dialog>
  )
}

function AddSkillSource({
  busy,
  error,
  onCancel,
  onSubmit,
}: {
  busy: boolean
  /** Why the last try failed, shown in the dialog so the source can be corrected without typing it again. */
  error: string | null
  onCancel: () => void
  onSubmit: (source: string, name: string) => void
}) {
  useLanguage()
  const [source, setSource] = useState('')
  const [name, setName] = useState('')
  return (
    <Dialog
      title={t('Add a skill from its source')}
      confirmLabel={t('Review')}
      busy={busy}
      leavable
      confirmDisabled={!source.trim()}
      onCancel={onCancel}
      onConfirm={() => onSubmit(source.trim(), name.trim())}
    >
      <div className="flex flex-col gap-2">
        <Input
          autoFocus
          aria-label={t('Skill source')}
          placeholder={t('owner/repo, an address or a folder')}
          value={source}
          onChange={(event) => setSource(event.target.value)}
        />
        <Input
          aria-label={t('Skill name (optional)')}
          placeholder={t('Skill name, when the repository has several')}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        {error && <Quiet alert>{error}</Quiet>}
      </div>
    </Dialog>
  )
}
