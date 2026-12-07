import { useEffect, useState, type ReactNode } from 'react'
import { AskThemeThread } from './AskThemeThread'
import {
  Check,
  ClipboardPaste,
  Copy,
  Download,
  FileUp,
  MoreHorizontal,
  Pencil,
  Plus,
  Puzzle,
  Trash2,
  Sparkles,
  Upload,
} from '@/icons'
import { cn } from 'cn'
import { DEFAULT_THEME, type RamuTheme } from '@ramu/shared/theme'
import { pluginThemeId } from '@ramu/shared/plugins'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import { useResolvedAppearance } from '../appearance'
import { t } from '../i18n'
import { Dialog, Menu, type MenuEntry } from '../Menu'
import { useStaging } from '../settings/stagedChanges'
import {
  builtInThemes,
  copyOfTheme,
  endTrial,
  removeTheme,
  renameTheme,
  selectTheme,
  startTrial,
  themeById,
} from './themes'
import { usePluginThemes, useSelectedTheme, useThemeLibrary } from './themes'
import { openToolSettings } from '../connectors/openToolSettings'
import { shareTheme } from './ThemeEditor'
import { PublishTheme } from './PublishTheme'

/** The app in miniature, in the current appearance: threads, a message, a reply and the message box with its send button. */
function Thumb({ theme }: { theme: RamuTheme }) {
  const appearance = useResolvedAppearance()
  const c = theme[appearance].colors
  return (
    <div aria-hidden className="flex aspect-[16/10] w-full overflow-hidden" style={{ background: c.window }}>
      <div className="flex w-[27%] flex-none flex-col gap-[7%] p-[6%] pt-[8%]">
        <span className="h-[5%] min-h-1 rounded-full" style={{ background: c.text }} />
        <span className="h-[5%] min-h-1 w-3/4 rounded-full" style={{ background: c.accent }} />
        <span className="h-[5%] min-h-1 w-5/6 rounded-full" style={{ background: c.muted }} />
        <span className="h-[5%] min-h-1 w-2/3 rounded-full" style={{ background: c.muted }} />
      </div>
      <div
        className="mt-[5%] flex min-w-0 flex-1 flex-col gap-[5%] rounded-tl-lg p-[6%]"
        style={{ background: c.canvas }}
      >
        <span className="ml-auto h-[13%] w-[46%] flex-none rounded-md" style={{ background: c.bubble }} />
        <span className="h-1 w-4/5 flex-none rounded-full" style={{ background: c.textBody }} />
        <span className="h-1 w-3/5 flex-none rounded-full" style={{ background: c.muted }} />
        <div
          className="mt-auto flex h-[24%] flex-none items-center justify-end rounded-lg px-[4%]"
          style={{ background: c.raised }}
        >
          <span className="aspect-square h-3/5 rounded-full" style={{ background: c.primary }} />
        </div>
      </div>
    </div>
  )
}

/**
 * One cell of the theme strip. The strip is one grid of every theme, so it fills the row and wraps evenly; a group's
 * name sits over its first tile, and a later group's first tile has a hairline before it.
 */
function StripCell({
  group,
  divider = false,
  wide = false,
  children,
}: {
  group?: string
  divider?: boolean
  /** Two columns, for the note that stands in for an empty group. */
  wide?: boolean
  children: ReactNode
}) {
  return (
    <div
      className={cn(
        'relative flex min-w-0 flex-col gap-1',
        wide && 'col-span-2',
        divider && 'before:absolute before:top-5 before:bottom-7 before:-left-[6.5px] before:w-px before:bg-line',
      )}
    >
      <span className="h-4 truncate text-micro font-medium text-(--text-3)">{group}</span>
      {children}
    </div>
  )
}

function Tile({
  theme,
  selected,
  onSelect,
  actions,
  note,
}: {
  theme: RamuTheme
  selected: boolean
  onSelect: () => void
  actions: MenuEntry[]
  /** Where the theme comes from, under its name. */
  note?: string
}) {
  return (
    <div className="group relative flex w-full min-w-0 flex-col gap-1">
      <Button
        variant="ghost"
        role="radio"
        aria-checked={selected}
        aria-label={theme.name}
        onClick={onSelect}
        className={`relative h-auto w-full overflow-hidden rounded-(--radius-m) bg-transparent p-0 [&:hover:not(:disabled)]:bg-transparent motion-safe:transition-shadow ${
          selected
            ? '[box-shadow:0_0_0_2px_var(--surface),0_0_0_4px_var(--primary)]'
            : '[box-shadow:0_0_0_1px_var(--line)] hover:[box-shadow:0_0_0_1px_var(--line-2)]'
        }`}
      >
        <Thumb theme={theme} />
        {selected && (
          <span className="absolute right-1.5 top-1.5 grid size-[18px] place-items-center rounded-full bg-(--primary) text-primary-foreground">
            <Check size={11} strokeWidth={3} aria-label={t('In use')} />
          </span>
        )}
      </Button>
      <div className={`relative flex items-start ${note ? 'min-h-[22px]' : 'h-[22px]'}`}>
        <span className="flex min-w-0 flex-1 flex-col pt-[3px]">
          <span className="truncate text-caption font-medium" title={theme.name}>
            {theme.name}
          </span>
          {note && (
            <span className="truncate text-micro text-(--text-3)" title={note}>
              {note}
            </span>
          )}
        </span>
        <span className="absolute top-0 right-0 rounded-(--radius-chip) bg-surface opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 has-[[aria-expanded=true]]:opacity-100 motion-safe:transition-opacity [&_button]:size-[22px] [&_button]:rounded-(--radius-chip)">
          <Menu
            label={t('Theme actions for {name}', { name: theme.name })}
            icon={<MoreHorizontal size={14} />}
            items={actions}
            align="end"
          />
        </span>
      </div>
    </div>
  )
}

