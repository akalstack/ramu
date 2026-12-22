import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, Lightbulb } from '@/icons'
import { RECOMMENDED_MCP_SERVERS, recommendedConnection } from '@ramu/shared/mcpCatalog'
import type { McpConnectorConnection } from '@ramu/shared/mcp'
import { AGENT_PROVIDERS } from '@ramu/shared/providers/providers'
import { reasonCopy, type ToolSuggestionView } from '@ramu/shared/toolSuggestions'
import { Button } from '@/components/desktop-button'
import { BrandIcon } from '@/components/brand-icon'
import { brandOf } from '@ramu/shared/brands'
import { openPlugin, reviewSkillInstall } from '../../../connectors/openToolSettings'
import { ipcQueryKeyOn } from '../../../dataQueries'
import { queryInvokerFor } from '../../../git/hostQuery'
import { t, useLanguage } from '../../../i18n'
import { useAdminister } from '../../../settings/administerNote'
import { ramu } from '../../../ipc'
import { errorText } from '../../../lib/errors'
import { useHostLogins } from '../../../connectors/hostLogins'
import { finishSignInFrom, PasteSignInAddress } from '../../../connectors/PasteSignInAddress'
import { useHost } from '../../../workspace/HostProvider'
import { useHostRuntime } from '../../../workspace/workspace'
import { CardActions, CardBody, CardHeader, TranscriptCard } from '../../../chat/TranscriptCard'
import { RESOLVED_TEXT_CLASS, ResolvedRequestRow, ResolvedSection } from './ResolvedRequestRow'

/**
 * A tool Ramu suggests from what this thread did: what it does, why, and the way to turn it on here or everywhere.
 * Turning it on is Settings' own path, so a skill opens its install review and a server asks for its sign-in.
 */
export function ToolSuggestionCard({ cardId }: { cardId: string }) {
  useLanguage()
  const host = useHost()
  const call = queryInvokerFor(host.id)
  const { on } = useHostRuntime()
  const query = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'toolSuggestions.get', cardId),
    queryFn: () => call('toolSuggestions.get', cardId),
  })
  const { refetch } = query
  useEffect(() => {
    // Turning the tool on in Customize, here or on another device, changes what the card shows.
    const stops = (['workspace:changed', 'mcp:changed'] as const).map((channel) => on(channel, () => void refetch()))
    return () => stops.forEach((stop) => stop())
  }, [on, refetch])
  return query.data ? <Suggestion view={query.data} onChange={() => void refetch()} /> : null
}

