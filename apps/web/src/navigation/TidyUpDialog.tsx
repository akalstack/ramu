import { useEffect, useState } from 'react'
import { GROUP_NAME_MAX, keepsGroups } from '@ramu/shared/chat/projectGroups'
import {
  askHosts,
  keepEdits,
  tidies,
  tidyChanges,
  tidyPlan,
  type TidyPlan,
  type TidySuggestion,
} from '@ramu/shared/chat/tidyUp'
import { shortHostName } from '@ramu/shared/hostLabel'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { Input } from '@/components/desktop-input'
import { InlineNote } from '@/components/inline-note'
import { LoadingLine } from '@/components/loading-line'
import { Notice } from '@/components/notice'
import { ownHostId } from '../hosts'
import { t, useLanguage } from '../i18n'
import { invokerFor } from '../ipc'
import { errorText, isOlderServiceError } from '../lib/errors'
import { Dialog, Dropdown } from '../Menu'
import { useHostThreads } from '../work/hostThreads'
import { useComputers } from '../workspace/computers'
import { ramuHosts } from './hostGroups'
import { applyTidyUp, groupedProjects, type GroupedProject } from './projectGroups'

/** Opens Tidy up wherever a menu or the command palette asks for it (see openTidyUp). */
export function TidyUpHost() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const show = () => setOpen(true)
    window.addEventListener('ramu:tidy-up', show)
    return () => window.removeEventListener('ramu:tidy-up', show)
  }, [])
  return open ? <TidyUpDialog onClose={() => setOpen(false)} /> : null
}

type Suggested = Awaited<ReturnType<typeof askHosts<GroupedProject>>>['suggested']

interface Answer {
  /** The projects as they were when they were sent, which the preview and Undo go by. */
  projects: GroupedProject[]
  suggested: Suggested
  /** Hosts left out, with why. */
  notes: { host: string; text: string }[]
}

const suggest = (host: string): Promise<TidySuggestion> => invokerFor(host)('projects.suggestGroups')

const reasonOf = (reason: unknown) =>
  isOlderServiceError(reason) ? t('Update Ramu on that computer to group its projects.') : errorText(reason)

/** Asks every host that can group about its own projects. */
async function ask(projects: GroupedProject[]): Promise<Answer> {
  const hosts = new Map<string, Map<string, GroupedProject>>()
  const notes = new Map<string, string>()
  for (const project of projects) {
    if (!project.store) notes.set(project.host, t('This host is offline, so its projects stay as they are.'))
    else if (!keepsGroups(project)) notes.set(project.host, t('Update Ramu on that computer to group its projects.'))
    else
      hosts.set(project.host, (hosts.get(project.host) ?? new Map<string, GroupedProject>()).set(project.id, project))
  }
  const { suggested, failed } = await askHosts(hosts, suggest)
  for (const [host, reason] of failed) notes.set(host, reasonOf(reason))
  return { projects, suggested, notes: [...notes].map(([host, text]) => ({ host, text })) }
}

/**
 * A preview of the groups a small model suggests from the projects' names. Nothing changes until Apply: a group can be
 * renamed, a project sent to another one, and any change unticked.
 */
