import { SCROLL_IN_MARGIN } from '@/components/scroll-in-margin'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { ChevronRight, Globe, Plug, SquareTerminal, X } from '@/icons'
import { LoadingIcon } from '@/components/loading-icon'
import { RefreshIcon } from '@/components/refresh-icon'
import {
  savedToolChoice,
  toolChangesText,
  type McpToolChanges,
  mcpServerIsOn,
  type McpConnectorConnection,
  type McpConnectorInspection,
  type McpConnectorManagement,
  type McpConnectorToolChoice,
} from '@ramu/shared/mcp'
import { mcpProblemView, mcpServerHost, movedMcpServer, type McpProblemAction } from '@ramu/shared/mcpProblem'
import { loginsWaiting, ownCopyText, type FoundMcpServer } from '@ramu/shared/mcpUse'
import { AGENT_PROVIDERS, providerName } from '@ramu/shared/providers/providers'
import { placeOfScope } from '@ramu/shared/chatAppTools'
import { brandOf } from '@ramu/shared/brands'
import { displayName } from '@ramu/shared/browseCatalog'
import type { AgentProvider, Project } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import { Field, FieldLabel } from '@/components/ui/field'
import { Switch } from '@/components/ui/switch'
import { SegmentedControl, SegmentedItem } from '@/components/choice-group'
import { Dialog } from '../Menu'
import { ProviderIcon } from '../models/ProviderIcon'
import { useHost } from '../workspace/HostProvider'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'
import { openToolSettings } from './openToolSettings'
import { AvailableOn, RemoveElsewhere, useRemoveElsewhere, type useToolSync } from './toolSync'
import { SafetyCheck } from './SafetyCheck'
import { PasteSignInAddress } from './PasteSignInAddress'
import { ToolsChoice } from './ToolsChoice'
import { ServerAccounts } from './ServerAccounts'
import { UseFor, type ChatAppChoice, type UseChoice } from './UseFor'
import { ExtensionIcon } from './parts'
import type { LoginNames } from './loginNames'

type Entry = McpConnectorManagement['connections'][number]

/** A tool's Ask / Allow / Off: the segmented control at its smallest, to fit the detail column. */
const TOOL_CHOICE_CLASS = 'h-5 min-h-5 px-[7px] text-[length:var(--font-micro)]'

/** Why a connector's server has no Edit or Remove of its own. */
export const connectorOwns = (name: string) =>
  t('Comes with the {0} connector: it updates, turns off and is removed with it.', { '0': displayName(name) })

export const iconOf = (transport: { type: 'http' | 'stdio' }) =>
  transport.type === 'http' ? <Globe size={16} /> : <SquareTerminal size={16} />

/**
 * The keys an imported server had a value for in its own file, each with a place to enter it. Ramu names them and never
 * reads their values; one the server works without is dismissed.
 */
