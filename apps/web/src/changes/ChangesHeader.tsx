import type { ReactNode } from 'react'
import { Button } from '@/components/desktop-button'
import {
  ChevronDown,
  ChevronsDownUp,
  Columns2,
  FolderTree,
  GitBranch,
  MoreHorizontal,
  RefreshCw,
  Rows2,
  Search,
  WrapText,
} from '@/icons'
import { formatLocale, t, useLanguage } from '../i18n'
import { Menu, type MenuEntry } from '../Menu'
import { useDiffLayout, useDiffOptions } from '../git/diffLayout'

export type ChangesScope = 'uncommitted' | 'branch' | 'turn' | 'commits'

export interface ScopeChoice {
  id: ChangesScope
  label: string
  counts?: { added: number; removed: number } | null
}

const CHIP =
  'ghost inline-flex h-7 min-w-0 items-center gap-1.5 rounded-(--radius-s) border-transparent bg-fill px-2.5 text-control text-foreground hover:bg-fill-hover aria-expanded:bg-fill-hover'
const ICON =
  'ghost size-7 flex-none justify-center rounded-(--radius-s) border-transparent bg-transparent p-0 text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover aria-pressed:bg-hover aria-pressed:text-foreground'

function Counts({ value }: { value?: { added: number; removed: number } | null }) {
  if (!value || (!value.added && !value.removed)) return null
  return (
    <span
      className="inline-flex gap-1 tabular-nums"
      aria-label={t('{0} lines added, {1} lines removed', { '0': value.added, '1': value.removed })}
    >
      <span className="text-ok">+{value.added.toLocaleString(formatLocale())}</span>
      <span className="text-bad">−{value.removed.toLocaleString(formatLocale())}</span>
    </span>
  )
}

/** The bar over the Changes tab: which changes, against what, how they read, and what Git can do with them. */
export function ChangesHeader({
  repoPicker,
  contextLabel,
  scope,
  scopes,
  onScope,
  branch,
  base,
  bases,
  onBase,
  more,
  git,
  filesShown,
  onToggleFiles,
  onSearch,
  onRefresh,
  inlineOnly,
  compact = false,
}: {
  repoPicker?: ReactNode
  /** Project and branch shown beside the Git menu when inspecting another checkout from a chat. */
  contextLabel?: string
  scope: ChangesScope
  scopes: ScopeChoice[]
  onScope: (scope: ChangesScope) => void
  branch: string | null
  /** What the Branch scope compares with. */
  base: string | null
  bases: string[]
  onBase: (base: string) => void
  /** Entries of the "…" menu. */
  more: MenuEntry[]
  git: MenuEntry[]
  filesShown: boolean
  onToggleFiles: () => void
  onSearch: () => void
  onRefresh: () => void
  /** The diff has no room for two columns. */
  inlineOnly: boolean
  /** Too narrow for every action: search, refresh and the view options move into the "…" menu. */
  compact?: boolean
}) {
  useLanguage()
  const [split, setSplit] = useDiffLayout()
  const [options, setOptions] = useDiffOptions()
  const current = scopes.find((entry) => entry.id === scope)
  const toggle = (label: string, pressed: boolean, icon: ReactNode, run: () => void) => (
    <Button
      variant="ghost"
      size="icon-xs"
      className={ICON}
      aria-pressed={pressed}
      aria-label={label}
      title={label}
      onClick={run}
    >
      {icon}
    </Button>
  )
  return (
    <div className="changes-header flex flex-none flex-nowrap items-center gap-1.5 overflow-hidden px-2 py-1.5 [border-bottom:1px_solid_var(--line)]">
      {repoPicker}
      <Menu
        label={t('Changes shown')}
        className={CHIP}
        icon={
          <>
            {current?.label}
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
          className={`${CHIP} max-w-[min(100%,320px)]`}
          icon={
            <>
              <span className="min-w-0 truncate">{branch}</span>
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
      <div className="flex flex-none items-center gap-0.5" role="group" aria-label={t('View options')}>
        {!compact && (
          <>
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
            <Button
              variant="ghost"
              size="icon-xs"
              className={ICON}
              aria-label={t('Refresh')}
              title={t('Refresh')}
              onClick={onRefresh}
            >
              <RefreshCw size={14} />
            </Button>
            {toggle(t('Wrap long lines'), options.wordWrap, <WrapText size={14} />, () =>
              setOptions({ ...options, wordWrap: !options.wordWrap }),
            )}
            {toggle(t('Collapse unchanged lines'), options.collapseUnchanged, <ChevronsDownUp size={14} />, () =>
              setOptions({ ...options, collapseUnchanged: !options.collapseUnchanged }),
            )}
            <Button
              variant="ghost"
              size="icon-xs"
              className={ICON}
              aria-pressed={split && !inlineOnly}
              disabled={inlineOnly}
              aria-label={t('Split')}
              title={inlineOnly ? t('Split needs a wider pane') : t('Split')}
              onClick={() => setSplit(!split)}
            >
              {split && !inlineOnly ? <Columns2 size={14} /> : <Rows2 size={14} />}
            </Button>
          </>
        )}
        <Menu
          label={t('More Git actions')}
          icon={<MoreHorizontal size={14} />}
          className={ICON}
          align="end"
          items={[
            {
              key: 'whitespace',
              label: options.hideWhitespace ? t('Show whitespace changes') : t('Hide whitespace changes'),
              onSelect: () => setOptions({ ...options, hideWhitespace: !options.hideWhitespace }),
            },
            ...(compact
              ? [
                  { key: 'search', label: t('Filter files'), onSelect: onSearch },
                  { key: 'refresh', label: t('Refresh'), onSelect: onRefresh },
                  {
                    key: 'wrap',
                    label: t('Wrap long lines'),
                    selected: options.wordWrap,
                    onSelect: () => setOptions({ ...options, wordWrap: !options.wordWrap }),
                  },
                  {
                    key: 'collapse',
                    label: t('Collapse unchanged lines'),
                    selected: options.collapseUnchanged,
                    onSelect: () => setOptions({ ...options, collapseUnchanged: !options.collapseUnchanged }),
                  },
                  {
                    key: 'split',
                    label: t('Split'),
                    selected: split && !inlineOnly,
                    disabled: inlineOnly,
                    onSelect: () => setSplit(!split),
                  },
                ]
              : []),
            ...more,
          ]}
        />
      </div>
      {contextLabel && (
        <span className="min-w-0 max-w-[200px] truncate px-1 text-caption text-muted-foreground" title={contextLabel}>
          {contextLabel}
        </span>
      )}
      <Menu
        label={t('Git')}
        className={CHIP}
        align="end"
        icon={
          <>
            <GitBranch size={13} />
            {!compact && t('Git')}
            <ChevronDown size={13} className="text-muted-foreground" />
          </>
        }
        items={git}
      />
      {toggle(
        filesShown ? t('Hide file list') : t('Show file list'),
        filesShown,
        <FolderTree size={14} />,
        onToggleFiles,
      )}
    </div>
  )
}
