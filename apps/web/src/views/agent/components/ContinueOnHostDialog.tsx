import { useEffect, useState } from 'react'
import { Textarea } from '@/components/desktop-input'
import { LoadingIcon } from '@/components/loading-icon'
import { Paperclip } from '@/icons'
import type { PortableTool } from '@ramu/shared/toolSync'
import type { Attachment } from '@ramu/shared/types'
import {
  CHAT_BLOCKS,
  chatStays,
  losesInstructions,
  CONTINUE_HOSTS,
  prepareTargets,
  startTargets,
  type ContinuationPackage,
  type TargetPlan,
  type TargetProblem,
} from '@ramu/shared/continuation'
import { Button } from '@/components/desktop-button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/dialog'
import { AccessMenu, accessName } from '../../../chat/AgentControls'
import { t, useLanguage } from '../../../i18n'
import { invokeOn } from '../../../ipc'
import { errorText } from '../../../lib/errors'
import { useHost } from '../../../workspace/HostProvider'
import { useComputers } from '../../../workspace/computers'
import { pickHostFolder } from '../../../workspace/addProject'
import { Attachments } from '../../../composer/Attachments'
import { HostModelBar } from './HostModelBar'

type Invoke = (hostId: string, method: string, ...args: unknown[]) => Promise<unknown>
const anyHost = invokeOn as unknown as Invoke

const problemText = (problem: ContinuationPackage['problem'], chat: boolean) =>
  problem === 'no-remote'
    ? t('This repository has no Git remote, so another host has nothing to start from. Add a remote and push first.')
    : problem === 'several-repositories'
      ? t('A multi-repository workspace must already exist on that host. This one has no match there yet.')
      : problem === 'update-host'
        ? t('This host runs an older Ramu that cannot continue a project elsewhere. Update Ramu on it first.')
        : chat
          ? t('This project has no conversation to continue yet.')
          : t('This thread has no conversation to continue yet.')

const ids = () => ({ key: crypto.randomUUID(), cloneId: crypto.randomUUID() })

/** As many files as a message in the composer takes, and as large. */
const MAX_FILES = 10
const MAX_BYTES = 10 * 1024 * 1024

const pickFiles = () =>
  new Promise<File[]>((resolve) => {
    const picker = document.createElement('input')
    picker.type = 'file'
    picker.multiple = true
    picker.onchange = () => resolve(Array.from(picker.files ?? []))
    picker.oncancel = () => resolve([])
    picker.click()
  })

const base64Of = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1]!)
    reader.onerror = () => reject(new Error(t('Could not read {0}', { 0: file.name })))
    reader.readAsDataURL(file)
  })

/**
 * The skills and MCP servers this thread used that the other host lacks, before the thread moves there, with one way
 * to send them for review on that host.
 */
function MissingTools({
  used,
  targetId,
  targetName,
  from,
}: {
  used: PortableTool[]
  targetId: string
  targetName: string
  from: string
}) {
  useLanguage()
  const [missing, setMissing] = useState<PortableTool[] | null>(null)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!used.length) return
    let live = true
    void invokeOn(targetId, 'toolSync.compare', used).then(
      (states) => live && setMissing(used.filter((_tool, index) => states[index]?.state !== 'same')),
      () => live && setMissing([]),
    )
    return () => {
      live = false
    }
  }, [used, targetId])
  if (!missing?.length) return null
  return (
    <p className="m-0 flex flex-wrap items-center gap-2 text-need">
      {sent
        ? t('Waiting for review on {0}: {1}', { 0: targetName, 1: missing.map((tool) => tool.name).join(', ') })
        : t('Not on {0}: {1}', { 0: targetName, 1: missing.map((tool) => tool.name).join(', ') })}
      {!sent && (
        <Button
          size="xs"
          variant="secondary"
          onClick={() =>
            void invokeOn(targetId, 'toolSync.receive', missing, from).then(
              () => setSent(true),
              (cause) => setError(errorText(cause)),
            )
          }
        >
          {t('Install there')}
        </Button>
      )}
      {error && <span className="text-bad">{error}</span>}
    </p>
  )
}

