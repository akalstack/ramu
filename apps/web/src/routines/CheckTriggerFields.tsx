// A routine started by a failed CI run ("Check failed"): which repositories and branches it watches, chosen in the
// routine editor, and how its last look at CI went.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Input } from '@/components/desktop-input'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { ContentSkeleton } from '@/components/content-skeleton'
import { InlineNote } from '@/components/inline-note'
import { X } from '@/icons'
import {
  CHECK_HOST_NAMES,
  MAX_CHECK_TARGETS,
  checkStatusText,
  namedBranches,
  toggleTarget,
  watchesBranch,
} from '@ramu/shared/checkTriggers'
import type { CheckTrigger, CheckTriggerStatus } from '@ramu/shared/types'
import { forgeProblemText } from '@ramu/shared/forgeScopes'
import { Dropdown } from '../Menu'
import { t, useLanguage } from '../i18n'
import { useLoadState } from '../lib/useLoadState'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'

/** The status of a "Check failed" routine's last look at CI, in a sentence or two. */
export function checkStatusLine(status: CheckTriggerStatus): string {
  const { text, values, then } = checkStatusText(status, forgeProblemText)
  return then ? `${t(text, values)} ${t(then)}` : t(text, values)
}

export function CheckTriggerFields({
  hostId,
  projectId,
  rule,
  onRule,
  status,
}: {
  hostId: string
  projectId: string
  rule: CheckTrigger
  onRule: (rule: CheckTrigger) => void
  /** The saved routine's last look, when there is one. */
  status?: CheckTriggerStatus
}) {
  useLanguage()
  const repos = useQuery({
    queryKey: ipcQueryKeyOn(hostId, 'routines.checkRepos', projectId),
    queryFn: () => queryInvokerFor(hostId)('routines.checkRepos', projectId),
  })
  const load = useLoadState({ hasData: !!repos.data, loading: repos.isFetching, error: repos.isError })
  const list = repos.data ?? []
  const [repo, setRepo] = useState('')
  const [branch, setBranch] = useState('')
  const chosenRepo = list.some((entry) => entry.repo === repo) ? repo : (list[0]?.repo ?? '')
  const extra = namedBranches(rule)
  const full = rule.targets.length >= MAX_CHECK_TARGETS
  const addBranch = () => {
    const name = branch.trim()
    if (!name || !chosenRepo) return
    onRule(toggleTarget(rule, list, { repo: chosenRepo, branch: name }, true))
    setBranch('')
  }
  return (
    <div className="routine-wide col-span-full grid gap-2" role="group" aria-label={t('Branches to watch')}>
      <span className="text-caption">{t('Branches to watch')}</span>
      {load.skeleton && <ContentSkeleton rows={2} />}
      {load.state === 'error' && (
        <InlineNote
          actions={
            <Button variant="ghost" size="sm" type="button" onClick={() => void repos.refetch()}>
              {t('Try again')}
            </Button>
          }
        >
          {t('Couldn’t read this project’s repositories.')}
        </InlineNote>
      )}
      {load.state === 'ready' && !list.length && (
        <p className="m-0 small text-caption text-bad" role="alert">
          {t(
            'This project has no repository on GitHub, GitLab, Bitbucket or Azure DevOps, so nothing can start this routine.',
          )}
        </p>
      )}
      {list.length > 0 && (
        <>
          <div className="flex flex-col gap-1.5 [&_label]:flex-row [&_label]:items-center">
            {list.map((entry) => (
              <label key={entry.repo}>
                <Checkbox
                  checked={watchesBranch(rule, entry.repo, null)}
                  onCheckedChange={(checked) =>
                    onRule(toggleTarget(rule, list, { repo: entry.repo, branch: null }, checked === true))
                  }
                />
                {t('{repo} · default branch ({branch}) on {host}', {
                  repo: entry.repo,
                  branch: entry.defaultBranch ?? t('unknown'),
                  host: CHECK_HOST_NAMES[entry.host],
                })}
              </label>
            ))}
            {extra.map((target) => (
              <div key={`${target.repo}@${target.branch}`} className="flex items-center gap-2 text-control">
                <span className="min-w-0 truncate">{`${target.repo} · ${target.branch}`}</span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  type="button"
                  aria-label={t('Stop watching {0}', { 0: `${target.repo} · ${target.branch}` })}
                  onClick={() => onRule(toggleTarget(rule, list, target, false))}
                >
                  <X size={13} />
                </Button>
              </div>
            ))}
            <label>
              <Checkbox
                checked={rule.myPullRequests}
                onCheckedChange={(checked) => onRule({ ...rule, myPullRequests: checked === true })}
              />
              {t('Also the branches of my open pull requests')}
            </label>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            {list.length > 1 && (
              <Dropdown
                label={t('Repository')}
                value={chosenRepo}
                onChange={setRepo}
                options={list.map((entry) => ({ value: entry.repo, label: entry.repo }))}
              />
            )}
            <Input
              className="w-56"
              value={branch}
              maxLength={250}
              placeholder={t('Another branch, such as release')}
              aria-label={t('Another branch to watch')}
              disabled={full}
              onChange={(event) => setBranch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return
                event.preventDefault()
                addBranch()
              }}
            />
            <Button variant="outline" size="sm" type="button" disabled={full || !branch.trim()} onClick={addBranch}>
              {t('Add branch')}
            </Button>
          </div>
          <span className="muted text-muted-foreground small text-caption">
            {t(
              'Ramu reads CI every few minutes, less often while nothing changes. Runs that finished before you save never start a run, and a run no runner picked up is not a failure.',
            )}
          </span>
        </>
      )}
      {status && (
        <p
          className={`m-0 small text-caption ${status.state === 'watching' ? 'text-muted-foreground' : 'text-bad'}`}
          role="status"
        >
          {checkStatusLine(status)}
        </p>
      )}
    </div>
  )
}
