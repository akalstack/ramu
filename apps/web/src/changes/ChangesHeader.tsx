import type { ReactNode } from 'react'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { Combobox } from '@/components/combobox'
import { MiddleCut } from '@/components/middle-cut'
import { ArrowRight, ChevronDown, GitBranch, MoreHorizontal, Search } from '@/icons'
import { formatCount, t, useLanguage } from '../i18n'
import { Menu, type MenuEntry } from '../Menu'
import { useDiffLayout, useDiffOptions, type DiffOptions } from '../git/diffLayout'
import type { ChangesScope } from './changesChoice'
import { COMPARE_ROW_PX, headerFolds } from './headerLayout'

export interface ScopeChoice {
  id: ChangesScope
  label: string
  counts?: { added: number; removed: number } | null
}

const CHIP =
  'ghost inline-flex h-7 min-w-0 items-center gap-1.5 rounded-(--radius-s) border-transparent bg-fill px-2.5 text-control text-foreground hover:bg-fill-hover aria-expanded:bg-fill-hover'
/** A control that is only its text until pointed at: the row has one filled control, what is compared. */
const QUIET_CHIP =
  'ghost inline-flex h-7 min-w-0 shrink items-center gap-1.5 rounded-(--radius-s) border-transparent bg-transparent px-2 text-control text-foreground hover:bg-hover aria-expanded:bg-hover'
const ICON =
  'ghost size-7 flex-none justify-center rounded-(--radius-s) border-transparent bg-transparent p-0 text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover aria-pressed:bg-hover aria-pressed:text-foreground'

function Counts({ value }: { value?: { added: number; removed: number } | null }) {
  if (!value || (!value.added && !value.removed)) return null
  return (
    <span
      className="inline-flex gap-1 tabular-nums"
      aria-label={t('{0} lines added, {1} lines removed', { '0': value.added, '1': value.removed })}
    >
      {value.added > 0 && <span className="text-ok">+{formatCount(value.added)}</span>}
      {value.removed > 0 && <span className="text-bad">−{formatCount(value.removed)}</span>}
    </span>
  )
}

/**
 * What stands over the diff in the Changes tab: which changes, against what, and what Git can do with them. One row, or
 * two in a narrow pane while branches are compared.
 */