/**
 * Settings → Appearance → Themes. Every theme the person can use sits in one gallery: Ramu Default and the themes that
 * ship with Ramu, then the ones they kept. Choosing a tile applies it at once; its menu edits, copies, renames, exports
 * or removes it. Editing a built-in theme always works on a copy, so the original stays available.
 */
export function ThemeGallery({
  editing,
  onEdit,
  onImportFile,
  onPaste,
}: {
  /** The editor is open and owns the trial. */
  editing: boolean
  /** Opens the editor on `theme` as a trial; the person keeps or reverts it there. */
  onEdit: (theme: RamuTheme) => void
  onImportFile: () => void
  onPaste: () => void
}) {
  const saved = useThemeLibrary()
  // A theme published from here comes back as its plugin's theme; the gallery keeps the person's own tile for it.
  const pluginEntries = usePluginThemes()
  const published = new Map(
    pluginEntries.flatMap(({ plugin, theme }) =>
      saved.filter((own) => pluginThemeId(plugin, own.id) === theme.id).map((own) => [theme.id, { own, plugin }]),
    ),
  )
  const fromPlugins = pluginEntries.filter(({ theme }) => !published.has(theme.id))
  const publishedAs = (own: RamuTheme) =>
    [...published.values()].find((entry) => entry.own.id === own.id)?.plugin ?? null
  const current = useSelectedTheme()
  const { valueOf, stage } = useStaging()
  const chosen = valueOf('theme', current.id)
  const choose = (id: string) =>
    stage('theme', id, current.id, (next) => {
      selectTheme(next === DEFAULT_THEME.id ? null : next)
      endTrial()
    })
  // A theme kept in the editor is the choice now, so an older pick must not replace it on Save.
  useEffect(() => stage('theme', current.id, current.id, () => {}), [current.id]) // eslint-disable-line react-hooks/exhaustive-deps -- only when the saved theme changes
  // The app shows the pick right away; only Save stores it.
  useEffect(() => {
    if (editing) return
    const picked = chosen === current.id ? undefined : themeById(chosen)
    if (picked) startTrial(picked)
    else endTrial()
  }, [chosen, current.id, editing])
  const [renaming, setRenaming] = useState<RamuTheme | null>(null)
  const [asking, setAsking] = useState(false)
  const [name, setName] = useState('')
  const [removing, setRemoving] = useState<RamuTheme | null>(null)
  const [publishing, setPublishing] = useState<RamuTheme | null>(null)
  const builtIn = [DEFAULT_THEME, ...builtInThemes()]

  const copyActions = (theme: RamuTheme): MenuEntry[] => [
    {
      key: 'duplicate',
      label: (
        <>
          <Copy size={13} />
          {t('Duplicate and edit')}
        </>
      ),
      onSelect: () => onEdit(copyOfTheme(theme, t('{name} copy', { name: theme.name }))),
    },
    {
      key: 'download',
      label: (
        <>
          <Download size={13} />
          {t('Export file')}
        </>
      ),
      onSelect: () => void shareTheme(theme, 'download'),
    },
    {
      key: 'copy-json',
      label: (
        <>
          <ClipboardPaste size={13} />
          {t('Copy JSON')}
        </>
      ),
      onSelect: () => void shareTheme(theme, 'copy'),
    },
  ]
  const builtInActions = (theme: RamuTheme): MenuEntry[] => [
    {
      key: 'customize',
      label: (
        <>
          <Pencil size={13} />
          {t('Customize a copy')}
        </>
      ),
      onSelect: () => onEdit(copyOfTheme(theme, t('{name} (custom)', { name: theme.name }))),
    },
    ...copyActions(theme).slice(1),
  ]
  const yoursActions = (theme: RamuTheme): MenuEntry[] => [
    {
      key: 'edit',
      label: (
        <>
          <Pencil size={13} />
          {t('Edit theme')}
        </>
      ),
      onSelect: () => onEdit(theme),
    },
    {
      key: 'rename',
      label: t('Rename'),
      onSelect: () => {
        setName(theme.name)
        setRenaming(theme)
      },
    },
    ...copyActions(theme),
    {
      key: 'publish',
      label: (
        <>
          <Upload size={13} />
          {t('Publish…')}
        </>
      ),
      onSelect: () => setPublishing(theme),
    },
    { key: 'separator', separator: true },
    {
      key: 'delete',
      danger: true,
      label: (
        <>
          <Trash2 size={13} />
          {t('Delete')}
        </>
      ),
      onSelect: () => setRemoving(theme),
    },
  ]
  const pluginActions = (theme: RamuTheme, pluginId: string): MenuEntry[] => [
    ...builtInActions(theme),
    { key: 'separator', separator: true },
    {
      key: 'plugin',
      label: (
        <>
          <Puzzle size={13} />
          {t('Open plugin')}
        </>
      ),
      onSelect: () => openToolSettings('plugins', pluginId),
    },
  ]

  return (
    <div
      className="mb-3 flex flex-col gap-2.5 border-t border-line pt-3.5"
      role="radiogroup"
      aria-label={t('Color theme')}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="flex min-w-[240px] flex-1 flex-col">
          <strong className="font-medium">{t('Themes')}</strong>
          <span className="text-caption text-(--text-3)">
            {t('Pick one to use it now, on this device only. Nothing is saved until you keep a change.')}
          </span>
        </span>
        <span className="flex flex-none items-center gap-1.5">
          <Button size="sm" variant="outline" onClick={() => setAsking(true)}>
            <Sparkles size={13} />
            {t('Create with AI')}
          </Button>
          <Button size="sm" variant="outline" onClick={() => onEdit(copyOfTheme(current, t('My theme')))}>
            <Plus size={13} />
            {t('New from current')}
          </Button>
          <Button size="sm" variant="outline" onClick={onImportFile}>
            <FileUp size={13} />
            {t('Import')}
          </Button>
          <Button size="sm" variant="ghost" onClick={onPaste}>
            <ClipboardPaste size={13} />
            {t('Paste JSON')}
          </Button>
        </span>
      </div>
      {/* One strip, Built in · From plugins · Yours, split by hairlines; it wraps evenly rather than hiding themes. */}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(80px,1fr))] gap-x-3 gap-y-2 pb-1">
        {builtIn.map((theme, index) => (
          <StripCell key={theme.id} group={index ? undefined : t('Built in')}>
            <Tile
              theme={theme}
              selected={chosen === theme.id}
              onSelect={() => choose(theme.id)}
              actions={builtInActions(theme)}
            />
          </StripCell>
        ))}
        {fromPlugins.map(({ theme, plugin, pluginId }, index) => (
          <StripCell key={theme.id} group={index ? undefined : t('From plugins')} divider={!index}>
            <Tile
              theme={theme}
              selected={chosen === theme.id}
              onSelect={() => choose(theme.id)}
              actions={pluginActions(theme, pluginId)}
              note={t('From the {0} plugin', { '0': plugin })}
            />
          </StripCell>
        ))}
        {saved.length ? (
          saved.map((theme, index) => (
            <StripCell key={theme.id} group={index ? undefined : t('Yours')} divider={!index}>
              <Tile
                theme={theme}
                selected={chosen === theme.id}
                onSelect={() => choose(theme.id)}
                actions={yoursActions(theme)}
                note={(() => {
                  const plugin = publishedAs(theme)
                  return plugin ? t('Published as the {0} plugin', { '0': plugin }) : undefined
                })()}
              />
            </StripCell>
          ))
        ) : (
          <StripCell group={t('Yours')} divider wide>
            <p className="m-0 flex aspect-[32/10] w-full items-center justify-center rounded-(--radius-row) px-3 text-center text-micro leading-[1.3] text-(--text-3) [background-image:repeating-linear-gradient(135deg,transparent_0_6px,var(--hover)_6px_7px)] shadow-[inset_0_0_0_1px_var(--line-2)]">
              {t('Themes you keep, import or make appear here')}
            </p>
          </StripCell>
        )}
      </div>
      {renaming && (
        <Dialog
          title={t('Rename theme')}
          confirmLabel={t('Rename')}
          confirmDisabled={!name.trim()}
          onCancel={() => setRenaming(null)}
          onConfirm={() => {
            if (renameTheme(renaming.id, name)) setRenaming(null)
          }}
        >
          <Input
            aria-label={t('Theme name')}
            autoFocus
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && name.trim() && renameTheme(renaming.id, name)) setRenaming(null)
            }}
          />
        </Dialog>
      )}
      {removing && (
        <Dialog
          title={t('Delete {name}?', { name: removing.name })}
          confirmLabel={t('Delete')}
          danger
          onCancel={() => setRemoving(null)}
          onConfirm={() => {
            removeTheme(removing.id)
            setRemoving(null)
          }}
        >
          <p>
            {current.id === removing.id
              ? t('This theme is in use. Ramu Default takes over. You can export it first to keep a copy.')
              : t('It is removed from this device only. You can export it first to keep a copy.')}
          </p>
        </Dialog>
      )}
      {asking && <AskThemeThread seed={current} onClose={() => setAsking(false)} />}
      {publishing && <PublishTheme theme={publishing} onClose={() => setPublishing(null)} />}
    </div>
  )
}