function NeededKeys({
  connection,
  needs,
  disabled,
  onAct,
  onSignIn,
}: {
  connection: McpConnectorConnection
  needs: string[]
  disabled: boolean
  onAct: (work: () => Promise<unknown>) => void
  /** Many remote servers take a sign-in in place of a key. */
  onSignIn?: () => void
}) {
  const id = useId()
  const { invoke } = useHost()
  const [values, setValues] = useState<Record<string, string>>({})
  const kind = connection.transport.type === 'http' ? 'header' : 'env'
  return (
    <section
      aria-label={t('Keys it needs')}
      className="flex min-w-0 flex-col gap-2 rounded-(--radius-row) px-2.5 py-2 shadow-[inset_0_0_0_1px_var(--line)]"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-control text-foreground">{t('Keys it needs')}</span>
        {onSignIn && (
          <Button size="sm" variant="ghost" disabled={disabled} onClick={onSignIn}>
            {t('Sign in instead')}
          </Button>
        )}
      </div>
      <p className="m-0 text-caption text-muted-foreground">
        {t('Ramu did not copy these from the original file. They are stored on this host and never shown again.')}
      </p>
      {needs.map((name) => (
        <Field key={name}>
          <FieldLabel htmlFor={`${id}-${name}`} className="font-mono text-caption">
            {name}
          </FieldLabel>
          <div className="flex items-center gap-1.5">
            <Input
              id={`${id}-${name}`}
              type="password"
              autoComplete="new-password"
              className="min-w-0 flex-1"
              value={values[name] ?? ''}
              disabled={disabled}
              onChange={(event) => setValues({ ...values, [name]: event.target.value })}
            />
            <Button
              size="sm"
              variant="outline"
              disabled={disabled || !values[name]}
              onClick={() => {
                const value = values[name]!
                setValues({ ...values, [name]: '' })
                onAct(() => invoke('mcpConnectors.setSecret', connection.id, kind, name, value))
              }}
            >
              {t('Save')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={disabled}
              onClick={() => onAct(() => invoke('mcpConnectors.dismissNeed', connection.id, name))}
            >
              {t('Not needed')}
            </Button>
          </div>
        </Field>
      ))}
    </section>
  )
}

/** What a server changed about its tools, as they are described now; keeping the choices makes it the accepted state. */
function ToolChangesReview({
  changes,
  tools,
  busy,
  error,
  onCancel,
  onKeep,
}: {
  changes: McpToolChanges
  tools: McpConnectorInspection['tools']
  busy: boolean
  error: string | null
  onCancel: () => void
  onKeep: (catalogRevision: string) => void
}) {
  useLanguage()
  const listed = (title: string, names: string[]) =>
    names.length > 0 && (
      <section className="flex min-w-0 flex-col gap-1.5">
        <h4 className="m-0 text-control font-medium">{title}</h4>
        {names.map((name) => {
          const tool = tools.find((item) => item.name === name)
          const inputs = Object.keys((tool?.inputSchema.properties as object | undefined) ?? {})
          return (
            <div key={name} className="min-w-0 rounded-(--radius-row) px-2.5 py-2 shadow-[inset_0_0_0_1px_var(--line)]">
              <span className="font-mono text-caption">{name}</span>
              {tool?.description && (
                <p className="m-0 max-h-32 overflow-y-auto text-caption whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">
                  {tool.description}
                </p>
              )}
              {inputs.length > 0 && (
                <p className="m-0 text-caption text-(--text-3) [overflow-wrap:anywhere]">
                  {t('Takes {0}', { 0: inputs.join(', ') })}
                </p>
              )}
            </div>
          )
        })}
      </section>
    )
  return (
    <Dialog
      title={t('Review changed tools')}
      confirmLabel={t('Keep my choices')}
      busy={busy}
      leavable
      error={error}
      onConfirm={() => onKeep(changes.catalogRevision)}
      onCancel={onCancel}
    >
      <div className="flex min-w-0 flex-col gap-3">
        <p className="m-0 text-control text-muted-foreground">
          {t(
            'Changed tools follow each thread’s access mode until you keep them. New tools stay off; turn them on in the list of tools.',
          )}
        </p>
        {listed(t('Changed'), changes.changed)}
        {listed(t('New'), changes.added)}
        {changes.removed.length > 0 && (
          <p className="m-0 text-caption text-muted-foreground [overflow-wrap:anywhere]">
            {t('No longer there: {0}', { 0: changes.removed.join(', ') })}
          </p>
        )}
      </div>
    </Dialog>
  )
}

/**
 * One server, beside the list: whether it is on, which agents use it and where, and its tools, each following the
 * thread's access mode, always allowed, or left off. Check connection reads the tools again from the server.
 */
export function McpServerDetail({
  entry,
  entries,
  sync,
  projects,
  chatApps,
  busy,
  error,
  told,
  canAdminister,
  accessModes,
  onChanged,
  logins,
  loginsOf,
  found,
  signingIn,
  onClose,
  onEdit,
  onSignIn,
  onSignInAccount,
  onCancelSignIn,
  onPasteAddress,
  onApply,
  onTurnOnWaiting,
  onStopSharing,
  onAct,
  onEnabled,
  onUse,
  onRemove,
}: {
  entry: Entry
  /** Every server, for the accounts identities have on this one. */
  entries: Entry[]
  sync: ReturnType<typeof useToolSync>['status']
  projects: Project[]
  chatApps: ChatAppChoice[]
  busy: string | null
  error: string | null
  told: (id: string, text: string) => Promise<boolean>
  canAdminister: boolean
  /** The host lets tools follow the access mode; an older one asks on every call. */
  accessModes: boolean
  /** Reads the servers again after a change made here. */
  onChanged: () => void
  logins: { provider: AgentProvider; accountId: string }[]
  /** Each agent's logins; undefined on a host that keeps no choice of them. */
  loginsOf?: LoginNames
  /** The same server in the person's own files, when it is there. */
  found?: FoundMcpServer
  signingIn: boolean
  onClose: () => void
  onEdit: () => void
  onSignIn: () => void
  onSignInAccount: (connection: McpConnectorConnection) => void
  onCancelSignIn: () => void
  /** Set while this server's sign-in is open here but returns to another computer. */
  onPasteAddress?: (address: string) => void
  onApply: (choices: Record<string, McpConnectorToolChoice>) => void
  /** Gives the logins that lack it the tools the others have, each following the access mode. */
  onTurnOnWaiting: (waiting: { provider: AgentProvider; accountId: string }[]) => void
  onStopSharing: (key: string) => void
  /** Runs a change to this server, showing it as busy and any failure beside it. */
  onAct: (work: () => Promise<unknown>) => void
  onEnabled: (enabled: boolean) => void
  onUse: (use: UseChoice) => void
  onRemove: () => void
}) {
  useLanguage()
  const { invoke } = useHost()
  const { connection } = entry
  const elsewhere = useRemoveElsewhere(`mcp:${connection.name}`, sync)
  const [inspection, setInspection] = useState<McpConnectorInspection | null>(null)
  const tools = inspection?.tools ?? null
  /** The tools under review, by their catalog: another change closes it, so nothing unseen is kept. */
  const [reviewing, setReviewing] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const working = busy === connection.id
  const [checkError, setCheckError] = useState<string | null>(null)
  const [choices, setChoices] = useState<Record<string, McpConnectorToolChoice>>({})
  // A choice made for a tool as it was says nothing about it once the server changed it.
  const changedTools = entry.changes?.changed.join('\n') ?? ''
  useEffect(() => {
    const changed = changedTools.split('\n')
    setChoices((all) => Object.fromEntries(Object.entries(all).filter(([name]) => !changed.includes(name))))
  }, [changedTools])
  // One choice covers them all, so the list opens only when asked; a server not on yet shows what it would get.
  const [showTools, setShowTools] = useState(!entry.granted?.length || !accessModes)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const granted = entry.granted?.[0]
  const problem = mcpProblemView(entry, t)
  const check = useCallback(async () => {
    const first = logins[0]
    if (!first) {
      setCheckError(t('No agent this server is offered to is signed in here.'))
      return
    }
    setChecking(true)
    setCheckError(null)
    try {
      const found = await invoke('mcpConnectors.check', connection.id, {
        ...first,
        projectId: connection.scope.hostWide ? null : (connection.scope.projectIds[0] ?? null),
      })
      setInspection(found)
      return found
    } catch (reason) {
      const text = errorText(reason)
      if (!(await told(connection.id, text))) setCheckError(text)
    } finally {
      setChecking(false)
    }
  }, [invoke, connection, logins, told])
  // One being connected already refuses a second check, so opened then, its tools are read once that ends.
  const opening = useRef(true)
  useEffect(() => {
    if (!opening.current || entry.status === 'connecting' || working) return
    opening.current = false
    if (connection.enabled && entry.status !== 'sign-in-required') void check()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- checks once when the server's details open
  }, [entry.status, working])
  // Signed in again: its tools are read without another press.
  const waited = useRef(false)
  useEffect(() => {
    if (entry.status === 'sign-in-required') waited.current = true
    else if (waited.current && entry.status === 'not-connected') {
      waited.current = false
      if (entry.granted?.length) void check()
    }
  }, [entry.status, entry.granted, check])
  // A server copied from another host starts on that host's choices, the rest off.
  const asThere = sync?.asThere[connection.id]
  const current = (name: string): McpConnectorToolChoice =>
    choices[name] ??
    (!granted && asThere ? (asThere[name] ?? 'off') : savedToolChoice(name, granted && [granted], entry.off))
  /** Opens the review on the tools as they are now, reading them first when the page has older ones. */
  const review = async () => {
    const seen = inspection?.catalogRevision === entry.changes?.catalogRevision ? inspection : await check()
    if (!seen) return
    if (seen !== inspection) onChanged()
    setReviewing(seen.catalogRevision)
  }
  const agents = [...new Set((entry.granted ?? []).map((login) => login.provider))]
  const waiting = loginsWaiting(entry.granted, logins)
  const waitingNames = waiting.map(
    (login) =>
      loginsOf?.[login.provider]?.find((item) => item.id === login.accountId)?.name ?? providerName(login.provider),
  )
  // Its own words about why it does not work, read only when there is something to explain; an older host has none.
  const [output, setOutput] = useState<string[]>([])
  const explain = !!problem && connection.transport.type === 'stdio' && canAdminister
  useEffect(() => {
    if (!explain) return
    let current = true
    void invoke('mcpConnectors.output', connection.id).then(
      (lines) => current && setOutput(lines),
      () => {},
    )
    return () => {
      current = false
    }
  }, [explain, invoke, connection.id, entry.checkedAt])
  const ownCopy = ownCopyText(found, t)
  const several = connection.scope.projectIds.length > 1
  const full =
    connection.transport.type === 'http'
      ? connection.transport.url
      : [connection.transport.command, ...connection.transport.args].join(' ')
  // A command reads by its name and an address by its host, the part that fits; the whole is on hover.
  const shown =
    connection.transport.type === 'http'
      ? mcpServerHost(connection)
      : [connection.transport.command.split(/[\\/]/).pop(), ...connection.transport.args].join(' ')
  const fixes: Record<McpProblemAction, { label: string; run: () => void }> = {
    'sign-in': { label: t('Sign in'), run: onSignIn },
    // One no agent has yet was being turned on; one they have is only read again.
    'try-again': { label: t('Try again'), run: () => (granted ? void check() : onEnabled(true)) },
    edit: { label: t('Edit'), run: onEdit },
    'use-address': {
      label: t('Use this address'),
      run: () => {
        const moved = movedMcpServer(entry)
        if (moved) onAct(() => invoke('mcpConnectors.save', moved, connection.id))
      },
    },
    connector: {
      label: t('Manage connectors'),
      run: () => entry.connector && openToolSettings('connectors', entry.connector.id),
    },
  }
  const fix = problem?.action ? fixes[problem.action] : null
  return (
    <aside
      aria-label={displayName(connection.name)}
      className="server-detail flex min-w-0 flex-col gap-2.5 pt-3 pb-4 pl-4"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <ExtensionIcon
          name={connection.name}
          icon={brandOf(connection.name) ? undefined : iconOf(connection.transport)}
          size={32}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <h3 className="m-0 truncate text-[length:var(--font-large)] font-semibold">{displayName(connection.name)}</h3>
          <p className="m-0 flex min-w-0 items-center gap-1.5 text-caption text-(--text-3)">
            <span className="truncate font-mono" title={full}>
              {shown}
            </span>
            {entry.connector && <span className="flex-none">· {displayName(entry.connector.name)}</span>}
          </p>
        </div>
        {entry.connector ? (
          // What it runs comes from the connector, so removing or changing it happens there.
          <Button
            size="sm"
            variant="ghost"
            title={connectorOwns(entry.connector.name)}
            onClick={() => openToolSettings('connectors', entry.connector!.id)}
          >
            <Plug size={13} />
            {t('Manage connectors')}
          </Button>
        ) : (
          <>
            <Button size="sm" variant="ghost" disabled={!canAdminister} onClick={onEdit}>
              {t('Edit')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="text-bad hover:text-bad"
              disabled={!canAdminister}
              onClick={() => setConfirmRemove(true)}
            >
              {t('Remove')}
            </Button>
          </>
        )}
        <Button
          size="icon-sm"
          variant="ghost"
          className="size-6 flex-none"
          aria-label={t('Close details')}
          onClick={onClose}
        >
          <X size={14} />
        </Button>
      </div>
      {!entry.connector && !connection.split && <AvailableOn toolKey={`mcp:${connection.name}`} status={sync} />}
      {!!entry.needs?.length && (
        <NeededKeys
          connection={connection}
          needs={entry.needs}
          disabled={!canAdminister || busy !== null}
          onAct={onAct}
          {...(connection.transport.type === 'http' ? { onSignIn } : {})}
        />
      )}
      <div className="flex flex-col gap-1.5 rounded-(--radius-row) px-2.5 py-2 shadow-[inset_0_0_0_1px_var(--line)]">
        <div className="flex min-h-[22px] items-center gap-2">
          <span className="flex min-w-0 flex-1 items-center gap-1.5 text-control text-foreground">
            {connection.enabled &&
              !problem &&
              agents.map((provider) => <ProviderIcon key={provider} provider={provider} size={13} />)}
            {!connection.enabled
              ? t('Off')
              : problem
                ? problem.state
                : agents.length
                  ? agents.length === AGENT_PROVIDERS.length
                    ? t('On for every agent')
                    : t('On for {0}', { '0': agents.map(providerName).join(', ') })
                  : t('Not on yet')}
          </span>
          <Switch
            aria-label={t('Use {name}', { name: connection.name })}
            checked={mcpServerIsOn(entry)}
            disabled={!canAdminister || busy !== null}
            onCheckedChange={onEnabled}
          />
        </div>
        {problem && (
          <div role="status" className="flex items-center justify-between gap-3 pb-1 text-caption">
            <span className="min-w-0 text-muted-foreground">{problem.text}</span>
            {fix && (
              <Button
                size="sm"
                variant="outline"
                className="flex-none"
                disabled={!canAdminister || checking || working}
                onClick={fix.run}
              >
                {fix.label}
              </Button>
            )}
          </div>
        )}
        {connection.enabled && entry.turnOnAgain && (
          <span className="text-caption text-(--text-3)">
            {t('Its address or command changed, so its tools have to be turned on again.')}
          </span>
        )}
        {connection.enabled && !problem && entry.offersSignIn && !signingIn && (
          <div className="flex items-center justify-between gap-3">
            <span className="min-w-0 text-caption text-(--text-3)">
              {t('It works without signing in. With your account it may offer more.')}
            </span>
            <Button size="sm" variant="ghost" disabled={!canAdminister || busy !== null} onClick={onSignIn}>
              {t('Sign in')}
            </Button>
          </div>
        )}
        {connection.enabled && entry.changes && (
          <div className="flex items-center justify-between gap-3">
            <span className="min-w-0 text-caption text-(--text-3) [overflow-wrap:anywhere]">
              {toolChangesText(entry.changes, t)}
            </span>
            <Button
              size="sm"
              variant="outline"
              className="flex-none"
              disabled={!canAdminister || busy !== null || checking}
              onClick={() => void review()}
            >
              {t('Review')}
            </Button>
          </div>
        )}
        {explain && output.length > 0 && (
          <div className="flex min-w-0 flex-col gap-1 pb-1">
            <span className="text-caption text-(--text-3)">{t('What the command wrote last')}</span>
            <pre
              tabIndex={0}
              aria-label={t('What the command wrote last')}
              className="m-0 max-h-40 overflow-y-auto rounded-(--radius-row) bg-fill-hover px-2 py-1.5 font-mono text-micro whitespace-pre-wrap [overflow-wrap:anywhere]"
            >
              {output.join('\n')}
            </pre>
          </div>
        )}
        {!connection.enabled && entry.reason && <span className="text-caption text-(--text-3)">{t(entry.reason)}</span>}
        {connection.enabled && waiting.length > 0 && (
          <div className="flex items-center justify-between gap-3">
            <span className="min-w-0 text-caption text-(--text-3) [overflow-wrap:anywhere]">
              {t('Not turned on yet for {0}', { 0: waitingNames.join(', ') })}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={!canAdminister || busy !== null}
              onClick={() => onTurnOnWaiting(waiting)}
            >
              {t('Turn on')}
            </Button>
          </div>
        )}
        <UseFor
          value={{
            providers: AGENT_PROVIDERS.filter((provider) => connection.providers.includes(provider)),
            ...(connection.logins ? { logins: connection.logins } : {}),
            ...placeOfScope(connection.scope),
          }}
          onChange={onUse}
          projects={projects}
          chatApps={chatApps}
          disabled={!canAdminister || busy !== null}
          agentsLocked={!!entry.connector}
          {...(loginsOf ? { loginsOf } : {})}
          {...(entry.connector
            ? { placeLocked: connectorOwns(entry.connector.name) }
            : several
              ? {
                  placeLocked: t('Used in {0} repositories. Change them with Edit.', {
                    0: connection.scope.projectIds.length,
                  }),
                }
              : {})}
        />
        {ownCopy && <p className="m-0 text-caption text-(--text-3)">{ownCopy}</p>}
      </div>
      {found?.shared && (
        <div className="flex items-center justify-between gap-3 rounded-(--radius-row) px-2.5 py-2 text-caption shadow-[inset_0_0_0_1px_var(--line)]">
          <span className="text-muted-foreground">
            {t('Its earlier shared copy keeps working until you turn this one on.')}
          </span>
          <Button
            size="sm"
            variant="ghost"
            disabled={!canAdminister || busy !== null}
            onClick={() => onStopSharing(found.key)}
          >
            {t('Stop sharing')}
          </Button>
        </div>
      )}
      {signingIn && (
        <div className="flex items-center justify-between gap-3 text-caption text-muted-foreground">
          <span role="status">{t('Waiting for sign-in in your browser…')}</span>
          <Button size="sm" variant="ghost" onClick={onCancelSignIn}>
            {t('Cancel sign-in')}
          </Button>
        </div>
      )}
      {onPasteAddress && <PasteSignInAddress onSubmit={onPasteAddress} />}
      <ServerAccounts
        entry={entry}
        entries={entries}
        disabled={!canAdminister || busy !== null}
        onAct={onAct}
        onSignIn={onSignInAccount}
      />
      <div className="mt-0.5 flex items-center gap-2">
        <Button
          size="sm"
          variant="ghost"
          className="-ml-2 gap-1.5"
          aria-expanded={showTools}
          disabled={!tools}
          onClick={() => setShowTools(!showTools)}
        >
          <ChevronRight size={12} className={showTools && tools ? 'rotate-90' : undefined} aria-hidden />
          {t('Tools')}
          {tools && <span className="text-micro font-medium text-(--text-3) tabular-nums">{tools.length}</span>}
        </Button>
        <span className="min-w-0 flex-1" />
        <Button size="sm" variant="outline" disabled={checking || !connection.enabled} onClick={() => void check()}>
          <RefreshIcon busy={checking} />
          {t('Check connection')}
        </Button>
      </div>
      {accessModes && (
        <ToolsChoice
          entries={[entry]}
          disabled={!canAdminister || busy !== null}
          onChanged={() => {
            // What was drafted for single tools is replaced, except those turned off.
            setChoices((all) => Object.fromEntries(Object.entries(all).filter(([, choice]) => choice === 'off')))
            onChanged()
          }}
        />
      )}
      {checkError ? (
        <p role="alert" className="m-0 text-caption text-bad">
          {checkError}
        </p>
      ) : problem && !entry.problem?.moreAccess ? null : !tools ? (
        <p className="m-0 text-caption text-(--text-3)">
          {checking ? t('Connecting…') : t('Check the connection to see its tools.')}
        </p>
      ) : !showTools ? null : (
        <>
          <ul
            className={`m-0 flex max-h-[420px] list-none flex-col overflow-y-auto p-0 ${SCROLL_IN_MARGIN}`}
            aria-label={t('Tools')}
          >
            {tools.map((tool) => (
              <li key={tool.name} className="flex h-[30px] flex-none items-center gap-2">
                <span
                  className="min-w-0 flex-1 truncate font-mono text-caption text-foreground"
                  title={tool.description || undefined}
                >
                  {tool.name}
                </span>
                <SegmentedControl
                  size="sm"
                  aria-label={t('{0}: when it runs', { '0': tool.name })}
                  value={[current(tool.name)]}
                  onValueChange={(values) =>
                    values[0] && setChoices({ ...choices, [tool.name]: values[0] as McpConnectorToolChoice })
                  }
                >
                  <SegmentedItem
                    value="ask"
                    className={TOOL_CHOICE_CLASS}
                    title={accessModes ? t('Follow access mode') : t('Asks you before each call')}
                  >
                    {accessModes ? t('Follow') : t('Ask')}
                  </SegmentedItem>
                  <SegmentedItem
                    value="allow"
                    className={TOOL_CHOICE_CLASS}
                    title={accessModes ? t('Always allow') : t('Runs without asking')}
                  >
                    {t('Allow')}
                  </SegmentedItem>
                  <SegmentedItem value="off" className={TOOL_CHOICE_CLASS} title={t('Agents do not get it')}>
                    {t('Off')}
                  </SegmentedItem>
                </SegmentedControl>
              </li>
            ))}
          </ul>
          <p className="m-0 border-t border-line pt-1 text-caption text-(--text-3)">
            {accessModes
              ? t(
                  'Follow uses the thread’s access mode, so Full access never asks. Allow runs without asking in every mode. Off hides it.',
                )
              : t('Ask asks before each call, Allow runs without asking, Off hides it.')}
          </p>
        </>
      )}
      <SafetyCheck
        target={{
          kind: 'mcp',
          connectionId: connection.id,
          ...(tools
            ? {
                tools: tools.slice(0, 300).map((tool) => ({
                  name: tool.name.slice(0, 200),
                  ...(tool.description ? { description: tool.description.slice(0, 4000) } : {}),
                })),
              }
            : {}),
        }}
        disabled={checking}
      />
      {error && (
        <p role="alert" className="m-0 text-caption text-bad">
          {error}
        </p>
      )}
      {/* The tool choices are a draft until applied: Save keeps them, Turn on gives a new server its first ones. */}
      <div className="flex justify-end">
        <Button
          size="sm"
          variant="default"
          disabled={!canAdminister || !connection.enabled || !tools?.length || working}
          // Only what was chosen here is sent for a server that is on, so nothing else counts as looked at.
          onClick={() =>
            onApply(
              granted ? choices : Object.fromEntries((tools ?? []).map((tool) => [tool.name, current(tool.name)])),
            )
          }
        >
          {working && <LoadingIcon />}
          {granted ? t('Save') : t('Turn on')}
        </Button>
      </div>
      {entry.changes && reviewing === entry.changes.catalogRevision && (
        <ToolChangesReview
          changes={entry.changes}
          tools={tools ?? []}
          busy={working}
          error={error}
          onCancel={() => setReviewing(null)}
          onKeep={(catalogRevision) =>
            onAct(async () => {
              await invoke('mcpConnectors.acceptChanges', connection.id, catalogRevision)
              setReviewing(null)
            })
          }
        />
      )}
      {confirmRemove && (
        <Dialog
          title={t('Remove {name}?', { name: connection.name })}
          confirmLabel={t('Remove')}
          danger
          busy={working}
          leavable
          onCancel={() => setConfirmRemove(false)}
          onConfirm={() => void elsewhere.before().then(onRemove)}
        >
          <p className="m-0 text-control">
            {t('Agents lose its tools, and its saved sign-in is deleted from this host.')}
          </p>
          <RemoveElsewhere control={elsewhere} />
        </Dialog>
      )}
    </aside>
  )
}
