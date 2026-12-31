import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { browserFaviconFrom } from '@ramu/shared/browserLinks'
import { importableBrowsers, offersImport, recentPages, type RecentPage } from '@ramu/shared/browserStart'
import { closedTabs } from '@ramu/shared/closedBrowserTabs'
import { serverName, serverUrl } from '@ramu/shared/servers'
import type { BrowserImportSource } from '@ramu/shared/types/browser'
import { Check, ChevronDown, Globe, Server } from '@/icons'
import { Button } from '@/components/desktop-button'
import { Row } from '@/components/list-row'
import { useThreadServers } from '../chat/ThreadServers'
import { deviceStorage } from '../deviceStorage'
import { formatLocale, t, useLanguage } from '../i18n'
import { ramu } from '../ipc'
import { errorText } from '../lib/errors'
import { Menu, type MenuEntry } from '../Menu'
import { useAppSettings } from '../settings/AppSettings'
import { BrowserImportWizard } from '../settings/BrowserImportWizard'
import { useComputers } from '../workspace/computers'
import { useHost } from '../workspace/HostProvider'

const dismissedKey = (hostId: string) => `ramu.browser.importOffer:${hostId}`

/**
 * What a browser tab shows before it has an address: the thread's own servers, the pages closed in it, and once, an
 * offer to copy sign-ins. Each part is left out when it has nothing; the address field above is the search.
 */
