import { useCallback, useEffect, useRef, useState } from 'react'
import { repeat } from '@ramu/shared/repeat'
import { mcpSignInOutcome, mcpStatusLabel } from '@ramu/shared/mcp'
import type { AgentMcpStatus } from '@ramu/shared/types'
import { Dialog } from '../../../Menu'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import { ramu } from '../../../ipc'
import { Settings } from '@/icons'
import { RefreshIcon } from '@/components/refresh-icon'
import { useHost } from '../../../workspace/HostProvider'
import { useHostRuntime } from '../../../workspace/workspace'
import { openToolSettings } from '../../../connectors/openToolSettings'
import { t, useLanguage } from '../../../i18n'
import { errorText } from '../../../lib/errors'
import { AgentSetupSection } from './AgentSetupSection'

/** An empty or unsupported state, in the same dashed panel Settings uses for an empty list. */
const EMPTY =
  'm-0 rounded-(--radius-m) border border-dashed border-(--line) px-3 py-4 text-center text-caption text-muted-foreground'

/** A server's state at a glance: ready, waiting on the person, broken, or nothing to say yet. */
const dot = (status: string) =>
  status === 'connected'
    ? 'bg-(--ok)'
    : status === 'needs-auth' || status === 'pending' || status === 'connecting'
      ? 'bg-(--need)'
      : status === 'failed'
        ? 'bg-(--bad)'
        : 'bg-(--line-2)'

