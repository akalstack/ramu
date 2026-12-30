import { LoadingLine } from '@/components/loading-line'
import { useCallback, useEffect, useRef, useState } from 'react'
import { BookOpen, Server } from '@/icons'
import { LoadingIcon } from '@/components/loading-icon'
import {
  connectorIsOn,
  connectorNeedsSetup,
  connectorWaitsForKey,
  type ConnectorListing,
  type InstalledConnector,
} from '@ramu/shared/builtInConnectors'
import { Button } from '@/components/desktop-button'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Dialog } from '../Menu'
import { useHost } from '../workspace/HostProvider'
import { useHostRuntime } from '../workspace/workspace'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'
import { useHostLogins } from './hostLogins'
import { AccountSignIn, ConnectorCredential, startAccountSignIn } from './ConnectorCredentials'
import {
  CatalogDetail,
  ExtensionGrid,
  ExtensionIcon,
  ExtensionItem,
  Quiet,
  SectionTitle,
  ToolSettingsHeader,
} from './parts'
import { openToolSettings } from './openToolSettings'
import { TrustBadge } from '../plugins/TrustBadge'
import { onHostChanges } from '../workspace/hostChanges'
import { useLeavable } from './hostWork'

const words = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean)
const matches = (text: string, query: string) => words(query).every((word) => text.toLowerCase().includes(word))

/**
 * Customize → Connectors: the services built into Ramu (Jira, Linear, Google, Microsoft), signed
 * in to here with nothing to install or review.
 */