export function BrowserStart({
  taskId,
  engine,
  profileId,
  onProfile,
  onOpen,
  onShown,
}: {
  taskId: string
  /** Whose tab it will be: this desktop's own browser, or the Chromium the host runs. */
  engine: 'desktop' | 'host'
  /** The profile the tab will use. */
  profileId: string
  onProfile(id: string): void
  onOpen(url: string, profileId?: string): void
  onShown(): void
}) {
  useLanguage()
  const host = useHost()
  const hostName = useComputers()?.computers.find((entry) => entry.id === host.id)?.name ?? t('this host')
  const settings = useAppSettings()
  const { servers } = useThreadServers(taskId)
  const pages = servers.filter((server) => server.web)
  const recent = recentPages(closedTabs(host.id, taskId))
  const shown = useRef(onShown)
  shown.current = onShown
  useEffect(() => shown.current(), [])

  const catalog = useQuery({
    queryKey: ['browser-start-profiles', host.id, engine],
    queryFn: () =>
      engine === 'host' ? host.invoke('hostBrowser.profiles') : ramu.invoke('browser.profiles.list', host.id),
    retry: false,
  })
  // Copying reads this computer's own browsers, so it is offered only at the computer the host runs on. This looks at
  // which browsers are installed and nothing else.
  const sources = useQuery({
    queryKey: ['browser-start-sources', host.id, engine],
    queryFn: () =>
      engine === 'host'
        ? host.invoke('hostBrowser.importSources')
        : ramu.invoke('browser.profiles.importSources', host.id),
    enabled: host.isLocal,
    retry: false,
  })
  const profiles = catalog.data?.error ? [] : (catalog.data?.profiles ?? [])
  const browsers = importableBrowsers(sources.data ?? [])
  const [dismissed, setDismissed] = useState(() => deviceStorage.getItem(dismissedKey(host.id)) === '1')
  const dismiss = () => {
    deviceStorage.setItem(dismissedKey(host.id), '1')
    setDismissed(true)
  }
  const [importing, setImporting] = useState<BrowserImportSource | null>(null)
  const [imported, setImported] = useState<{ id: string; name: string } | null>(null)
  const [error, setError] = useState('')
  const offered = !!catalog.data && !imported && offersImport(sources.data ?? [], profiles, dismissed)
  const defaultId = settings.preferences.agentBrowser?.defaultProfileId ?? 'default'
  const makeDefault = async (id: string) => {
    setError('')
    try {
      const { preferences } = settings
      await settings.save({
        ...preferences,
        agentBrowser: {
          agentBrowser: 'integrated',
          providerOverrides: {},
          ...preferences.agentBrowser,
          defaultProfileId: id,
        },
      })
    } catch (reason) {
      setError(errorText(reason))
    }
  }

  const nameOf = (id: string) => {
    const profile = profiles.find((entry) => entry.id === id)
    return profile ? (profile.builtin ? t(profile.name) : profile.name) : imported?.id === id ? imported.name : null
  }
  const importItems = (): MenuEntry[] =>
    browsers.map((source) => ({ key: `import:${source.id}`, label: source.name, onSelect: () => setImporting(source) }))
  const profileItems: MenuEntry[] = [
    ...profiles.map((profile) => ({
      key: profile.id,
      label: (
        <>
          <Check size={14} className={profile.id === profileId ? undefined : 'invisible'} aria-hidden />
          {profile.builtin ? t(profile.name) : profile.name}
        </>
      ),
      onSelect: () => onProfile(profile.id),
    })),
    ...(browsers.length
      ? [
          { key: 'import-line', separator: true as const },
          { key: 'import-from', heading: t('Import sign-ins from') },
          ...importItems(),
        ]
      : host.isLocal
        ? []
        : [
            { key: 'import-line', separator: true as const },
            {
              key: 'import-there',
              label: t('Import sign-ins at {0} itself', { 0: hostName }),
              disabled: true,
              onSelect: () => {},
            },
          ]),
  ]
  const current = nameOf(profileId)
  const quiet = !pages.length && !recent.length && !offered && !imported

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-[480px] flex-col gap-5 px-4 pt-8 pb-6">
        {pages.length > 0 && (
          <Part title={t('Running here')}>
            {pages.map((server) => {
              const url = serverUrl(server)
              const address = url.replace('http://', '')
              return (
                <Row
                  key={`${server.pid}:${server.port}`}
                  lead={<Server size={14} />}
                  title={serverName(server) || address}
                  meta={address}
                  onClick={() => onOpen(url)}
                />
              )
            })}
          </Part>
        )}
        {recent.length > 0 && (
          <Part title={t('Recent')}>
            {recent.map((page) => (
              <Row
                key={page.url}
                lead={<PageIcon page={page} />}
                title={page.title}
                meta={page.title === page.site ? undefined : page.site}
                tooltip={page.url}
                onClick={() => onOpen(page.url, page.profileId)}
              />
            ))}
          </Part>
        )}
        {offered && (
          <section
            aria-label={t('Import sign-ins')}
            className="flex flex-col gap-3 rounded-(--radius-m) border border-(--line) p-3"
          >
            <div className="flex flex-col gap-0.5">
              <h3 className="m-0 text-control font-medium">{t('Use your sign-ins here')}</h3>
              <p className="m-0 text-caption text-muted-foreground">
                {t('Copy them from {0}, only for the websites you choose.', {
                  0: new Intl.ListFormat(formatLocale(), { type: 'disjunction' }).format(
                    browsers.map((source) => source.name),
                  ),
                })}
              </p>
            </div>
            <div className="flex gap-2">
              {browsers.length === 1 ? (
                <Button type="button" size="sm" variant="secondary" onClick={() => setImporting(browsers[0]!)}>
                  {t('Import…')}
                </Button>
              ) : (
                <Menu
                  standard
                  variant="secondary"
                  className="gap-1 px-2.5"
                  label={t('Import sign-ins')}
                  icon={
                    <>
                      {t('Import…')} <ChevronDown size={13} aria-hidden />
                    </>
                  }
                  items={importItems()}
                />
              )}
              <Button type="button" size="sm" variant="ghost" onClick={dismiss}>
                {t('Not now')}
              </Button>
            </div>
          </section>
        )}
        {imported && (
          <div role="status" className="flex flex-wrap items-center gap-2 text-control">
            <span className="min-w-0 flex-1">
              {profileId === imported.id
                ? t('This tab uses {0}, with the sign-ins you copied.', { 0: imported.name })
                : t('{0} has the sign-ins you copied.', { 0: imported.name })}
            </span>
            {defaultId === imported.id ? (
              <span className="text-caption text-muted-foreground">{t('New tabs use it too.')}</span>
            ) : (
              <Button type="button" size="sm" variant="secondary" onClick={() => void makeDefault(imported.id)}>
                {t('Use for new tabs')}
              </Button>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="m-0 text-caption text-bad">
            {error}
          </p>
        )}
        {quiet && <p className="m-0 px-2 text-control text-muted-foreground">{t('Type an address or search')}</p>}
        {current && (
          <div className="flex">
            <Menu
              standard
              className="h-6 min-h-6 gap-1 px-2 text-caption text-muted-foreground"
              label={t('Browser profile')}
              icon={
                <>
                  <span className="min-w-0 truncate">{t('Profile: {0}', { 0: current })}</span>
                  <ChevronDown size={12} aria-hidden />
                </>
              }
              items={profileItems}
            />
          </div>
        )}
      </div>
      {importing && (
        <BrowserImportWizard
          hostId={host.id}
          scope={engine}
          source={importing}
          existing={profiles}
          newTabs={defaultId}
          onClose={() => setImporting(null)}
          onChanged={() => void catalog.refetch()}
          onKept={(profile) => {
            dismiss()
            setImported(profile)
            onProfile(profile.id)
          }}
        />
      )}
    </div>
  )
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-0.5">
      <h3 className="m-0 px-2 pb-1 text-caption font-medium text-muted-foreground">{title}</h3>
      {children}
    </section>
  )
}

function PageIcon({ page }: { page: RecentPage }) {
  const icon = browserFaviconFrom(page.url, page.faviconUrl)
  const [failed, setFailed] = useState(false)
  if (!icon || failed) return <Globe size={14} aria-hidden />
  return (
    <img
      src={icon}
      alt=""
      aria-hidden="true"
      width={14}
      height={14}
      className="size-3.5 object-contain"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  )
}