/**
 * Shows what will travel and what stays, sets the project up where it is missing, and starts after one confirmation. A
 * chat has no project, so it shows only what stays and what it runs on there.
 */
export function ContinueOnHostDialog({
  taskId,
  targetId,
  chat = false,
  onClose,
}: {
  taskId: string
  targetId: string
  chat?: boolean
  onClose: () => void
}) {
  useLanguage()
  const host = useHost()
  const computers = useComputers()
  const here = computers?.computers.find((computer) => computer.id === host.id)
  const available = (computers?.computers ?? []).filter(
    (computer) => computer.id !== host.id && computer.status === 'connected',
  )
  const [targets, setTargets] = useState([targetId])
  const [pack, setPack] = useState<ContinuationPackage | null>(null)
  const [plans, setPlans] = useState<Record<string, TargetPlan | TargetProblem>>({})
  const [named, setNamed] = useState<Record<string, boolean>>({})
  // A host that would commit as another email is chosen only after Continue anyway.
  const [acknowledged, setAcknowledged] = useState<Record<string, boolean>>({})
  const [outcomes, setOutcomes] = useState<Record<string, string | null>>({})
  const [keys] = useState(() => new Map<string, ReturnType<typeof ids>>())
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  // Each file shows from this host, as in the composer, and is stored on every host the thread starts on. The copy
  // here only backs its chip; like a file removed from the composer, it stays with this host's attachments.
  const [files, setFiles] = useState<{ attachment: Attachment; data: string }[]>([])
  const [uploading, setUploading] = useState(false)
  const [used, setUsed] = useState<PortableTool[]>([])
  const key = targets.join(',')

  useEffect(() => {
    let live = true
    void invokeOn(host.id, 'toolSync.usedBy', taskId).then(
      (tools) => live && setUsed(tools),
      () => {},
    )
    return () => {
      live = false
    }
  }, [host.id, taskId])

  useEffect(() => {
    let live = true
    void prepareTargets(anyHost, { hostId: host.id, taskId }, key.split(','), chat).then(
      (result) => {
        if (!live) return
        setPack(result.pack)
        setPlans(result.plans)
      },
      (cause) => live && setError(errorText(cause)),
    )
    return () => {
      live = false
    }
  }, [host.id, taskId, key, chat])

  const name = (id: string) => available.find((computer) => computer.id === id)?.name ?? ''
  const repo = pack?.repo
  const pending = targets.filter((id) => outcomes[id] !== null)
  /** Hosts are compared by Git author email: the warning names both before anything crosses. */
  const warning = (id: string) => {
    const plan = plans[id]
    return plan &&
      !('error' in plan) &&
      pack?.gitEmail &&
      plan.gitEmail &&
      pack.gitEmail.toLowerCase() !== plan.gitEmail.toLowerCase()
      ? t('This thread is {0}. On {1} it would run as {2}.', { 0: pack.gitEmail, 1: name(id), 2: plan.gitEmail })
      : null
  }
  const ready = pending.every((id) => {
    const plan = plans[id]
    return plan && !('error' in plan) && (plan.match?.by !== 'name' || named[id]) && (!warning(id) || acknowledged[id])
  })
  const attach = async () => {
    const picked = await pickFiles()
    if (!picked.length) return
    setUploading(true)
    setError(null)
    try {
      if (picked.length + files.length > MAX_FILES) throw new Error(t('Attach up to 10 files per message.'))
      const added = await Promise.all(
        picked.map(async (file) => {
          if (!file.size || file.size > MAX_BYTES)
            throw new Error(t('{0}: files must be nonempty and no larger than 10 MB.', { 0: file.name }))
          const data = await base64Of(file)
          return { attachment: await host.invoke('attachments.add', file.name, data), data }
        }),
      )
      setFiles((current) => [...current, ...added])
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setUploading(false)
    }
  }
  const setModel = (id: string, settings: TargetPlan['settings']) =>
    setPlans((current) => {
      const plan = current[id]
      // The bar picks a model and effort; the access stays as chosen beside it.
      return plan && !('error' in plan)
        ? { ...current, [id]: { ...plan, settings: { ...settings, access: plan.settings.access } } }
        : current
    })
  const start = async () => {
    if (!pack || !here) return
    setBusy(true)
    setError(null)
    try {
      const result = await startTargets(anyHost, {
        pack,
        from: { hostId: host.id, hostName: here.name, taskId, title: pack.title },
        note,
        attach: (hostId) =>
          Promise.all(
            files.map(
              async ({ attachment, data }) => (await invokeOn(hostId, 'attachments.add', attachment.name, data)).id,
            ),
          ),
        targets: pending.map((id) => {
          if (!keys.has(id)) keys.set(id, ids())
          return { id, name: name(id), plan: plans[id] as TargetPlan, useNamed: !!named[id], ...keys.get(id)! }
        }),
      })
      const next = { ...outcomes, ...result }
      setOutcomes(next)
      if (targets.every((id) => next[id] === null)) onClose()
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(false)
    }
  }
  const title =
    targets.length === 1
      ? t('Continue on {0}', { 0: name(targets[0]!) })
      : t('Continue on {0} hosts', { 0: targets.length })

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {chat
              ? t(
                  'The conversation travels with secrets removed and goes on there as a project. This project stays here, and that host may use a different provider account.',
                )
              : t(
                  'The conversation travels with secrets removed, and can quote code and uncommitted content. Files stay here, and that host may use a different provider account.',
                )}
          </DialogDescription>
        </DialogHeader>
        {!pack && !error && <p className="text-caption text-muted-foreground">{t('Loading…')}</p>}
        {pack && (
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-control">
            {pack.problem && <li className="text-bad">{problemText(pack.problem, chat)}</li>}
            {pack.running && (
              <li className="text-bad">
                {chat
                  ? t('Stop this project first. A running agent cannot move.')
                  : t('Stop this thread first. A running agent cannot move.')}
              </li>
            )}
            {pack.chat && chatStays(pack.chat).map(({ text, values }) => <li key={text}>{t(text, values)}</li>)}
            {losesInstructions(
              pack,
              targets.map((id) => ({ id, plan: plans[id] })),
            ).map(({ id }) => (
              <li key={id} className="text-need">
                {t('Update Ramu on {0} to take this project’s instructions there. It continues without them.', {
                  0: name(id),
                })}
              </li>
            ))}
            {repo && (
              <li>
                {repo.pushed
                  ? t('Starts from {0} at {1}', { 0: repo.branch, 1: repo.commit.slice(0, 7) })
                  : t('{0} is not pushed, so that host starts from its default branch', { 0: repo.branch })}
              </li>
            )}
            {repo && (repo.dirtyFiles > 0 || repo.unpushed > 0) && (
              <li className="text-need">
                {t('Left behind: {0} changed files and {1} unpushed commits. Commit and push first to bring them.', {
                  0: repo.dirtyFiles,
                  1: repo.unpushed,
                })}
              </li>
            )}
            {pack.queued > 0 && <li>{t('{0} queued messages stay here', { 0: pack.queued })}</li>}
          </ul>
        )}
        {(pack?.repo || (pack?.chat && !pack.problem)) &&
          targets.map((id) => {
            const plan = plans[id]
            const outcome = outcomes[id]
            return (
              <section key={id} className="flex flex-col gap-1 rounded-(--radius-m) bg-fill p-3 text-control">
                <p className="m-0 font-medium">{name(id)}</p>
                {outcome === null ? (
                  <p className="m-0 text-muted-foreground">{t('Started')}</p>
                ) : !plan ? (
                  <p className="m-0 text-muted-foreground">{t('Loading…')}</p>
                ) : 'error' in plan ? (
                  <p className="m-0 text-bad">
                    {plan.blocked ? t(CHAT_BLOCKS[plan.blocked], { 0: name(id) }) : plan.error}
                  </p>
                ) : (
                  <>
                    {!repo ? null : plan.match?.by === 'name' && !named[id] ? (
                      <p className="m-0 flex flex-wrap items-center gap-2">
                        {t('{0} has the same name but a different remote.', { 0: plan.match.name })}
                        <Button variant="secondary" size="xs" onClick={() => setNamed({ ...named, [id]: true })}>
                          {t('Use {0}', { 0: plan.match.name })}
                        </Button>
                      </p>
                    ) : plan.match ? (
                      <p className="m-0">{t('Repository: {0}', { 0: plan.match.name })}</p>
                    ) : (
                      <p className="m-0 flex flex-wrap items-center gap-2">
                        {t('Set up on {0}: clones {1} into {2}', {
                          0: name(id),
                          1: repo.repoName,
                          2: plan.parent,
                        })}
                        <Button
                          variant="ghost"
                          size="xs"
                          disabled={busy}
                          aria-label={t('Change where the repository goes')}
                          onClick={() =>
                            void pickHostFolder(id, { purpose: 'parent', start: plan.parent }).then(
                              (parent) => parent && setPlans((current) => ({ ...current, [id]: { ...plan, parent } })),
                            )
                          }
                        >
                          {t('Change…')}
                        </Button>
                      </p>
                    )}
                    <HostModelBar
                      hostId={id}
                      settings={plan.settings}
                      onChange={(settings) => setModel(id, settings)}
                      disabled={busy}
                      fallback={
                        <p className="m-0 text-muted-foreground">
                          {t('Runs {0} with {1}', {
                            0: plan.settings.model || plan.settings.provider,
                            1: accessName(plan.settings.access, plan.settings.provider),
                          })}
                        </p>
                      }
                    >
                      {/* That host's default access to start with; the person may choose another for this thread. */}
                      <AccessMenu
                        settings={plan.settings}
                        disabled={busy}
                        onChange={(next) =>
                          setPlans((current) => {
                            const entry = current[id]
                            return entry && !('error' in entry)
                              ? { ...current, [id]: { ...entry, settings: { ...entry.settings, access: next.access } } }
                              : current
                          })
                        }
                      />
                    </HostModelBar>
                    <MissingTools used={used} targetId={id} targetName={name(id)} from={here?.name ?? ''} />
                    {warning(id) && (
                      <p className="m-0 text-need">
                        {warning(id)}{' '}
                        {!acknowledged[id] && (
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => setAcknowledged({ ...acknowledged, [id]: true })}
                          >
                            {t('Continue anyway')}
                          </Button>
                        )}
                      </p>
                    )}
                    {outcome && <p className="m-0 text-bad">{outcome}</p>}
                  </>
                )}
              </section>
            )
          })}
        {available.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 text-caption text-muted-foreground">
            {t('Hosts')}
            {/* Every other host, the one the menu suggested first among them: pick another, or add more. */}
            {[...available]
              .sort((a, b) => Number(b.id === targetId) - Number(a.id === targetId))
              .map((computer) => {
                const on = targets.includes(computer.id)
                return (
                  <Button
                    key={computer.id}
                    size="xs"
                    variant={on ? 'secondary' : 'ghost'}
                    aria-pressed={on}
                    disabled={busy || (!on && targets.length >= CONTINUE_HOSTS)}
                    onClick={() =>
                      setTargets(on ? targets.filter((id) => id !== computer.id) : [...targets, computer.id])
                    }
                  >
                    {computer.name}
                  </Button>
                )
              })}
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <Textarea
            rows={2}
            maxLength={4000}
            aria-label={t('Add a message')}
            placeholder={t('Add a message')}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          {files.length > 0 && (
            <Attachments
              files={files.map((file) => file.attachment)}
              size="small"
              onRemove={(id) => setFiles((current) => current.filter((file) => file.attachment.id !== id))}
            />
          )}
          <div>
            <Button
              variant="ghost"
              size="xs"
              aria-busy={uploading}
              disabled={busy || uploading || files.length >= MAX_FILES}
              onClick={() => void attach()}
            >
              {uploading ? <LoadingIcon /> : <Paperclip size={14} />}
              {uploading ? t('Adding files…') : t('Attach files')}
            </Button>
          </div>
        </div>
        {error && (
          <p role="alert" className="m-0 text-caption text-bad">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {Object.values(outcomes).includes(null) ? t('Close') : t('Cancel')}
          </Button>
          <Button
            disabled={!pack || !!pack.problem || pack.running || !ready || !pending.length || busy || uploading}
            onClick={() => void start()}
          >
            {busy ? t('Starting…') : title}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
