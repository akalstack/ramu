import { useQuery } from '@tanstack/react-query'
import { Server, Unplug } from '@/icons'
import type { BackgroundCommand } from '@ramu/shared/chat/backgroundCommands'
import type { RunningServer } from '@ramu/shared/chat/runningWork'
import { threadServerGroups } from '@ramu/shared/resources'
import { serverName, serverUrl, type ThreadServer } from '@ramu/shared/servers'
import { Button } from '@/components/desktop-button'
import { TrayRow } from '../composer/ComposerTraySection'
import { ramu } from '../ipc'
import { errorText } from '../lib/errors'
import { shareRead } from '../lib/shareValues'
import { t } from '../i18n'
import { useComputers } from '../workspace/computers'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'
import { CommandStops } from './BackgroundCommands'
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
    structuralSharing: shareRead,
    retry: false,
  })
  // A build's own processes are not servers to open: they stand under their build, and Ramu stops them once the thread
  // rests.
  const { servers, daemons: helpers } = threadServerGroups(query.data ?? [])
  const stop = async (server: ThreadServer) => {
    try {
      await invoke('servers.stop', server.taskId, server.pid, server.port)
    } catch (error) {
      notifyError(errorText(error))
    }
    void query.refetch()
  }
  return { hostId, servers, helpers, stop }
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

/**
 * One server in the tray's Running card: what it is, its address, and Stop. One that a background command runs stands
 * for that command too, so its output and its own Stop are here as well.
 */
export function ServerRow({
  running: { server, command, stopsCommand },
  local,
  stale,
  readOnly,
  onOpen,
  onStop,
  onOpenOutput,
  onStopCommand,
}: {
  running: RunningServer
  local: boolean
  /** The host has not confirmed the command behind it, which then cannot be stopped. */
  stale: boolean
  readOnly: boolean
  onOpen: (server: ThreadServer, external: boolean) => void
  onStop: (server: ThreadServer) => void
  onOpenOutput: (command: BackgroundCommand) => void
  onStopCommand: (command: BackgroundCommand, force: boolean) => void
}) {
  const address = serverUrl(server).replace('http://', '')
  const Lead = server.web ? Server : Unplug
  return (
    <TrayRow
      lead={<Lead size={14} />}
      // What it is names the row (its page's title, script or program) and its address sits under it, so two dev
      // servers read apart at a glance.
      title={serverName(server) || address}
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
        <>
          {command && (
            <Button
              variant="ghost"
              size="sm"
              aria-label={`${t('Open output')}: ${command.name}`}
              title={command.name}
              onClick={() => onOpenOutput(command)}
            >
              {t('Output')}
            </Button>
          )}
          {!readOnly &&
            (command && stopsCommand ? (
              <CommandStops command={command} stale={stale} onStop={onStopCommand} />
            ) : (
              <Button
                variant="ghost"
                size="sm"
                aria-label={t('Stop {0}', { 0: address })}
                onClick={() => onStop(server)}
              >
                {t('Stop')}
              </Button>
            ))}
        </>
      }
    />
  )
}
