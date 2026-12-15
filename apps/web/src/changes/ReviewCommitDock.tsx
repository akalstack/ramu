import { useEffect, useState } from 'react'
import { Input } from '@/components/desktop-input'
import { ChevronDown, LoaderCircle, Sparkles } from '@/icons'
import type { CommitAction, GitStatus, RepositoryBinding } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { CHIP_CLASS } from '@/components/button-classes'
import { SEGMENT_ITEM_CLASS } from '@/components/choice-group'
import { Checkbox } from '@/components/desktop-checkbox'
import { Kbd } from '@/components/ui/kbd'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { formatKeys } from '../commands'
import { t, useLanguage } from '../i18n'
import { Dropdown } from '../Menu'
import { notifyError } from '../chat/Notifications'
import { errorText } from '../lib/errors'
import { useViewOnly } from '../composer/useViewOnly'
import { useCommitChoices } from '../git/CommitDialog'
import { runCommitPlan } from '../git/commitShortcut'
import { useAnyGitBusy } from '../git/gitBusy'
import { useGitChanges } from '../git/useGitChangeCount'
import { LETTER } from '../sidebar/scm/constants'
import { commitActionLabel } from '../sidebar/scm/helpers'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'
import { DROPDOWN_CHIP_CLASS } from './styles'

const ACTIONS: CommitAction[] = ['commit', 'push', 'sync']

/**
 * Commit from where the changes are read: the Commit dialog's choices (files, message, action, branch, pull request)
 * docked under Review changes, for the reviewed thread's checkout. Hidden while there is nothing to commit, and for
 * view-only devices.
 */
export function ReviewCommitDock({ taskId, repoIds }: { taskId: string; repoIds: string[] }) {
  useLanguage()
  const ws = useWorkspace()
  const viewOnly = useViewOnly()
  // A review read beside a chat belongs to a thread this window may never have opened, so its checkout is not read yet.
  const unread = !ws.bindings[taskId]
  const refreshBindings = ws.refreshBindings
  useEffect(() => {
    if (unread) void refreshBindings(taskId).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once per thread; the function is not stable
  }, [unread, taskId])
  const bindings = (ws.bindings[taskId] ?? []).filter(
    (binding) => binding.setupState === 'ready' && !binding.folderOnly && repoIds.includes(binding.repoId),
  )
  const { statuses } = useGitChanges(taskId, bindings)
  const changed = statuses.filter(({ status }) => status.entries.length > 0)
  const [picked, setPicked] = useState<string | null>(null)
  const target = changed.find(({ repoId }) => repoId === picked) ?? changed[0]
  const binding = bindings.find((entry) => entry.repoId === target?.repoId)
  const busy = useAnyGitBusy(
    taskId,
    bindings.map((entry) => entry.repoId),
  )
  if (viewOnly || !target || !binding) return null
  return (
    <CommitDockForm
      key={`${taskId}:${binding.repoId}`}
      taskId={taskId}
      binding={binding}
      status={target.status}
      busy={busy}
      repositories={
        changed.length > 1
          ? changed.map(({ repoId }) => ({
              value: repoId,
              label: bindings.find((entry) => entry.repoId === repoId)?.repoName ?? repoId,
            }))
          : null
      }
      onPickRepository={setPicked}
    />
  )
}

