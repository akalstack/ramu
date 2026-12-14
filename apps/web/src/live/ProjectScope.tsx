import { useState } from 'react'
import {
  projectEditNotes,
  projectRuleRows,
  projectSettingRows,
  type ProjectSettingEdit,
} from '@ramu/shared/projectConfigEdit'
import type { ProjectEditPreview, ShipProjectStatus } from '@ramu/shared/types/ship'
import { ConfigDiff } from '@/components/config-diff'
import { Button } from '@/components/desktop-button'
import { Dialog, Dropdown } from '../Menu'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { useHost } from '../workspace/HostProvider'

/**
 * The Project scope of a project's delivery settings: what each repository's `ramu.json` sets for the whole team. A
 * change is shown as a diff first, written to the project's checkout on confirm, and never committed or pushed.
 */
export function ProjectScope({
  projectId,
  status,
  viewOnly,
  onSaved,
}: {
  projectId: string
  status: ShipProjectStatus
  viewOnly: boolean
  onSaved: (status: ShipProjectStatus) => void
}) {
  useLanguage()
  const host = useHost()
  const repositories = status.project ?? []
  const [repoId, setRepoId] = useState(repositories[0]?.repoId ?? '')
  const [pending, setPending] = useState<{ edit: ProjectSettingEdit; preview: ProjectEditPreview } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const repository = repositories.find((entry) => entry.repoId === repoId) ?? repositories[0]
  if (!repository) return null
  const locked = busy || viewOnly || !!repository.error
  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setBusy(false)
    }
  }
  const preview = (edit: ProjectSettingEdit) =>
    run(async () =>
      setPending({ edit, preview: await host.invoke('ship.previewProjectEdit', projectId, repository.repoId, edit) }),
    )
  const save = () =>
    pending &&
    run(async () => {
      const { edit, preview } = pending
      onSaved(await host.invoke('ship.applyProjectEdit', projectId, preview.repoId, edit, preview.before))
      setPending(null)
    })
  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-caption text-muted-foreground">
        {t('Shared with your team in ramu.json. What is set here overrides everyone’s own choice.')}{' '}
        {t('It can turn a permission off for everyone, never on.')}
      </p>
      {repositories.length > 1 && (
        <div className="flex flex-col gap-1">
          <span className="text-caption font-medium text-muted-foreground">{t('Repository')}</span>
          <Dropdown
            label={t('Repository')}
            className="w-full"
            value={repository.repoId}
            onChange={(value) => {
              setError(null)
              setRepoId(value)
            }}
            options={repositories.map((entry) => ({ value: entry.repoId, label: entry.repo }))}
          />
        </div>
      )}
      {repository.error && (
        <p role="alert" className="m-0 text-caption text-destructive">
          {repository.file}: {t(repository.error)}
          {repository.errorDetail ? ` (${repository.errorDetail})` : ''}
        </p>
      )}
      {!repository.error && !repository.exists && (
        <p className="m-0 text-caption text-muted-foreground">
          {t('This repository has no ramu.json yet. Setting a value creates it.')}
        </p>
      )}
      {viewOnly && (
        <p className="m-0 text-caption text-muted-foreground">
          {t('View-only access can’t change the project’s ramu.json.')}
        </p>
      )}
      {!repository.error &&
        projectSettingRows(repository, t).map((row) => (
          <div key={row.key} className="flex flex-col gap-1" data-project-setting={row.key}>
            <span className="text-caption font-medium text-muted-foreground">{row.title}</span>
            <div className="flex items-center gap-2">
              <Dropdown
                label={row.title}
                className="min-w-0 flex-1"
                disabled={locked}
                value={row.value}
                placeholder={t('Not set')}
                options={row.choices.map((choice) => ({ value: choice.id, label: choice.label }))}
                onChange={(id) => {
                  const choice = row.choices.find((each) => each.id === id)
                  if (choice && id !== row.value) void preview({ key: row.key, value: choice.value })
                }}
              />
              {row.set && (
                <Button size="sm" disabled={locked} onClick={() => void preview({ key: row.key, value: null })}>
                  {t('Remove from project')}
                </Button>
              )}
            </div>
            {row.pending && <p className="m-0 text-caption text-warn">{row.pending}</p>}
          </div>
        ))}
      {status.repository && (
        <dl className="m-0 grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-3 gap-y-1 text-caption">
          {projectRuleRows(status.repository, t).map((rule) => (
            <div key={rule.key} className="contents">
              <dt className="text-muted-foreground">{rule.title}</dt>
              <dd className="m-0 min-w-0 break-words">{rule.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {error && !pending && (
        <p role="alert" className="m-0 text-caption text-destructive">
          {error}
        </p>
      )}
      {pending && (
        <Dialog
          title={t('Change the project’s ramu.json?')}
          confirmLabel={t('Save to {0}', { 0: pending.preview.file })}
          busy={busy}
          error={error}
          onConfirm={() => void save()}
          onCancel={() => {
            setError(null)
            setPending(null)
          }}
        >
          <div className="flex flex-col gap-2">
            {projectEditNotes(pending.preview, t).map((note) => (
              <p key={note}>{note}</p>
            ))}
            <ConfigDiff diff={pending.preview.diff} label={t('Change to {0}', { 0: pending.preview.file })} />
          </div>
        </Dialog>
      )}
    </div>
  )
}
