import { LoadingLine } from '@/components/loading-line'
import { toolPageOf } from '../connectors/openToolSettings'
import { SETTINGS_MENU, SETTINGS_MENU_GROUPS, type SettingsMenuId } from '@ramu/shared/settingsMenu'
import { cn } from 'cn'
import { SettingsScopeContext, isCurrentEnvironmentSection } from './SettingsScope'
import { Menu } from '../Menu'
import { ChevronDown } from '@/icons'
import { SettingsAccountRow } from './AccountProfile'
import { formatLocale, t, useLanguage } from '../i18n'
import { Dialog, DialogContent, DialogTitle } from '@/components/dialog'
import { Button } from '@/components/desktop-button'
import { Row } from '@/components/list-row'
import { RowButton } from '@/components/row-button'
import {
  Archive,
  Bell,
  BookOpen,
  MessageSquare,
  MessagesSquare,
  Brain,
  Code,
  Bot,
  CircleUser,
  FolderClosed,
  GitBranch,
  GitPullRequest,
  Globe,
  MonitorCog,
  Keyboard,
  Laptop,
  Layers,
  Palette,
  ShieldCheck,
  MonitorSmartphone,
  Plug,
  Smartphone,
  Sparkles,
  Target,
  Info,
  UsersRound,
  X,
  type LucideIcon,
  ChartColumn,
} from '@/icons'
import { SearchInput } from '../SearchInput'
import { pageLabel, searchSettings, type SettingsSearchResult } from '@ramu/shared/settingsSearch'
import { useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useComputers } from '../workspace/computers'
import { HostUnreachable } from '../workspace/HostUnreachable'
import { VIEW_ONLY_WRITE_NOTICE } from '../composer/viewerAccess'
import { PermissionNeeded } from './DevicePermissions'
import { flash, revealFound } from '../lib/revealFound'
import { listCss } from '../workspace/paneSizes'
import { ARCHIVED_THREADS_EVENT, showArchivedThreads } from '../work/showArchivedThreads'

export const SETTINGS_GROUPS = SETTINGS_MENU_GROUPS

