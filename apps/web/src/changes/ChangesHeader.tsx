import type { ReactNode } from 'react'
import { Button } from '@/components/desktop-button'
import { ChevronDown, GitBranch, MoreHorizontal, Search } from '@/icons'
import { formatCount, t, useLanguage } from '../i18n'
import { Menu, type MenuEntry } from '../Menu'
import { useDiffLayout, useDiffOptions, type DiffOptions } from '../git/diffLayout'
import type { ChangesScope } from './changesChoice'
import { headerFolds } from './headerLayout'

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

/** The one row over the diff in the Changes tab: which changes, against what, and what Git can do with them. */
export function ChangesHeader({
  repoPicker,
  project,
  scope,
  scopes,
  onScope,
  branch,
  base,
  bases,
  onBase,
  more,
  git,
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
  /** What the Branch scope compares with. */
  base: string | null
  bases: string[]
  onBase: (base: string) => void
  /** Entries of the "…" menu, after how the diff reads. */
  more: MenuEntry[]
  git: MenuEntry[]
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
  // The other choices in the row take their room before anything else is left out of it.
  const folds = headerFolds(
    width - (repoPicker ? 110 : 0) - (project ? 110 : 0) - (scope === 'branch' && base ? 110 : 0),
  )
  const option = (key: keyof DiffOptions, label: string): MenuEntry => ({
    key,
    label,
    checked: options[key],
    onSelect: () => setOptions({ ...options, [key]: !options[key] }),
  })
  return (
    <div className="changes-header flex h-10 flex-none items-center gap-1 px-2 text-control">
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
            <Counts value={current?.counts} />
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
      {scope === 'branch' && base && (
        <Menu
          label={t('Compare with')}
          className={`${QUIET_CHIP} shrink-0! max-w-[30%]`}
          icon={
            <>
              <span className="text-muted-foreground" aria-hidden="true">
                →
              </span>
              <span className="min-w-0 truncate">{base}</span>
              <ChevronDown size={13} className="flex-none text-muted-foreground" />
            </>
          }
          items={bases.map((name) => ({
            key: name,
            label: name,
            selected: name === base,
            onSelect: () => onBase(name),
          }))}
        />
      )}
      <span className="min-w-0 flex-1" />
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
      <Menu
        label={branch ? `${t('Git')} · ${branch}` : t('Git')}
        className={`${QUIET_CHIP} max-w-[45%] shrink-[99]`}
        align="end"
        icon={
          <>
            <GitBranch size={13} className="flex-none" />
            {!folds.gitWord && t('Git')}
            {branch && !folds.branch && <span className="min-w-0 truncate text-muted-foreground">{branch}</span>}
            <ChevronDown size={13} className="flex-none text-muted-foreground" />
          </>
        }
        items={git}
      />
    </div>
  )
}