export function BuiltInConnectors({
  open: requested,
  add,
  onTaken,
}: {
  /** A connector whose card opens on arrival, by its id. */
  open?: { id: string } | null
  /**
   * A connector asked for from elsewhere, such as Work → Issues, added if it is not yet and opened on its sign-in. A new
   * object each time, so asking for the same one again opens it again.
   */
  add?: { name: string } | null
  /** Called once `open` or `add` is answered, so closing its card is final. */
  onTaken: () => void
}) {
  useLanguage()
  const { invoke, isLocal } = useHost()
  const { on } = useHostRuntime()
  const loginsFor = useHostLogins()
  const [installed, setInstalled] = useState<InstalledConnector[] | null>(null)
  const [listings, setListings] = useState<ConnectorListing[] | null>(null)
  const [query, setQuery] = useState('')
  const [error, setError] = useState<string | null>(null)
  /** What is under way, as `connector:step`, so one that is slow holds up no other. */
  const [busy, setBusy] = useState<readonly string[]>([])
  const leavable = useLeavable()
  const [openId, setOpenId] = useState<string | null>(null)
  // A listing opened from its row, shown before anything is added.
  const [looking, setLooking] = useState<ConnectorListing | null>(null)
  // The host reports a failed browser sign-in after the browser comes back, on the slot it was for.
  const [signInFailed, setSignInFailed] = useState<{ connectorId: string; slot: string; message: string } | null>(null)
  useEffect(() => {
    if (!requested) return
    setOpenId(requested.id)
    onTaken()
  }, [requested, onTaken])
  const load = useCallback(() => {
    void invoke('connectors.list').then(setInstalled, (reason) => setError(errorText(reason)))
    void invoke('connectors.available').then(setListings, (reason) => setError(errorText(reason)))
  }, [invoke])
  useEffect(() => {
    load()
    const stops = [
      on('connectors:changed', load),
      // An account sign-in finishes on the MCP connection the connector added.
      on('mcp:changed', load),
      on('connectors:signInFailed', setSignInFailed),
      onHostChanges(on, [], load),
    ]
    return () => stops.forEach((stop) => stop())
  }, [load, on])
  const act = async (key: string, work: () => Promise<unknown>) => {
    setBusy((all) => [...all, key])
    setError(null)
    try {
      await work()
    } catch (reason) {
      if (!leavable.failedLater(reason)) setError(errorText(reason))
    } finally {
      setBusy((all) => all.filter((entry) => entry !== key))
    }
  }
  /**
   * Turns on a suite's parts that are on but were never turned on for this computer's logins, with each tool's default:
   * reading runs, everything else asks. A part turned on before keeps the person's choices.
   */
  const turnOnParts = async (connector: InstalledConnector, only?: string) => {
    const status = await invoke('mcpConnectors.status')
    for (const part of connector.parts ?? []) {
      if (!part.connectionId || (only ? part.server !== only : !part.on)) continue
      const entry = status.connections.find((item) => item.connection.id === part.connectionId)
      if (!entry || entry.granted?.length) continue
      const logins = await loginsFor(entry.connection)
      if (logins.length) await invoke('mcpConnectors.turnOn', part.connectionId, logins)
    }
    load()
  }
  /**
   * Once signed in: a suite's parts come on together and its card stays open; a service that signs in with its own
   * account opens that sign-in, as a key would be asked for; else choosing what its first MCP server's tools may do,
   * since the person may want some of its tools off.
   */
  const nextStep = (connector: InstalledConnector) => {
    if (connector.parts) {
      setOpenId(connector.id)
      void turnOnParts(connector).catch((reason) => setError(errorText(reason)))
      return
    }
    const account = connector.accounts.find((entry) => !entry.signedIn && entry.connectionId)
    const server = connector.mcpConnections[0]
    if (account?.connectionId) {
      setOpenId(connector.id)
      // Elsewhere the card's own Sign in starts it, with the field its last page is pasted into.
      if (isLocal) void startAccountSignIn(invoke, account.connectionId).catch((reason) => setError(errorText(reason)))
    } else if (server) openToolSettings('mcp', server.id)
  }
  // A connector being signed in to: once its key is saved, its next step follows.
  const [following, setFollowing] = useState<string | null>(null)
  /**
   * A connector opened from Sign in is only being tried until its key is saved or its browser sign-in starts: closing
   * its card before then takes it out again, so looking at a service never leaves it added.
   */
  const [trial, setTrial] = useState<string | null>(null)
  useEffect(() => {
    const connector = following ? installed?.find((entry) => entry.id === following) : undefined
    if (!connector || connector.credentials.some((slot) => slot.state !== 'saved')) return
    setFollowing(null)
    setTrial(null)
    nextStep(connector)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the list each save reloads
  }, [installed, following])
  const signIn = (name: string) =>
    void act(`listing:${name}`, async () => {
      const connector = await invoke('connectors.add', name)
      load()
      setTrial(connector.id)
      setOpenId(connector.id)
      setFollowing(connector.id)
    })
  const answered = useRef<typeof add>(null)
  useEffect(() => {
    if (!add || !installed || answered.current === add) return
    answered.current = add
    const added = installed.find((entry) => entry.name === add.name)
    if (added) setOpenId(added.id)
    else signIn(add.name)
    onTaken()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- answers each request once, after the list is read
  }, [add, installed])
  const closeDetail = () => {
    const tried = installed?.find((connector) => connector.id === trial && connector.id === openId)
    setOpenId(null)
    setTrial(null)
    if (tried?.credentials.some((slot) => slot.state !== 'saved'))
      void invoke('connectors.remove', tried.id).then(load, (reason) => setError(errorText(reason)))
  }
  // The service being tried stays among what is offered, not what is added, until it is set up.
  const trying = installed?.find((connector) => connector.id === trial)?.name
  const shown = (installed ?? []).filter(
    (connector) => connector.id !== trial && matches(`${connector.label} ${connector.description}`, query),
  )
  const setup = shown.filter(connectorNeedsSetup)
  const ready = shown.filter((connector) => !connectorNeedsSetup(connector))
  const available = (listings ?? []).filter(
    (listing) =>
      (!listing.added || listing.name === trying) &&
      matches(`${listing.label} ${listing.description} ${listing.keywords.join(' ')}`, query),
  )
  const open = installed?.find((connector) => connector.id === openId) ?? null
  const installedItem = (connector: InstalledConnector, finish: boolean) => (
    <ExtensionItem
      key={connector.id}
      name={connector.name}
      title={connector.label}
      subtitle={connector.description}
      muted={!connector.enabled}
      badge={
        !connector.enabled ? (
          <Badge variant="outline">{t('Off')}</Badge>
        ) : connector.plugin ? (
          <TrustBadge trust={connector.plugin.trust} />
        ) : undefined
      }
      onOpen={() => setOpenId(connector.id)}
      action={
        finish ? (
          <Button size="sm" variant="secondary" onClick={() => setOpenId(connector.id)}>
            {t('Finish setup')}
          </Button>
        ) : undefined
      }
    />
  )
  return (
    <div className="flex flex-col">
      <ToolSettingsHeader
        title={t('Connectors')}
        description={t('Services built into Ramu. Sign in once and threads and routines can use them.')}
        query={query}
        onQuery={setQuery}
        placeholder={t('Search services')}
      />
      {error && <Quiet alert>{error}</Quiet>}
      {!installed || !listings ? (
        <LoadingLine label={t('Loading services…')} />
      ) : (
        <>
          {setup.length > 0 && (
            <>
              <SectionTitle title={t('Needs setup')} help={t('Add the key each one asks for and it is ready.')} />
              <ExtensionGrid label={t('Needs setup')}>
                {setup.map((connector) => installedItem(connector, true))}
              </ExtensionGrid>
            </>
          )}
          {/* With nothing added yet, an empty "Signed in 0" block only pushes the list to pick from down. */}
          {(ready.length > 0 || query || !available.length) && (
            <SectionTitle title={t('Signed in')} count={ready.length} />
          )}
          {ready.length ? (
            <ExtensionGrid label={t('Signed in')}>
              {ready.map((connector) => installedItem(connector, false))}
            </ExtensionGrid>
          ) : !query && available.length ? null : (
            <Quiet>{query ? t('No service matches.') : t('None signed in yet. Pick one below.')}</Quiet>
          )}
          {[
            { id: 'ramu', title: t('Built into Ramu'), help: t('Sign in; there is nothing to install.') },
            { id: 'plugins', title: t('From plugins'), help: t('Added by plugins you installed in Browse.') },
          ].map((group) => {
            const listed = available.filter((listing) => (group.id === 'plugins') === !!listing.plugin)
            return listed.length ? (
              <div key={group.id} className="contents">
                <SectionTitle title={group.title} help={group.help} />
                <ExtensionGrid label={group.title}>
                  {listed.map((listing) => (
                    <ExtensionItem
                      key={listing.name}
                      name={listing.name}
                      title={listing.label}
                      subtitle={listing.description}
                      badge={listing.plugin ? <TrustBadge trust={listing.plugin.trust} /> : undefined}
                      onOpen={() => setLooking(listing)}
                      action={
                        <Button
                          size="sm"
                          variant="secondary"
                          aria-label={t('Sign in to {name}', { name: listing.label })}
                          disabled={busy.includes(`listing:${listing.name}`)}
                          onClick={() => signIn(listing.name)}
                        >
                          {busy.includes(`listing:${listing.name}`) && <LoadingIcon />}
                          {t('Sign in')}
                        </Button>
                      }
                    />
                  ))}
                </ExtensionGrid>
              </div>
            ) : null
          })}
        </>
      )}
      {looking && (
        <CatalogDetail
          name={looking.name}
          title={looking.label}
          description={looking.description}
          badges={looking.plugin ? <TrustBadge trust={looking.plugin.trust} /> : undefined}
          facts={looking.plugin ? [{ label: t('Plugin'), value: looking.plugin.name }] : []}
          actionLabel={t('Sign in')}
          onAction={() => {
            setLooking(null)
            signIn(looking.name)
          }}
          onClose={() => setLooking(null)}
        />
      )}
      {open && (
        <ConnectorDetail
          connector={open}
          busy={busy.find((key) => key.startsWith(`${open.id}:`))?.slice(open.id.length + 1) ?? null}
          signInFailed={signInFailed?.connectorId === open.id ? signInFailed : null}
          onChanged={load}
          onClose={closeDetail}
          onSignInStarted={() => {
            setTrial(null)
            setSignInFailed(null)
          }}
          onToggle={(enabled) =>
            void act(`${open.id}:toggle`, () => invoke('connectors.setEnabled', open.id, enabled).then(load))
          }
          onPart={(server, on) =>
            void act(`${open.id}:part:${server}`, async () => {
              const connector = await invoke('connectors.setPart', open.id, server, on)
              if (on) await turnOnParts(connector, server)
              else load()
            })
          }
          onRemove={() =>
            void act(`${open.id}:remove`, async () => {
              await invoke('connectors.remove', open.id)
              setOpenId((current) => (current === open.id ? null : current))
              load()
            })
          }
        />
      )}
    </div>
  )
}