/** A field typed into, which saves when it loses focus or on Enter rather than on each key. */
export function isTextField(element: EventTarget | null): boolean {
  if (element instanceof HTMLTextAreaElement) return true
  if (!(element instanceof HTMLInputElement)) return false
  return !['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'color', 'file'].includes(element.type)
}

const SECTIONS_WIDTH = listCss('settings', 'cqw')

const SECTION_ICONS: Record<SettingsMenuId, LucideIcon> = {
  identities: UsersRound,
  account: CircleUser,
  providers: Bot,
  memory: Brain,
  notifications: Bell,
  workflows: Sparkles,
  review: GitPullRequest,
  goals: Target,
  models: Layers,
  connectors: Plug,
  skills: BookOpen,
  projects: FolderClosed,
  threads: MessageSquare,
  browser: Globe,
  computer: MonitorCog,
  devices: Smartphone,
  git: GitBranch,
  'agent-setup': ShieldCheck,
  usage: ChartColumn,
  remote: MonitorSmartphone,
  'chat-apps': MessagesSquare,
  system: Laptop,
  appearance: Palette,
  editor: Code,
  shortcuts: Keyboard,
  about: Info,
}

/**
 * The shared menu (`@ramu/shared/settingsMenu`), which the phone draws too, with the desktop's icons. Usage and limits
 * is left out: it is its own window, opened from the sidebar's More menu or the gauge by the account. Connectors, MCP servers and Skills are the sidebar's Customize place, so search
 * results naming them open it there.
 */
export const SETTINGS_SECTIONS = SETTINGS_MENU.filter((entry) => entry.id !== 'usage' && !toolPageOf(entry.id)).map(
  (entry) => ({
    ...entry,
    Icon: SECTION_ICONS[entry.id],
  }),
)
export type SettingsSection = SettingsMenuId

/** When an offline host last reported its settings: the time today, else the date and time. */
const lastKnownTime = (at: number) =>
  new Intl.DateTimeFormat(
    formatLocale(),
    new Date(at).toDateString() === new Date().toDateString()
      ? { timeStyle: 'short' }
      : { dateStyle: 'medium', timeStyle: 'short' },
  ).format(at)

function ResultIcon({ result }: { result: SettingsSearchResult }) {
  const Icon = result.kind === 'page' ? SECTION_ICONS[result.section] : Archive
  return <Icon size={14} />
}

export function SettingsPage({
  open: shown = true,
  section,
  target,
  onSection,
  children,
  busy,
  changes,
  error,
  onCommit,
  onClose,
  navigationLocked = false,
  onHost,
  onPageHost,
}: {
  open?: boolean
  /** Picks the host Settings edits, from the line under the title. */
  onHost?: (host: string) => void
  /** Sets an every-host page to one host, or back to every host (undefined), from the line under the title. */
  onPageHost?: (host: string | undefined) => void
  navigationLocked?: boolean
  section: SettingsSection
  /** The row to scroll to and highlight; a new object asks again for the same row. */
  target?: { title: string }
  onSection: (section: SettingsSection, title?: string) => void
  children: ReactNode
  busy: boolean
  /** How many changes are not saved yet: a text field being typed in, or a save under way. */
  changes: number
  error: string | null
  /** Saves now: a text field saves when it loses focus or on Enter, not on each key. */
  onCommit: () => void
  onClose: () => void
}) {
  useLanguage()
  useComputers()
  const scope = useContext(SettingsScopeContext)
  const [query, setQuery] = useState('')
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    host.current?.querySelector('.settings-page-content')?.scrollTo({ top: 0 })
  }, [section])
  const q = query.trim()
  const results = searchSettings(q, t, pageLabel)
  const choose = (result: SettingsSearchResult) => {
    if (result.kind === 'page') return open({ section: result.section, title: result.title })
    setQuery('')
    showArchivedThreads()
  }
  // The Archived page opens in place of Settings, from its search or the Threads page's row alike.
  const latest = useRef(onClose)
  latest.current = onClose
  useEffect(() => {
    const leave = () => latest.current()
    window.addEventListener(ARCHIVED_THREADS_EVENT, leave)
    return () => window.removeEventListener(ARCHIVED_THREADS_EVENT, leave)
  }, [])
  /**
   * Scrolls to the row with this title and highlights it. A section can still be loading its host settings, so the row is
   * looked for over a few frames; the highlight starts once the scroll settles, so it is seen rather than spent mid-scroll.
   */
  const reveal = (title: string) => {
    const wanted = title.trim().toLowerCase()
    const find = () => {
      const rows = [
        ...(host.current?.querySelectorAll<HTMLElement>(
          '.settings-page-content .settings-row, .settings-page-content label, .settings-page-content h4, .settings-page-content strong',
        ) ?? []),
      ]
      // An exact title wins over a row that only starts the same way.
      const text = (element: HTMLElement) => element.textContent?.trim().toLowerCase() ?? ''
      const row =
        rows.find((element) => text(element) === wanted) ??
        rows.find((element) => text(element).startsWith(wanted)) ??
        rows.find((element) => text(element).startsWith(wanted.slice(0, 12)))
      return row?.closest<HTMLElement>('.settings-row') ?? row
    }
    let tries = 0
    const attempt = () => {
      const target = find()
      if (target) {
        const page = target.closest<HTMLElement>('.settings-page-content')
        // The title of a whole section lights all of it; one too tall for the page is shown from its title on.
        const group = target.matches('.settings-group-title')
          ? target.closest<HTMLElement>('[data-found-section]')
          : null
        const fits = !!group && !!page && group.offsetHeight < page.clientHeight
        revealFound(group && fits ? group : target, page, () => flash(group ?? target))
      } else if (++tries < 40) window.requestAnimationFrame(attempt)
    }
    window.requestAnimationFrame(attempt)
  }
  useEffect(() => {
    if (target) reveal(t(target.title))
  }, [target])
  const open = (entry: { section: SettingsSection; title: string }) => {
    setQuery('')
    onSection(entry.section, entry.title)
    reveal(entry.title)
  }
  // What the line under the title says: where this page's changes go. A page kept on every host offers, when there is
  // more than one host, a chooser between every host and one of them; a page about one machine names it, as a switcher
  // when several are connected; a page about this device says so. After a save it says where the save landed. Projects
  // lists every host's, each under its own name, so no one host is the one changes apply to.
  const several = !!scope && scope.available.length > 1
  const picking =
    !!scope &&
    !!onHost &&
    scope.pageScope === 'host' &&
    scope.connectedHosts.length > 1 &&
    !isCurrentEnvironmentSection(section)
  // A page kept on every host can be set to one of them instead, offline ones included.
  const choosingHost =
    !!scope && !!onPageHost && scope.pageScope === 'everywhere' && several && !isCurrentEnvironmentSection(section)
  const targetName =
    scope?.available.find((computer) => computer.id === scope.target)?.name ?? scope?.targets[0]?.name ?? t('This host')
  const scopeText = !scope
    ? null
    : scope.pageScope === 'device'
      ? t('This device')
      : scope.pageScope === 'host'
        ? picking
          ? null
          : several
            ? t('On {0}', { 0: targetName })
            : scope.permissionHosts.length
              ? t('Changes apply to this host.')
              : null
        : scope.single
          ? t('Changes apply only to {0}.', { 0: targetName })
          : several && !choosingHost
            ? t('Changes apply to every host')
            : null
  const statusText =
    !scope || section === 'projects'
      ? null
      : scope.loading
        ? null
        : scope.targets.some((entry) => entry.error)
          ? scope.targets
              .filter((entry) => entry.error)
              .map((entry) => `${entry.name}: ${entry.error}`)
              .join(' · ')
          : scope.readOnlyHosts.length
            ? `${scope.readOnlyHosts.join(', ')}: ${t(VIEW_ONLY_WRITE_NOTICE)}`
            : scope.lastKnown
              ? t('Last known values, from {0}', { 0: lastKnownTime(scope.lastKnown.at) })
              : (scope.status?.text ?? scope.message ?? scopeText)
  // The dot beside that line: red when a host failed to load, amber when one may only be viewed, green otherwise.
  const statusTone =
    !scope || scope.loading
      ? 'bg-(--text-3)'
      : scope.targets.some((entry) => entry.error) || scope.status?.tone === 'bad'
        ? 'bg-bad'
        : scope.status?.tone === 'pending' || scope.lastKnown
          ? 'bg-(--need)'
          : scope.readOnlyHosts.length || scope.permissionHosts.length
            ? 'bg-(--need)'
            : 'bg-ok'
  // A page whose host is down and has nothing kept to show says so once, in place of the status line and the settings.
  const down =
    scope && !scope.loading && !scope.editable
      ? scope.available.find((computer) => computer.id === scope.target && computer.status !== 'connected')
      : undefined
  const title = (text: string, hits: number[]) =>
    hits.length ? [...text].map((char, i) => (hits.includes(i) ? <mark key={i}>{char}</mark> : char)) : text
  return (
    <Dialog
      open={shown}
      onOpenChange={(open, details) => {
        if (open) return
        // A press on a notification, such as Undo for the last change, is not a press outside Settings.
        const { target } = details.event
        if (
          details.reason === 'outside-press' &&
          target instanceof Element &&
          target.closest('[data-slot="toast-viewport"]')
        )
          return details.cancel()
        onClose()
      }}
    >
      <DialogContent
        ref={host}
        className="settings-page @container [[data-slot='dialog-content']&]:max-w-[none] [[data-slot='dialog-content']&]:p-0 [[data-slot='dialog-content']&]:gap-0 [&[data-slot='dialog-content']]:w-[min(1200px,_calc(100vw_-_48px))] flex flex-col w-[min(1200px,_100%)] h-[min(884px,_calc(100vh_-_16px))] min-h-0 bg-surface [border:0] rounded-(--radius-m) [box-shadow:var(--shadow-float),_var(--float-highlight)] overflow-hidden"
        showCloseButton={false}
        aria-describedby={undefined}
        initialFocus={() => host.current?.querySelector<HTMLElement>('.settings-navigation [aria-current]') ?? true}
      >
        {/* One 48px bar: the title over the section list, then search, the account, reload and close. */}
        <header className="settings-page-header flex h-12 flex-none items-center gap-2 border-b border-line pr-2.5 pl-4 whitespace-nowrap">
          <DialogTitle
            style={{ width: `calc(${SECTIONS_WIDTH} - 24px)` }}
            className="m-0! flex-none text-[length:var(--font-large)]! font-semibold tracking-[-0.01em]"
          >
            {t('Settings')}
          </DialogTitle>
          <SearchInput
            className="settings-search h-[30px]! w-[300px] min-w-[160px] flex-initial"
            aria-label={t('Find settings')}
            placeholder={t('Search settings')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onClear={() => setQuery('')}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && results[0] && !navigationLocked) choose(results[0])
              if (event.key === 'Escape' && query) {
                event.stopPropagation()
                setQuery('')
              }
            }}
          />
          <span className="min-w-0 flex-1" />
          <SettingsAccountRow disabled={navigationLocked} onOpen={() => onSection('account')} />
          <Button
            variant="ghost"
            size="icon-sm"
            className="flex-none justify-center"
            aria-label={t('Close settings')}
            onClick={onClose}
          >
            <X size={16} />
          </Button>
        </header>
        <div className="settings-page-body flex flex-1 min-h-0">
          <nav
            className="settings-navigation flex flex-none flex-col overflow-y-auto border-r border-line bg-(--window) px-2 pb-3"
            style={{ width: SECTIONS_WIDTH }}
            aria-label={t('Settings sections')}
          >
            {q ? (
              <div className="flex flex-col gap-0.5 pt-2">
                {results.length ? (
                  results.map((result) => (
                    <RowButton
                      key={result.key}
                      size="sm"
                      className="settings-result items-start! rounded-(--radius-row) px-2 py-1.5 [&_svg]:mt-[3px] [&_svg]:flex-none [&_svg]:text-(--text-3)"
                      disabled={navigationLocked}
                      onClick={() => choose(result)}
                    >
                      <ResultIcon result={result} />
                      <span className="settings-result-text flex min-w-0 flex-col gap-px">
                        <span className="settings-result-title text-foreground">
                          {title(result.title, result.hits)}
                        </span>
                        {result.excerpt && (
                          <span className="settings-result-help text-caption whitespace-normal text-muted-foreground">
                            {title(result.excerpt.text, result.excerpt.hits)}
                          </span>
                        )}
                        <span className="text-caption text-(--text-3)">{t(result.label)}</span>
                      </span>
                    </RowButton>
                  ))
                ) : (
                  <p className="settings-search-empty m-0 px-2 py-1.5 text-caption text-(--text-3)">
                    {t('No settings match “')}
                    {q}”.
                  </p>
                )}
              </div>
            ) : (
              SETTINGS_GROUPS.map((group) => (
                <div key={group} role="group" aria-label={t(group)} className="settings-nav-group flex flex-col">
                  <h4 className="m-0 flex h-[30px] flex-none items-end px-2 pb-[3px] text-micro font-medium text-(--text-3)">
                    {t(group)}
                  </h4>
                  {SETTINGS_SECTIONS.filter((entry) => entry.group === group).map((entry) => (
                    <Row
                      key={entry.id}
                      height="dense"
                      lead={<entry.Icon size={15} />}
                      title={t(entry.label)}
                      selected={entry.id === section}
                      choice={{ group: 'settings', key: entry.id }}
                      className={cn(
                        'settings-nav-button',
                        entry.id === section
                          ? 'on [&_.row-lead]:text-foreground [&_.row-title]:font-medium'
                          : '[&_.row-lead]:text-(--text-3) [&_.row-title]:text-muted-foreground',
                      )}
                      disabled={navigationLocked}
                      onClick={() => onSection(entry.id)}
                    />
                  ))}
                </div>
              ))
            )}
          </nav>
          <div className="settings-page-main flex min-w-0 flex-1 flex-col">
            {scope && !down && (statusText || picking || choosingHost) && (
              <div
                className="settings-status flex min-h-8 flex-none flex-nowrap items-center gap-2 border-b border-line px-10 py-1 text-caption text-(--text-3)"
                role="status"
              >
                <span aria-hidden="true" className={cn('size-1.5 flex-none rounded-full', statusTone)} />
                {choosingHost && (
                  <span className={cn('min-w-0', !statusText && 'grow')}>
                    <Menu
                      label={t('Host these settings apply to')}
                      disabled={busy || changes > 0}
                      className="-my-1 inline-flex h-6 max-w-64 min-w-0 items-center gap-1 rounded-(--radius-s) border-transparent bg-transparent px-1.5 text-caption font-medium text-foreground hover:bg-hover aria-expanded:bg-hover"
                      icon={
                        <>
                          <span className="min-w-0 truncate">{scope.single ? targetName : t('Every host')}</span>
                          <ChevronDown size={12} className="flex-none text-muted-foreground" />
                        </>
                      }
                      items={[
                        {
                          key: '',
                          label: t('Every host'),
                          selected: !scope.single,
                          onSelect: () => onPageHost?.(undefined),
                        },
                        ...scope.available.map((computer) => ({
                          key: computer.id,
                          label: computer.name,
                          selected: scope.single && computer.id === scope.target,
                          onSelect: () => onPageHost?.(computer.id),
                        })),
                      ]}
                    />
                  </span>
                )}
                {statusText && <span className={cn('min-w-0 truncate', !picking && 'grow')}>{statusText}</span>}
                {scope.status?.retry && (
                  <Button variant="ghost" size="xs" className="flex-none" onClick={() => void scope.retry()}>
                    {t('Retry')}
                  </Button>
                )}
                {(scope.status?.tone === 'bad' || scope.error) && (
                  <Button variant="ghost" size="xs" className="flex-none" disabled={busy} onClick={scope.dismiss}>
                    {t('Discard')}
                  </Button>
                )}
                {picking && !scope.loading && (
                  <span className="min-w-0 grow">
                    <Menu
                      label={t('Host these settings apply to')}
                      disabled={busy || changes > 0}
                      className="-my-1 inline-flex h-6 max-w-64 min-w-0 items-center gap-1 rounded-(--radius-s) border-transparent bg-transparent px-1.5 text-caption font-medium text-foreground hover:bg-hover aria-expanded:bg-hover"
                      icon={
                        <>
                          <span className="min-w-0 truncate">{targetName}</span>
                          <ChevronDown size={12} className="flex-none text-muted-foreground" />
                        </>
                      }
                      items={scope.connectedHosts.map((computer) => ({
                        key: computer.id,
                        label: computer.name,
                        selected: computer.id === scope.target,
                        onSelect: () => onHost?.(computer.id),
                      }))}
                    />
                  </span>
                )}
                {scope.permissionHosts.map((host) => (
                  <PermissionNeeded key={host} host={host} permission="settings" />
                ))}
              </div>
            )}
            <div className="settings-page-content [&_.settings-form_>_div_>_h4]:m-[18px_0_10px] [&_.settings-form_>_div_>_p]:m-[8px_0_12px] [&_.settings-form_>_div_>_p]:leading-[1.55] min-h-0 flex-1 overflow-y-auto px-10 pt-3.5 pb-6">
              <div className="settings-page-inner max-w-[840px]">
                <h3 className="m-0 mb-1 flex h-8 items-center text-heading font-semibold tracking-[-0.01em]">
                  {t(SETTINGS_SECTIONS.find((entry) => entry.id === section)!.label)}
                </h3>
                {/* Saving does not disable the page: every control greying out and back on each save read as the page
                    reloading. A change made while a save is under way is saved after it. */}
                <fieldset
                  className="settings-fields p-0 m-0 [border:0] min-w-0"
                  disabled={scope?.loading || (scope && !scope.editable) || undefined}
                  onBlur={(event) => {
                    if (isTextField(event.target)) onCommit()
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && event.target instanceof HTMLInputElement && isTextField(event.target))
                      onCommit()
                  }}
                >
                  {down ? null : !scope || scope.editable ? (
                    <div key={scope?.loadKey}>{children}</div>
                  ) : scope.loading ? (
                    <LoadingLine label={t('Loading settings…')} className="p-0" />
                  ) : (
                    <p className="text-muted-foreground">
                      {t('Settings are unavailable for the selected environment.')}
                    </p>
                  )}
                </fieldset>
                {/* Outside the fieldset, which is disabled while the page cannot be edited. */}
                {down && (
                  <HostUnreachable
                    hostId={down.id}
                    message={t("{0} is not reachable, so its settings can't be shown.", { 0: down.name })}
                    note={changes > 0 ? t('Choosing another host discards the unsaved change.') : undefined}
                    onChoose={(id) => (scope!.single ? onPageHost?.(id) : onHost?.(id))}
                  />
                )}
              </div>
            </div>
            {error && (
              <footer
                className="settings-page-footer flex min-h-10 flex-none items-center border-t border-line py-2 pr-4 pl-10 text-caption text-bad [overflow-wrap:anywhere]"
                role="alert"
              >
                {error}
              </footer>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
