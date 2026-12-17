import { Check, CheckCheck, MoreHorizontal, Plus, Sparkles } from '@/icons'
import { conflictGroup, type ConflictChoice } from '@ramu/shared/conflicts'
import type { GitStatusEntry } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Menu } from '../../Menu'
import { t } from '../../i18n'
import { useWorkspace } from '../../workspace/workspace'
import { FILE_ROW, FileRowLabel } from '../FileRow'
import { CHANGE_ROW, ICON_BUTTON } from './classes'
import { ChangeGroupHeader } from './parts'

/** The three sides, in the words editors use, for a file or for every conflicted file. */
export const CHOICE_LABEL: Record<ConflictChoice, string> = {
  current: 'Accept current',
  incoming: 'Accept incoming',
  both: 'Accept both',
}

const ALL_LABEL: Record<ConflictChoice, string> = {
  current: 'Accept current in all files',
  incoming: 'Accept incoming in all files',
  both: 'Accept both in all files',
}

/**
 * The Conflicts group, drawn like the other file groups (a foldable heading with its count and icon actions): a conflicted file opens in the conflict view, where each
 * conflict gets a side. A file or every file can take one side at once or go to an agent. A file with no markers left
 * (edited by hand or by an agent) shows a check and is one click from staged, alone or with the others.
 */
export function ConflictList({
  taskId,
  repoId,
  conflicts,
  open,
  canResolveWithAi,
  busy,
  resolving,
  onToggle,
  onResolveWithAi,
  onChoose,
  onMarkResolved,
}: {
  taskId: string
  repoId: string
  conflicts: GitStatusEntry[]
  open: boolean
  /** Hidden while a merge or rebase is running, where the banner offers it instead. */
  canResolveWithAi: boolean
  busy: boolean
  resolving: boolean
  onToggle: () => void
  /** All files, or only the given ones. */
  onResolveWithAi: (paths?: string[]) => void
  /** One side for one file, or for every conflicted file when `path` is null. */
  onChoose: (path: string | null, choice: ConflictChoice) => void
  /** Stages files, marking them resolved. */
  onMarkResolved: (paths: string[]) => void
}) {
  const ws = useWorkspace()
  const choices = (path: string | null) =>
    (['current', 'incoming', 'both'] as const).map((choice) => ({
      key: choice,
      label: t((path ? CHOICE_LABEL : ALL_LABEL)[choice]),
      disabled: busy,
      onSelect: () => onChoose(path, choice),
    }))
  const resolved = conflicts.filter((entry) => entry.resolved)
  const group = conflictGroup(conflicts.length, resolved.length)
  return (
    <>
      <ChangeGroupHeader
        label={t('Conflicts')}
        open={open}
        count={conflicts.length}
        tone={group.needsYou ? 'need' : 'plain'}
        actionLabel={t('Stage resolved ({0})', { '0': resolved.length })}
        actionIcon={<Plus size={13} />}
        busy={busy}
        showAction={group.stageResolved}
        onToggle={onToggle}
        onAction={() => onMarkResolved(resolved.map((entry) => entry.path))}
      >
        {canResolveWithAi && group.resolveAll && (
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON_BUTTON}
            disabled={busy || resolving}
            aria-label={resolving ? t('Starting…') : t('Ask the agent to resolve')}
            onClick={() => onResolveWithAi()}
          >
            <Sparkles size={13} />
          </Button>
        )}
        {group.resolveAll && (
          <Menu
            label={t('Accept a side in every conflicted file')}
            icon={<CheckCheck size={13} />}
            className={ICON_BUTTON}
            align="end"
            disabled={busy}
            items={choices(null)}
          />
        )}
      </ChangeGroupHeader>
      {open &&
        conflicts.map((e) => {
          const slash = e.path.lastIndexOf('/')
          return (
            <div key={e.path} className={`${CHANGE_ROW} ${FILE_ROW} pl-2 pr-1`}>
              <Button
                variant="tree"
                className="change-name h-full min-h-0 py-0 items-center w-auto flex-1 min-w-0 gap-1.5 px-0 [&:hover:not(:disabled)]:bg-transparent"
                title={
                  e.resolved
                    ? t('{0}: no conflicts left. Stage it to mark it resolved.', { '0': e.path })
                    : t('Choose a side for each conflict in {0}', { '0': e.path })
                }
                onClick={() =>
                  ws.openView(
                    taskId,
                    e.resolved ? { kind: 'file', repoId, path: e.path } : { kind: 'conflict', repoId, path: e.path },
                  )
                }
              >
                <FileRowLabel
                  gutter={false}
                  path={e.path}
                  name={e.path.slice(slash + 1)}
                  dir={slash > 0 ? e.path.slice(0, slash) : undefined}
                />
              </Button>
              <span className="change-actions hidden items-center gap-0.5 flex-none">
                {!e.resolved && (
                  <Menu
                    label={t('Resolve {0}', { '0': e.path })}
                    icon={<MoreHorizontal size={13} />}
                    align="end"
                    disabled={busy}
                    items={[
                      ...choices(e.path),
                      { key: 'sep', separator: true },
                      {
                        key: 'ai',
                        label: t('Resolve this file with AI'),
                        disabled: busy || resolving,
                        onSelect: () => onResolveWithAi([e.path]),
                      },
                      {
                        key: 'edit',
                        label: t('Edit in the editor'),
                        onSelect: () => ws.openView(taskId, { kind: 'file', repoId, path: e.path }),
                      },
                    ]}
                  />
                )}
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className={ICON_BUTTON}
                  disabled={busy}
                  aria-label={t('Mark {0} resolved', { '0': e.path })}
                  title={e.resolved ? t('Stage as resolved') : t('Mark resolved after editing it yourself')}
                  onClick={() => onMarkResolved([e.path])}
                >
                  <Plus size={13} />
                </Button>
              </span>
              {e.resolved ? (
                <span className="letter flex w-3.5 flex-none justify-center text-ok" title={t('No conflicts left')}>
                  <Check size={13} aria-label={t('No conflicts left')} />
                </span>
              ) : (
                <span
                  className="letter w-3.5 flex-none text-center font-mono text-caption tabular-nums text-need"
                  title={t('Has conflicts')}
                >
                  !
                </span>
              )}
            </div>
          )
        })}
    </>
  )
}