/** An added connector: its sign-in first when it still needs one, then what it adds and how to change it. */
function ConnectorDetail({
  connector,
  busy,
  signInFailed,
  onChanged,
  onClose,
  onToggle,
  onPart,
  onRemove,
  onSignInStarted,
}: {
  connector: InstalledConnector
  busy: string | null
  signInFailed: { slot: string; message: string } | null
  onChanged: () => void
  onClose: () => void
  onToggle: (enabled: boolean) => void
  onPart: (server: string, on: boolean) => void
  onRemove: () => void
  onSignInStarted: () => void
}) {
  useLanguage()
  const [confirmRemove, setConfirmRemove] = useState(false)
  if (confirmRemove)
    return (
      <Dialog
        title={t('Remove {name}?', { name: connector.label })}
        confirmLabel={t('Remove')}
        danger
        busy={busy === 'remove'}
        leavable
        onCancel={() => setConfirmRemove(false)}
        onConfirm={onRemove}
      >
        <p className="m-0 text-control">
          {t('Its skills, MCP servers, rule and saved key go with it. Threads already running keep what they had.')}
        </p>
      </Dialog>
    )
  const waitingForKey = connectorWaitsForKey(connector)
  const isOn = connectorIsOn(connector)
  return (
    <Dialog
      title={connector.label}
      confirmLabel={t('Done')}
      cancellable={false}
      onConfirm={onClose}
      onCancel={onClose}
      footerLeading={
        <Button size="sm" variant="ghost" className="hover:text-bad" onClick={() => setConfirmRemove(true)}>
          {t('Remove')}
        </Button>
      }
    >
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex items-start gap-3">
          <ExtensionIcon name={connector.name} size={44} />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="m-0 text-control text-muted-foreground">{connector.description}</p>
            <div className="flex flex-wrap items-center gap-1.5">
              {connector.plugin ? (
                <>
                  <TrustBadge trust={connector.plugin.trust} />
                  <span className="text-caption text-muted-foreground">
                    {t('From plugin {name}', { name: connector.plugin.name })}
                  </span>
                </>
              ) : (
                <Badge variant="outline">{t('Built into Ramu')}</Badge>
              )}
            </div>
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 rounded-(--radius-s) bg-fill px-3 py-2">
          <span className="flex flex-col">
            <span className="text-control text-foreground">
              {!connector.enabled ? t('Off') : waitingForKey ? t('Waiting for its key') : t('On')}
            </span>
            <span className="text-caption text-muted-foreground">
              {!connector.enabled
                ? t('Agents do not get it until you turn it on.')
                : waitingForKey
                  ? t('Agents get it once the key below is saved.')
                  : t('Agents use it in new turns.')}
            </span>
          </span>
          <Switch
            aria-label={t('Use {name}', { name: connector.label })}
            checked={isOn}
            disabled={busy !== null || waitingForKey}
            onCheckedChange={onToggle}
          />
        </div>
        {connector.accounts.map((account) => (
          <AccountSignIn key={account.server} account={account} onChanged={onChanged} />
        ))}
        {connector.credentials.map((slot) => (
          <ConnectorCredential
            key={slot.id}
            connector={connector}
            slot={slot}
            failure={signInFailed?.slot === slot.id ? signInFailed.message : null}
            onChanged={onChanged}
            onSignInStarted={onSignInStarted}
          />
        ))}
        {connector.parts ? (
          // One sign-in covers every part; each part is its own server, so turning one off takes only its tools.
          <ul className="m-0 flex list-none flex-col gap-1 p-0" aria-label={t('Its parts')}>
            {connector.parts.map((part) => (
              <li
                key={part.server}
                className="flex items-center justify-between gap-3 rounded-(--radius-s) bg-fill px-3 py-2 text-caption"
              >
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-control text-foreground">{part.label}</span>
                  <span className="text-muted-foreground">
                    {part.on
                      ? t('Choose which tools agents get and which always run')
                      : t('Off: threads and routines do not get its tools.')}
                  </span>
                </span>
                <span className="flex flex-none items-center gap-2">
                  {part.on && part.connectionId && (
                    <Button size="sm" variant="secondary" onClick={() => openToolSettings('mcp', part.connectionId!)}>
                      {t('Choose tools')}
                    </Button>
                  )}
                  <Switch
                    aria-label={t('Use {name}', { name: part.label })}
                    checked={isOn && part.on}
                    disabled={busy !== null || !isOn}
                    onCheckedChange={(on) => onPart(part.server, on)}
                  />
                </span>
              </li>
            ))}
          </ul>
        ) : (
          connector.mcpConnections.length + connector.skills.length > 0 && (
            // What it added, each a way to where that kind lives: its servers' tools are chosen in MCP servers, where
            // every MCP server's are, and its skills open in Skills.
            <section className="flex flex-col gap-1" aria-label={t('What it added')}>
              <span className="text-caption font-medium text-muted-foreground">{t('What it added')}</span>
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {connector.mcpConnections.map((server) => (
                  <li
                    key={server.id}
                    className="flex items-center justify-between gap-3 rounded-(--radius-s) bg-fill px-3 py-2 text-caption"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Server size={14} className="flex-none text-muted-foreground" aria-hidden />
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate text-control text-foreground">{server.name}</span>
                        <span className="text-muted-foreground">
                          {t('Connector · MCP server. Choose which tools agents get and which always run.')}
                        </span>
                      </span>
                    </span>
                    <Button size="sm" variant="secondary" onClick={() => openToolSettings('mcp', server.id)}>
                      {t('Choose tools')}
                    </Button>
                  </li>
                ))}
                {connector.skills.map((skill) => (
                  <li
                    key={skill.id}
                    className="flex items-center justify-between gap-3 rounded-(--radius-s) bg-fill px-3 py-2 text-caption"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <BookOpen size={14} className="flex-none text-muted-foreground" aria-hidden />
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate text-control text-foreground">{skill.name}</span>
                        <span className="text-muted-foreground">{t('Skill')}</span>
                      </span>
                    </span>
                    <Button size="sm" variant="ghost" onClick={() => openToolSettings('skills', skill.id)}>
                      {t('Open')}
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          )
        )}
      </div>
    </Dialog>
  )
}
