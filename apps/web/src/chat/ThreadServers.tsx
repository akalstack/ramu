import { useQuery } from '@tanstack/react-query'
import { Server, Unplug } from '@/icons'
import { serverUrl, type ThreadServer } from '@ramu/shared/servers'
import { Button } from '@/components/desktop-button'
import { ComposerTraySection, TRAY_LIST_CLASS, TrayNote, TrayRow } from '../composer/ComposerTraySection'
import { ramu } from '../ipc'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'
import { useComputers } from '../workspace/computers'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'
import { notifyError } from './Notifications'
import { serversPollMs } from './serversPoll'

/** The servers a thread's work is listening on, read only while its chat is on screen. */
export function useThreadServers(taskId: string | undefined, visible = true) {
  const { id: hostId, invoke, status } = useHost()
  const query = useQuery({
    queryKey: ['servers', hostId, taskId],
    queryFn: () => invoke('servers.list', taskId),
    enabled: !!taskId && visible && status === 'connected',
    refetchInterval: () => serversPollMs(document.hasFocus()),
    retry: false,
  })
  // Build daemons are not servers to open; Resources lists them, and Ramu stops them once the thread rests.
  const servers = (query.data ?? []).filter((server) => !server.daemon)
  const stop = async (server: ThreadServer) => {
    try {
      await invoke('servers.stop', server.taskId, server.pid, server.port)
    } catch (error) {
      notifyError(errorText(error))
    }
    void query.refetch()
  }
  return { hostId, servers, stop }
}

/** Opens a server in the thread's browser pane; with ⌘ or Ctrl, in the person's own browser when the host is this device. */
export function useOpenServer(hostId: string) {
  const ws = useWorkspace()
  const local = useComputers()?.current === hostId
  return {
    local,
    open: (server: ThreadServer, external: boolean) => {
      const url = serverUrl(server)
      if (external && local) void ramu.invoke('app.openExternal', url).catch((error) => notifyError(errorText(error)))
      else ws.openView(server.taskId, { kind: 'browser', url })
    },
  }
}

/** What started it and what it runs, such as "npm run dev · node". */
export const serverOrigin = (server: ThreadServer) =>
  [server.owner.kind === 'agent' ? t('Agent') : server.owner.name, server.process].filter(Boolean).join(' · ')

function ServerRow({
  server,
  local,
  onOpen,
  onStop,
}: {
  server: ThreadServer
  local: boolean
  onOpen: (server: ThreadServer, external: boolean) => void
  onStop: (server: ThreadServer) => void
}) {
  const address = serverUrl(server).replace('http://', '')
  const Lead = server.web ? Server : Unplug
  return (
    <TrayRow
      lead={<Lead size={14} />}
      // What is running names the row and its address sits under it, so two dev servers read apart at a glance.
      title={serverOrigin(server) || address}
      tooltip={
        server.web
          ? `${address}\n${local ? t('Open in the browser pane. ⌘-click for your browser.') : t('Open in the browser pane.')}`
          : `${address}\n${t('Not a web page')}`
      }
      detail={
        <>
          {address}
          {server.orphaned && <span className="text-need"> · {t('Outlived what started it')}</span>}
        </>
      }
      disabled={!server.web}
      label={t('Open')}
      onClick={(event) => onOpen(server, event.metaKey || event.ctrlKey)}
      onAuxClick={(event) => {
        if (event.button === 1) onOpen(server, true)
      }}
      actions={
        <Button variant="ghost" size="xs" aria-label={t('Stop {0}', { 0: address })} onClick={() => onStop(server)}>
          {t('Stop')}
        </Button>
      }
    />
  )
}

/** The thread's servers as a tray section, beside its background commands; shown while there are some. */
export function ThreadServersSection({ state }: { state: ReturnType<typeof useThreadServers> }) {
  useLanguage()
  const { local, open } = useOpenServer(state.hostId)
  return (
    <ComposerTraySection
      aria-label={t('Running apps')}
      title={t('Running apps')}
      count={state.servers.length}
      icon={<Server />}
    >
      {!state.servers.length && <TrayNote>{t('Nothing in this thread is listening now.')}</TrayNote>}
      <ul className={TRAY_LIST_CLASS}>
        {state.servers.map((server) => (
          <ServerRow
            key={`${server.pid}:${server.port}`}
            server={server}
            local={local}
            onOpen={open}
            onStop={(entry) => void state.stop(entry)}
          />
        ))}
      </ul>
    </ComposerTraySection>
  )
}