function TidyUpDialog({ onClose }: { onClose: () => void }) {
  useLanguage()
  const computers = useComputers()?.computers ?? []
  const projects = groupedProjects(useHostThreads(ramuHosts(computers, ownHostId())))
  // Asked once as it opens, and again only on Try again: later changes to the lists ask nothing.
  const [asked, setAsked] = useState(() => ask(projects))
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [change, setChange] = useState(false)
  const [plan, setPlan] = useState<TidyPlan<GroupedProject> | null>(null)
  useEffect(() => {
    let current = true
    void asked.then((next) => {
      if (!current) return
      setAnswer(next)
      setPlan(tidyPlan(next.projects, next.suggested, false))
    })
    return () => {
      current = false
    }
  }, [asked])

  const hostName = (id: string) => shortHostName(computers.find((entry) => entry.id === id)?.name ?? id)
  const retry = () => {
    setAnswer(null)
    setPlan(null)
    setChange(false)
    setAsked(ask(projects))
  }
  const allowChange = (next: boolean) => {
    if (!answer || !plan) return
    setChange(next)
    setPlan(keepEdits(tidyPlan(answer.projects, answer.suggested, next), plan))
  }
  const failed = answer !== null && answer.suggested.length === 0
  const unnamed = plan?.groups.some((group) => !group.name.trim() && plan.rows.some((row) => row.to === group.key))
  const ready = !!plan && !!answer && !failed && !unnamed && tidies(plan, answer.projects)
  const apply = () => {
    if (!plan || !answer) return
    onClose()
    applyTidyUp(
      tidyChanges(plan, answer.projects, { newId: () => crypto.randomUUID(), at: Date.now() }),
      plan.archive.filter((entry) => entry.on).map((entry) => entry.project),
    )
  }
  const setRow = (project: GroupedProject, patch: { on?: boolean; to?: string }) =>
    setPlan(
      (current) =>
        current && {
          ...current,
          rows: current.rows.map((row) => (row.project === project ? { ...row, ...patch } : row)),
        },
    )
  const setName = (key: string, name: string) =>
    setPlan(
      (current) =>
        current && {
          ...current,
          groups: current.groups.map((group) => (group.key === key ? { ...group, name } : group)),
        },
    )
  const setArchive = (project: GroupedProject, on: boolean) =>
    setPlan(
      (current) =>
        current && {
          ...current,
          archive: current.archive.map((entry) => (entry.project === project ? { ...entry, on } : entry)),
        },
    )

  return (
    <Dialog
      title={t('Tidy up projects')}
      confirmLabel={t('Apply')}
      confirmDisabled={!ready}
      onConfirm={apply}
      onCancel={onClose}
    >
      <div className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto">
        {!answer && <LoadingLine label={t('Sorting your projects by name…')} />}
        {failed && (
          <Notice
            tone="bad"
            role="alert"
            title={t('Tidy up could not suggest groups')}
            actions={
              <Button size="sm" variant="secondary" onClick={retry}>
                {t('Try again')}
              </Button>
            }
          >
            {t('Nothing was changed. You can still group projects from their menus.')}
          </Notice>
        )}
        {answer?.notes.map(({ host, text }) => (
          <InlineNote key={host}>{computers.length > 1 ? `${hostName(host)}: ${text}` : text}</InlineNote>
        ))}
        {plan && !failed && (
          <>
            <p className="m-0 text-caption text-muted-foreground">
              {plan.rows.length
                ? t('Nothing changes until you apply it. Only names were sent to the model.')
                : t('Your projects need no other groups.')}
            </p>
            {answer!.projects.some((project) => project.group) && (
              <label className="flex items-center gap-2 text-control">
                <Checkbox checked={change} onCheckedChange={(on) => allowChange(on === true)} />
                {t('May also change the groups I made')}
              </label>
            )}
            {plan.groups.map((group) => {
              const rows = plan.rows.filter((row) => row.to === group.key)
              if (!rows.length) return null
              return (
                <section key={group.key} aria-label={group.name} className="flex flex-col gap-1">
                  <Input
                    size="sm"
                    aria-label={t('Group name')}
                    value={group.name}
                    maxLength={GROUP_NAME_MAX}
                    aria-invalid={!group.name.trim() || undefined}
                    onChange={(event) => setName(group.key, event.target.value)}
                  />
                  {rows.map(({ project, on, to }) => (
                    <div key={`${project.host}:${project.id}`} className="flex min-w-0 items-center gap-2 pl-2.5">
                      <label className="flex min-w-0 flex-1 items-center gap-2 text-control">
                        <Checkbox checked={on} onCheckedChange={(next) => setRow(project, { on: next === true })} />
                        <span className="min-w-0 truncate" title={project.title}>
                          {project.title}
                        </span>
                        {project.group && (
                          <span className="min-w-0 truncate text-caption text-muted-foreground">
                            {t('from {0}', { 0: project.group.name })}
                          </span>
                        )}
                      </label>
                      <Dropdown
                        label={t('Group for {0}', { 0: project.title })}
                        value={to}
                        options={plan.groups
                          .filter((entry) => entry.key !== project.group?.id)
                          .map((entry) => ({ value: entry.key, label: entry.name }))}
                        onChange={(next) => setRow(project, { to: next })}
                      />
                    </div>
                  ))}
                </section>
              )
            })}
            {plan.archive.length > 0 && (
              <section aria-label={t('Could be archived')} className="flex flex-col gap-1">
                <h3 className="m-0 text-caption font-normal text-muted-foreground">{t('Could be archived')}</h3>
                {plan.archive.map(({ project, on }) => (
                  <label
                    key={`${project.host}:${project.id}`}
                    className="flex min-w-0 items-center gap-2 pl-2.5 text-control"
                  >
                    <Checkbox checked={on} onCheckedChange={(next) => setArchive(project, next === true)} />
                    <span className="min-w-0 truncate" title={project.title}>
                      {project.title}
                    </span>
                  </label>
                ))}
              </section>
            )}
          </>
        )}
      </div>
    </Dialog>
  )
}