function CommitDockForm({
  taskId,
  binding,
  status,
  busy,
  repositories,
  onPickRepository,
}: {
  taskId: string
  binding: RepositoryBinding
  status: GitStatus
  busy: boolean
  repositories: { value: string; label: string }[] | null
  onPickRepository: (repoId: string) => void
}) {
  const ws = useWorkspace()
  const { invoke } = useHost()
  const choices = useCommitChoices({
    taskId,
    repoId: binding.repoId,
    repoName: binding.repoName,
    status,
    action: 'commit',
    message: '',
  })
  const {
    entries,
    shown,
    selected,
    hasStaged,
    staged,
    scope,
    chooseScope,
    isTicked,
    toggle,
    tickAll,
    others,
    message,
    setMessage,
    canPublish,
    canPr,
    openPr,
    setOpenPr,
    publishing,
    chosenAction,
    chooseAction,
    branchInfo,
    newBranch,
    setNewBranch,
    branchName,
    setBranchName,
    ownName,
    setOwnName,
    error,
    onDefault,
    wantsBranch,
    needsName,
    plan,
    submitLabel,
    blockedReason,
  } = choices
  const blocked = busy || !selected.length || !branchInfo || needsName
  const submit = () => {
    if (blocked) return
    const chosen = plan()
    if (!chosen) return
    setMessage('')
    void runCommitPlan(ws, taskId, binding, status, chosen, invoke).catch((reason: unknown) =>
      notifyError(errorText(reason), commitActionLabel(chosen.action)),
    )
  }
  const onKeys = (event: React.KeyboardEvent) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault()
      submit()
    }
  }
  const checkbox = 'size-3.5'
  return (
    <div
      className="review-commit-dock flex flex-none flex-col gap-2 p-[10px_16px_12px] [border-top:1px_solid_var(--line)]"
      role="region"
      aria-label={t('Commit')}
      onKeyDown={onKeys}
    >
      <div className="flex h-8 items-center gap-2 rounded-(--radius-m) pl-2.5 pr-1 shadow-[inset_0_0_0_1px_var(--line-2)] focus-within:shadow-[inset_0_0_0_1px_var(--text-3)]">
        <Sparkles size={14} className="flex-none text-muted-foreground" />
        <Input
          size="inline"
          className="h-7 min-w-0 flex-1 border-0 bg-transparent! px-0 shadow-none!"
          maxLength={100000}
          value={message}
          placeholder={t('Message (leave empty for AI to write one)')}
          aria-label={t('Commit message')}
          onChange={(event) => setMessage(event.target.value)}
        />
        {repositories && (
          <Dropdown
            label={t('Repository')}
            className={DROPDOWN_CHIP_CLASS}
            value={binding.repoId}
            options={repositories}
            onChange={onPickRepository}
          />
        )}
        <Popover>
          <PopoverTrigger
            render={
              <Button
                variant="ghost"
                size="xs"
                className={`${CHIP_CLASS} text-foreground`}
                aria-label={t('Files to commit')}
              />
            }
          >
            <Checkbox
              className={checkbox}
              checked={!!shown.length && selected.length === shown.length}
              indeterminate={selected.length > 0 && selected.length < shown.length}
              tabIndex={-1}
              aria-hidden
            />
            {t('{0} of {1} files', { '0': selected.length, '1': entries.length })}
            <ChevronDown size={12} className="text-muted-foreground" />
          </PopoverTrigger>
          <PopoverContent
            side="top"
            align="end"
            sideOffset={8}
            className="w-[360px] max-w-[calc(100vw-24px)] gap-1 rounded-(--radius-m) bg-card p-1 text-control text-foreground shadow-(--shadow-float) ring-0"
          >
            <div className="flex items-center gap-2 p-[4px_8px]">
              <label className="flex cursor-pointer items-center gap-2">
                <Checkbox
                  aria-label={t('Select all')}
                  disabled={!shown.length}
                  indeterminate={selected.length > 0 && selected.length < shown.length}
                  checked={!!shown.length && selected.length === shown.length}
                  onCheckedChange={(checked) => tickAll(checked === true)}
                />
                <span className="text-caption font-medium text-muted-foreground">{t('Select all')}</span>
              </label>
              <span className="flex-1" />
              {hasStaged && (
                <div
                  role="group"
                  aria-label={t('Files to commit')}
                  className="inline-flex rounded-(--radius-s) bg-hover p-0.5"
                >
                  {(['staged', 'all'] as const).map((value) => (
                    <Button
                      key={value}
                      variant="ghost"
                      size="xs"
                      className={SEGMENT_ITEM_CLASS}
                      aria-pressed={scope === value}
                      onClick={() => chooseScope(value)}
                    >
                      {value === 'staged'
                        ? t('Staged · {0}', { '0': staged })
                        : t('All · {0}', { '0': entries.length })}
                    </Button>
                  ))}
                </div>
              )}
            </div>
            <ul className="m-0 max-h-[280px] list-none overflow-auto p-0" aria-label={t('Files to commit')}>
              {shown.map((entry) => {
                const slash = entry.path.lastIndexOf('/')
                return (
                  <li key={entry.path}>
                    <label className="flex h-7 cursor-pointer items-center gap-2 rounded-(--radius-s) px-2 hover:bg-hover">
                      <Checkbox checked={isTicked(entry.path)} onCheckedChange={() => toggle(entry.path)} />
                      <span className="min-w-0 flex-1 truncate" title={entry.path}>
                        {entry.path.slice(slash + 1)}
                        {slash > 0 && (
                          <span className="ml-1.5 text-caption text-muted-foreground">
                            {entry.path.slice(0, slash)}
                          </span>
                        )}
                      </span>
                      {others.has(entry.path) && (
                        <span className="flex-none text-caption text-muted-foreground">{t('Another thread')}</span>
                      )}
                      <span className="flex-none text-caption font-semibold text-muted-foreground">
                        {LETTER[entry.unstaged ?? entry.staged ?? ''] ?? ''}
                      </span>
                    </label>
                  </li>
                )
              })}
            </ul>
          </PopoverContent>
        </Popover>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2 whitespace-nowrap">
        <div
          role="group"
          aria-label={t('After committing')}
          className="inline-flex rounded-(--radius-s) bg-hover p-0.5"
        >
          {ACTIONS.map((value) => (
            <Button
              key={value}
              variant="ghost"
              size="xs"
              className={`${SEGMENT_ITEM_CLASS} h-[22px] min-h-[22px] px-2 text-caption`}
              aria-pressed={chosenAction === value}
              disabled={value !== 'commit' && !canPublish}
              title={value !== 'commit' && !canPublish ? t('This repository has no branch with a remote.') : undefined}
              onClick={() => chooseAction(value)}
            >
              {commitActionLabel(value)}
            </Button>
          ))}
        </div>
        {(onDefault ? publishing : true) && (
          <label className={`${CHIP_CLASS} cursor-pointer`}>
            <Checkbox
              className={checkbox}
              checked={newBranch || (openPr && onDefault)}
              disabled={openPr && onDefault}
              onCheckedChange={(value) => setNewBranch(!!value)}
            />
            {onDefault ? t('New branch (you are on {0})', { '0': branchInfo!.branch }) : t('Commit on a new branch')}
          </label>
        )}
        {(canPr || openPr) && (
          <label className={`${CHIP_CLASS} cursor-pointer`}>
            <Checkbox className={checkbox} checked={openPr} onCheckedChange={(value) => setOpenPr(!!value)} />
            {t('Create a pull request after pushing')}
          </label>
        )}
        <span className="flex-1" />
        <Button
          variant="default"
          className="whitespace-nowrap"
          disabled={blocked}
          title={blockedReason ?? formatKeys('mod+enter')}
          onClick={submit}
        >
          {(busy || !branchInfo) && <LoaderCircle size={13} className="animate-spin" />}
          {submitLabel}
          <Kbd>{formatKeys('mod+enter')}</Kbd>
        </Button>
      </div>
      {wantsBranch && (
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-caption font-medium text-muted-foreground">{t('Branch name')}</span>
          <div role="group" aria-label={t('Branch name')} className="inline-flex rounded-(--radius-s) bg-hover p-0.5">
            <Button
              variant="ghost"
              size="xs"
              className={`${SEGMENT_ITEM_CLASS} h-[22px] min-h-[22px] px-2 text-caption`}
              aria-pressed={!ownName}
              onClick={() => setOwnName(false)}
            >
              <Sparkles size={12} />
              {t('AI')}
            </Button>
            <Button
              variant="ghost"
              size="xs"
              className={`${SEGMENT_ITEM_CLASS} h-[22px] min-h-[22px] px-2 text-caption`}
              aria-pressed={ownName}
              onClick={() => setOwnName(true)}
            >
              {t('Write my own')}
            </Button>
          </div>
          {ownName ? (
            <Input
              autoFocus
              size="sm"
              className="max-w-[280px]"
              value={branchName}
              maxLength={200}
              placeholder={t('feature/my-change')}
              aria-label={t('Branch name')}
              onChange={(event) => setBranchName(event.target.value)}
            />
          ) : (
            <span className="min-w-0 truncate text-caption text-muted-foreground">
              {t('Named from your changes when you commit. Staged and unstaged files are kept.')}
            </span>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="m-0 text-caption text-bad">
          {error}
        </p>
      )}
    </div>
  )
}