export function ChangesHeader({
  repoPicker,
  project,
  scope,
  scopes,
  onScope,
  branch,
  head,
  onSwitchBranch,
  base,
  bases,
  onBase,
  more,
  git,
  action,
  onSearch,
  onRefresh,
  inlineOnly,
  width,
}: {
  repoPicker?: ReactNode
  /** The project a chat looks at, while no picker says it. */
  project?: string | null
  scope: ChangesScope
  scopes: ScopeChoice[]
  onScope: (scope: ChangesScope) => void
  branch: string | null
  /** The commit checked out, which stands for the branch while there is none. */
  head: string | null
  /** Opens the branch picker; none while the branch can't be switched. */
  onSwitchBranch?: () => void
  /** What the Branch scope compares with; null while none is known. */
  base: string | null
  bases: string[]
  onBase: (base: string) => void
  /** Entries of the "…" menu, after how the diff reads. */
  more: MenuEntry[]
  git: MenuEntry[]
  /** The next step for the branch, before the Git menu. */
  action?: ReactNode
  onSearch: () => void
  onRefresh: () => void
  /** The diff has no room for two columns. */
  inlineOnly: boolean
  /** The pane's width, which decides what folds away. */
  width: number
}) {
  useLanguage()
  const [split, setSplit] = useDiffLayout()
  const [options, setOptions] = useDiffOptions()
  const current = scopes.find((entry) => entry.id === scope)
  const comparing = scope === 'branch'
  // A detached HEAD is on no branch, so it goes by its commit.
  const left = branch ?? (head ? t('Detached at {0}', { '0': head.slice(0, 7) }) : t('No branch'))
  // The other choices in the row take their room before anything else is left out of it.
  const beside = (repoPicker ? 110 : 0) + (project ? 110 : 0)
  const twoRows = comparing && width - beside < COMPARE_ROW_PX
  const folds = headerFolds(twoRows || comparing ? width : width - beside)
  const option = (key: keyof DiffOptions, label: string): MenuEntry => ({
    key,
    label,
    checked: options[key],
    onSelect: () => setOptions({ ...options, [key]: !options[key] }),
  })
  return (
    <div className="changes-header flex min-h-10 flex-none flex-wrap items-center gap-1 px-2 py-1.5 text-control">
      {repoPicker}
      {project && (
        <span className="min-w-0 max-w-40 truncate px-1 text-muted-foreground" title={project}>
          {project}
        </span>
      )}
      <Menu
        label={t('Changes shown')}
        className={CHIP}
        icon={
          <>
            <span className="min-w-0 truncate">{current?.label}</span>
            <ChevronDown size={13} className="text-muted-foreground" />
          </>
        }
        items={scopes.map((entry) => ({
          key: entry.id,
          selected: entry.id === scope,
          label: (
            <span className="flex w-full items-center gap-3">
              {entry.label}
              <span className="ml-auto">
                <Counts value={entry.counts} />
              </span>
            </span>
          ),
          onSelect: () => onScope(entry.id),
        }))}
      />
      {comparing && (
        <span
          // Takes a line of its own before either name would be cut to nothing. A long name gives way first, so a short
          // one beside it stays whole.
          className="changes-compare inline-grid h-7 max-w-max min-w-0 flex-[1_1_13rem] grid-cols-[minmax(0,max-content)_auto_minmax(0,max-content)] items-center rounded-(--radius-s) bg-fill"
          role="group"
          aria-label={t('Branches compared')}
        >
          <Button
            variant="ghost"
            className="ghost h-7 min-w-0 rounded-(--radius-s) border-transparent bg-transparent px-2.5 text-control text-foreground hover:bg-fill-hover data-disabled:opacity-100"
            aria-label={`${t('Switch branch')} · ${left}`}
            title={`${t('Switch branch')} · ${left}`}
            disabled={!onSwitchBranch}
            onClick={onSwitchBranch}
          >
            <MiddleCut text={left} />
          </Button>
          <ArrowRight size={13} className="mx-0.5 flex-none text-muted-foreground" aria-hidden="true" />
          <Combobox
            bare
            label={t('Compare with')}
            className="ghost h-7 gap-1.5 rounded-(--radius-s) border-transparent bg-fill px-2.5 text-control text-foreground hover:bg-fill-hover aria-expanded:bg-fill-hover"
            value={base ?? ''}
            placeholder={t('Choose a branch')}
            searchPlaceholder={t('Search branches…')}
            emptyText={t('No matching branches')}
            options={bases.map((name) => ({
              value: name,
              label: name,
              icon: <GitBranch size={13} className="text-muted-foreground" />,
            }))}
            // The trigger is one of two names beside each other, so the row says what they are.
            icon={<></>}
            onChange={onBase}
          />
        </span>
      )}
      <div
        className={cn(
          'flex min-w-0 items-center gap-1',
          // Takes the rest of the row, so only a branch name that has no room there is cut.
          twoRows ? 'basis-full' : comparing ? 'ml-auto' : 'grow basis-40 justify-end',
        )}
      >
        {!folds.search && (
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON}
            aria-label={t('Filter files')}
            title={t('Filter files')}
            onClick={onSearch}
          >
            <Search size={14} />
          </Button>
        )}
        <Menu
          label={t('More actions')}
          icon={<MoreHorizontal size={14} />}
          className={ICON}
          align="end"
          items={[
            {
              key: 'split',
              label: t('Split'),
              title: inlineOnly ? t('Split needs a wider pane') : undefined,
              checked: split && !inlineOnly,
              disabled: inlineOnly,
              onSelect: () => setSplit(!split),
            },
            option('wordWrap', t('Wrap long lines')),
            option('collapseUnchanged', t('Collapse unchanged lines')),
            option('hideWhitespace', t('Hide whitespace changes')),
            { key: 'view-sep', separator: true },
            ...(folds.search ? [{ key: 'search', label: t('Filter files'), onSelect: onSearch }] : []),
            { key: 'refresh', label: t('Refresh'), onSelect: onRefresh },
            ...more,
          ]}
        />
        {action}
        <Menu
          label={branch ? `${t('Git')} · ${branch}` : t('Git')}
          className={`${QUIET_CHIP} shrink-[99]`}
          align="end"
          icon={
            <>
              <GitBranch size={13} className="flex-none" />
              {!folds.gitWord && t('Git')}
              {branch && !comparing && !folds.branch && (
                <span className="min-w-0 truncate text-muted-foreground">{branch}</span>
              )}
              <ChevronDown size={13} className="flex-none text-muted-foreground" />
            </>
          }
          items={git}
        />
      </div>
    </div>
  )
}