function Suggestion({ view, onChange }: { view: ToolSuggestionView; onChange: () => void }) {
  const administer = useAdminister()
  const { invoke, isLocal } = useHost()
  const loginsFor = useHostLogins()
  const [pasteFor, setPasteFor] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pendingSignIn = useRef<string | null>(null)
  const { card, status, canTurnOn, canAnswer } = view
  const server =
    card.tool.kind === 'mcp' ? RECOMMENDED_MCP_SERVERS.find((entry) => entry.name === card.tool.name) : null
  const run = useCallback(
    async (work: () => Promise<unknown>) => {
      setBusy(true)
      setError(null)
      try {
        await work()
      } catch (reason) {
        setError(errorText(reason))
      } finally {
        setBusy(false)
        onChange()
      }
    },
    [onChange],
  )
  /** Gives the server to every signed-in login, as Customize does once a server is added. */
  const giveToAgents = useCallback(
    async (connection: Pick<McpConnectorConnection, 'id' | 'providers'>) => {
      const logins = await loginsFor(connection)
      if (!logins.length) throw new Error(t('Sign in to an agent first, then turn this on again.'))
      await invoke('mcpConnectors.turnOn', connection.id, logins)
    },
    [invoke, loginsFor],
  )
  const turnOn = (projectId: string | null) =>
    run(async () => {
      if (card.tool.kind === 'skill') {
        reviewSkillInstall(card.tool.source, card.tool.name, projectId ?? undefined)
        return
      }
      if (!server) throw new Error(t('Ramu no longer lists this server.'))
      const saved = await invoke('mcpConnectors.save', recommendedConnection(server, projectId, [...AGENT_PROVIDERS]))
      // A server that signs in can't list its tools yet; the card offers Sign in next.
      await giveToAgents(saved).catch((reason) => {
        if (!server.signIn) throw reason
      })
    })
  const signIn = (connectionId: string) =>
    run(async () => {
      const started = await invoke('mcpConnectors.signIn', connectionId)
      if (started) {
        pendingSignIn.current = connectionId
        if (!isLocal) setPasteFor(connectionId)
        await ramu.invoke('app.openExternal', started.url)
      } else {
        const connection = (await invoke('mcpConnectors.status')).connections.find(
          (entry) => entry.connection.id === connectionId,
        )?.connection
        if (connection) await giveToAgents(connection).catch(() => {})
      }
    })
  const finish = useCallback(
    (connectionId: string) =>
      run(async () => {
        const connection = (await invoke('mcpConnectors.status')).connections.find(
          (entry) => entry.connection.id === connectionId,
        )?.connection
        if (!connection) throw new Error(t('That MCP server is no longer here.'))
        await giveToAgents(connection)
      }),
    [giveToAgents, invoke, run],
  )
  useEffect(() => {
    if (pendingSignIn.current && status.state === 'added' && status.connectionId === pendingSignIn.current) {
      pendingSignIn.current = null
      void finish(status.connectionId)
    }
  }, [status, finish])
  const reason = reasonCopy(card.reason)
  // The agent's suggestion says where it thinks the tool belongs; that choice is the card's main button.
  const everywhereFirst = card.reason.kind === 'agent' && card.reason.scope === 'everywhere'
  const brand = brandOf(card.tool.name)
  const elsewhere = t(administer.note)
  const icon = (size: number, className = '') =>
    brand ? (
      <BrandIcon brand={brand} size={size} className={`flex-none ${className}`} />
    ) : (
      <Lightbulb size={size} className={`flex-none ${className}`} aria-hidden="true" />
    )
  // Turned on or hidden: one line like a tool row, opening to what the tool does and why it was suggested.
  if ((status.state === 'on' || status.state === 'dismissed') && !error)
    return (
      <ResolvedRequestRow
        openKey={`tool-suggestion:${card.id}`}
        icon={status.state === 'on' ? <Check size={13} className="text-ok" /> : icon(13)}
        text={`${status.state === 'on' ? t('On') : t('Hidden for this project')} · ${t('Suggested tool')}: ${card.title}`}
      >
        {card.description && (
          <ResolvedSection label={card.title} first>
            <p className={RESOLVED_TEXT_CLASS}>{card.description}</p>
          </ResolvedSection>
        )}
        <ResolvedSection label={t('Why')} first={!card.description}>
          <p className={RESOLVED_TEXT_CLASS}>{t(reason.text, reason.values)}</p>
        </ResolvedSection>
      </ResolvedRequestRow>
    )
  return (
    <TranscriptCard label={t('Suggested tool')}>
      <CardHeader
        icon={icon(16)}
        title={card.title}
        trailing={
          <span
            className={
              status.state === 'on'
                ? 'flex flex-none items-center gap-1 text-caption font-medium text-ok'
                : 'flex flex-none items-center gap-1 text-caption text-muted-foreground'
            }
          >
            {status.state === 'on' && <Check size={13} aria-hidden="true" />}
            {status.state === 'on'
              ? t('On')
              : status.state === 'dismissed'
                ? t('Hidden for this project')
                : t('Suggested tool')}
          </span>
        }
      />
      <CardBody>
        <div className="flex min-w-0 flex-col gap-1 pl-6">
          {card.description && <p className="m-0 text-control text-muted-foreground">{card.description}</p>}
          <p className="m-0 text-caption text-muted-foreground [overflow-wrap:anywhere]">
            {t(reason.text, reason.values)}
          </p>
          {status.state === 'sign-in' && (
            <p className="m-0 text-caption text-muted-foreground">
              {t('Sign in to {0} to finish turning it on.', { 0: card.title })}
            </p>
          )}
          {error && (
            <p role="alert" className="m-0 text-caption text-bad [overflow-wrap:anywhere] whitespace-pre-wrap">
              {error}
            </p>
          )}
          {canAnswer && !canTurnOn && status.state !== 'on' && status.state !== 'dismissed' && (
            <p className="m-0 text-caption text-muted-foreground">{elsewhere}</p>
          )}
        </div>
      </CardBody>
      {canAnswer && (
        <CardActions align="end">
          {status.state === 'open' && (
            <Button
              variant="ghost"
              size="xs"
              disabled={busy}
              onClick={() => void run(() => invoke('toolSuggestions.dismiss', card.id))}
            >
              {t('Not now')}
            </Button>
          )}
          {canTurnOn && status.state === 'open' && card.tool.kind === 'plugin' && (
            <Button variant="default" size="xs" disabled={busy} onClick={() => openPlugin(card.tool.name)}>
              {t('Review plugin')}
            </Button>
          )}
          {canTurnOn && status.state === 'open' && card.tool.kind !== 'plugin' && (
            <>
              <Button
                variant={everywhereFirst ? 'default' : 'secondary'}
                size="xs"
                disabled={busy}
                onClick={() => void turnOn(null)}
              >
                {t('Turn on everywhere')}
              </Button>
              <Button
                variant={everywhereFirst ? 'secondary' : 'default'}
                size="xs"
                disabled={busy}
                onClick={() => void turnOn(card.projectId)}
              >
                {t('Turn on for this project')}
              </Button>
            </>
          )}
          {canTurnOn && status.state === 'sign-in' && (
            <Button variant="default" size="xs" disabled={busy} onClick={() => void signIn(status.connectionId)}>
              {t('Sign in')}
            </Button>
          )}
          {canTurnOn && status.state === 'sign-in' && pasteFor === status.connectionId && (
            <div className="w-full">
              <PasteSignInAddress onSubmit={(address) => void run(() => finishSignInFrom(invoke, pasteFor, address))} />
            </div>
          )}
          {canTurnOn && status.state === 'added' && (
            <Button variant="default" size="xs" disabled={busy} onClick={() => void finish(status.connectionId)}>
              {t('Turn on')}
            </Button>
          )}
        </CardActions>
      )}
    </TranscriptCard>
  )
}