export function McpStatusDialog({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  useLanguage()
  const { invoke, isLocal, id: hostId } = useHost()
  const { on } = useHostRuntime()
  const [status, setStatus] = useState<AgentMcpStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const revision = useRef(0)
  const load = useCallback(async (): Promise<AgentMcpStatus | undefined> => {
    const request = ++revision.current
    setBusy(true)
    setError(null)
    try {
      const next = await invoke('agent.mcpStatus', sessionId)
      if (revision.current === request) setStatus(next)
      return next
    } catch (reason) {
      if (revision.current === request) setError(errorText(reason))
    } finally {
      if (revision.current === request) setBusy(false)
    }
  }, [invoke, sessionId])
  const invalidate = useCallback(() => {
    revision.current++
  }, [])
  useEffect(() => {
    void load()
    return invalidate
  }, [load, invalidate])
  // The host says when this thread's connections change, such as a sign-in finishing from another device.
  useEffect(
    () =>
      on('agent:mcp', (change) => {
        if (change.sessionId === sessionId) void load()
      }),
    [on, sessionId, load],
  )
  const reconnect = async (name?: string) => {
    const request = ++revision.current
    setBusy(true)
    setError(null)
    try {
      if (name === undefined) await invoke('agent.reloadMcp', sessionId)
      else await invoke('agent.reconnectMcp', sessionId, name)
      if (revision.current === request) await load()
    } catch (reason) {
      if (revision.current === request) setError(errorText(reason))
    } finally {
      if (revision.current === request) setBusy(false)
    }
  }
  // A sign-in under way: its page is open in the browser. From another device the page cannot return to the host,
  // so the address it ended on is pasted here instead.
  const [signingIn, setSigningIn] = useState<{ name: string; paste: boolean; finishing?: boolean } | null>(null)
  const [returned, setReturned] = useState('')
  const signIn = async (name: string) => {
    setBusy(true)
    setError(null)
    try {
      const started = await invoke('agent.signInMcp', sessionId, name)
      if (!started.authUrl) return void (await load())
      await ramu.invoke('app.openExternal', started.authUrl)
      setReturned('')
      setSigningIn({ name, paste: started.returnsToHost && !isLocal })
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setBusy(false)
    }
  }
  const finishSignIn = async () => {
    if (!signingIn) return
    const { name } = signingIn
    setBusy(true)
    setError(null)
    setSigningIn({ name, paste: false, finishing: true })
    try {
      await invoke('agent.finishMcpSignIn', sessionId, name, returned.trim())
      const next = await load()
      const outcome = mcpSignInOutcome(next, name)
      if (outcome !== 'connecting') setSigningIn(null)
      if (outcome === 'needs-auth') setError(t('Signing in did not finish. Try again.'))
    } catch (reason) {
      setSigningIn({ name, paste: true })
      setError(errorText(reason))
    } finally {
      setBusy(false)
    }
  }
  // While the page is open, the status is read again every few seconds, so the server turns ready once signed in.
  const signingName = signingIn?.name
  useEffect(() => {
    if (!signingName) return
    const stop = repeat(load, 3000)
    const give = setTimeout(() => setSigningIn(null), 5 * 60_000)
    return () => {
      stop()
      clearTimeout(give)
    }
  }, [signingName, load])
  useEffect(() => {
    if (signingName && mcpSignInOutcome(status, signingName) === 'done') setSigningIn(null)
  }, [signingName, status])
  const label = (value: string) => t(mcpStatusLabel(value))
  // What the status can and cannot tell, said once in a quiet line instead of a paragraph per caveat.
  const notes = status?.supported
    ? [
        status.source === 'configuration'
          ? t('Showing workspace MCP configuration. This runtime does not expose live connection status.')
          : !status.live
            ? t('Last reported status. Send a message to start or reconnect this thread.')
            : null,
        status.canReload ? t('Reloaded MCP configuration applies on the next turn.') : null,
      ].filter((note): note is string => Boolean(note))
    : []
  return (
    <Dialog
      title={t('MCP servers')}
      confirmLabel={t('Close')}
      cancellable={false}
      onConfirm={onClose}
      onCancel={onClose}
      error={error}
      footerLeading={
        <Button
          variant="ghost"
          className="mr-auto"
          onClick={() => {
            onClose()
            openToolSettings('mcp', undefined, hostId)
          }}
        >
          <Settings size={14} />
          {t('MCP servers')}
        </Button>
      }
      extraActions={
        <>
          {status?.canReload && (
            <Button variant="secondary" disabled={busy} onClick={() => void reconnect()}>
              {t('Reload MCP servers')}
            </Button>
          )}
          <Button variant="secondary" disabled={busy} onClick={() => void load()}>
            <RefreshIcon busy={busy} />
            {t('Refresh')}
          </Button>
        </>
      }
    >
      <div aria-busy={busy} className="flex flex-col gap-3">
        {!status && busy && (
          <p role="status" className="m-0 text-caption text-muted-foreground">
            {t('Checking MCP connections…')}
          </p>
        )}
        {status && !status.supported && (
          <p className={EMPTY}>{t('This provider does not expose MCP connection status yet.')}</p>
        )}
        {status?.supported && (
          <>
            {notes.length > 0 && <p className="m-0 text-caption text-muted-foreground">{notes.join(' ')}</p>}
            {!status.servers.length ? (
              <p className={EMPTY}>{t('No MCP servers reported yet. Start the thread, then refresh.')}</p>
            ) : (
              <ul className="m-0 flex list-none flex-col overflow-hidden rounded-(--radius-m) bg-fill p-0">
                {status.servers.map((server) => (
                  <li
                    key={server.name}
                    className="flex flex-col gap-1 px-3 py-2.5 [&+&]:border-t [&+&]:border-(--line)"
                  >
                    <div className="flex items-center gap-2.5">
                      <span aria-hidden className={`size-2 flex-none rounded-full ${dot(server.status)}`} />
                      <span className="min-w-0 flex-1">
                        <strong className="block truncate font-medium text-foreground">{server.name}</strong>
                        <span className="block text-caption text-muted-foreground">
                          {label(server.status)}
                          {server.toolCount !== undefined && ` · ${t('{0} tools', { '0': server.toolCount })}`}
                        </span>
                      </span>
                      {status.live && status.canAuthenticate && server.status === 'needs-auth' ? (
                        <Button variant="secondary" size="sm" disabled={busy} onClick={() => void signIn(server.name)}>
                          {t('Sign in')}
                        </Button>
                      ) : (
                        status.live &&
                        status.canReconnect &&
                        (server.status === 'failed' || server.status === 'needs-auth') && (
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={busy}
                            onClick={() => void reconnect(server.name)}
                          >
                            {t('Reconnect')}
                          </Button>
                        )
                      )}
                    </div>
                    {server.status === 'needs-auth' && signingIn?.name !== server.name && (
                      <p className="m-0 pl-[18px] text-caption text-muted-foreground">
                        {status.live && status.canAuthenticate
                          ? t('Sign in opens the server’s page in your browser.')
                          : t('Authenticate this server in your provider, then refresh.')}
                      </p>
                    )}
                    {signingIn?.name === server.name && (
                      <div className="flex flex-col gap-1.5 pl-[18px]">
                        <p role="status" className="m-0 text-caption text-muted-foreground">
                          {signingIn.finishing
                            ? t('Signing in…')
                            : signingIn.paste
                              ? t('After you allow access, copy the address your browser ended on and paste it here.')
                              : t('Finish signing in in your browser. This updates when it is done.')}
                        </p>
                        {signingIn.paste && (
                          <form
                            className="flex items-center gap-2"
                            onSubmit={(event) => {
                              event.preventDefault()
                              void finishSignIn()
                            }}
                          >
                            <Input
                              className="min-w-0 flex-1"
                              value={returned}
                              placeholder="http://localhost:…"
                              aria-label={t('Address your browser ended on')}
                              onChange={(event) => setReturned(event.target.value)}
                            />
                            <Button type="submit" size="sm" disabled={busy || !returned.trim()}>
                              {t('Finish')}
                            </Button>
                          </form>
                        )}
                      </div>
                    )}
                    {server.error && <p className="m-0 pl-[18px] text-caption break-words text-bad">{server.error}</p>}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        <AgentSetupSection sessionId={sessionId} />
      </div>
    </Dialog>
  )
}
