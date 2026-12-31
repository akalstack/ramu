import type { BackgroundCommand } from '@ramu/shared/chat/backgroundCommands'
import { runningWork } from '@ramu/shared/chat/runningWork'
import { cn } from 'cn'
import { SquareTerminal } from '@/icons'
import { ComposerTraySection, TRAY_LIST_CLASS, TrayNote } from '../composer/ComposerTraySection'
import { t, useLanguage } from '../i18n'
import { CommandRow } from './BackgroundCommands'
import { ServerRow, useOpenServer, type useThreadServers } from './ThreadServers'

/**
 * What the thread keeps running, as one chip: its servers first, then its other background commands, whoever runs them,
 * shown while there are some, even once the agent is idle. A server and the command that runs it are one row.
 */
export function RunningSection({
  servers,
  commands,
  stale,
  error,
  readOnly = false,
  onOpen,
  onStop,
}: {
  servers: ReturnType<typeof useThreadServers>
  commands: readonly BackgroundCommand[]
  /** The host has not confirmed what Ramu runs, so commands show as last known and cannot be acted on. */
  stale: boolean
  error: string | null
  readOnly?: boolean
  onOpen: (command: BackgroundCommand) => void
  onStop: (command: BackgroundCommand, force: boolean) => void
}) {
  useLanguage()
  const { local, open } = useOpenServer(servers.hostId)
  const running = runningWork(servers.servers, commands, servers.helpers)
  const access = { stale, readOnly }
  // Two kinds in one card are told apart by a heading; one kind needs none.
  const headed = running.servers.length > 0 && running.commands.length > 0
  const groups = [
    {
      heading: t('Servers'),
      rows: running.servers.map((entry) => (
        <ServerRow
          key={entry.key}
          running={entry}
          local={local}
          {...access}
          onOpen={open}
          onStop={(server) => void servers.stop(server)}
          onOpenOutput={onOpen}
          onStopCommand={onStop}
        />
      )),
    },
    {
      heading: t('Commands'),
      rows: running.commands.map((entry) => (
        <CommandRow key={`${entry.kind}:${entry.id}`} command={entry} {...access} onOpen={onOpen} onStop={onStop} />
      )),
    },
  ].filter((group) => group.rows.length > 0)
  return (
    <ComposerTraySection aria-label={t('Running')} title={t('Running')} count={running.count} icon={<SquareTerminal />}>
      {stale && commands.length > 0 && <TrayNote>{t('Offline · last-known activity')}</TrayNote>}
      {error && <TrayNote tone="bad">{error}</TrayNote>}
      {groups.map(({ heading, rows }) => (
        <section key={heading} aria-label={heading}>
          {headed && (
            <h3 className="m-0 px-2 pt-1.5 pb-0.5 text-caption font-medium text-muted-foreground">{heading}</h3>
          )}
          {/* The card scrolls as a whole, so its lists do not scroll inside it. */}
          <ul className={cn(TRAY_LIST_CLASS, 'max-h-none overflow-visible')}>{rows}</ul>
        </section>
      ))}
    </ComposerTraySection>
  )
}
