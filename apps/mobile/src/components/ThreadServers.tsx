import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { Server, Unplug } from '../icons'
import { serverUrl, type ThreadServer } from '@ramu/shared/servers'
import type { Chat } from '../runtime/types'
import { useLatestStore, useStoreValue } from '../runtime/store'
import { useSay } from '../i18n'
import { font, space, useTheme } from '../theme'
import { ActivityPill } from './ActivityPill'
import { Button, Card, Divider, Sheet, T } from './ui'
import { ActivityItem, ACTIVITY_ITEM_DIVIDER } from './ActivitySheets'

/**
 * How often the thread's servers are read. Every few seconds only while the person has the list open: a request that
 * often, for as long as a thread is on screen, keeps a phone's radio awake and the phone warm. A working thread, where
 * a server may start, is read now and then, and a resting one rarely.
 */
export const pollEvery = (open: boolean, running: boolean): number => (open ? 3000 : running ? 20_000 : 60_000)

/** "localhost:3000", as the person would type it. */
export const serverAddress = (server: Pick<ThreadServer, 'port' | 'host'>) => serverUrl(server).replace('http://', '')

/**
 * What a thread's work is listening on, as the desktop lists it above the composer: a pill while there are some, and a
 * sheet to open one in the thread's browser or stop it. Read only while the thread is on screen; a view-only device
 * neither reads nor stops them.
 */
export function ThreadServers({
  chat,
  open,
  onOpen,
  onClose,
  onOpenPage,
}: {
  chat: Chat
  open: boolean
  onOpen(): void
  onClose(): void
  /** Opens a page in the thread's browser on the host, where a localhost address resolves. */
  onOpenPage(url: string): void
}) {
  const say = useSay()
  const { c } = useTheme()
  const hostId = chat.computerId
  const taskId = chat.taskId
  const online = useStoreValue((store) => store.isOnline(hostId))
  const owner = useStoreValue(
    (store) => store.computers.find((computer) => computer.id === hostId)?.access !== 'viewer',
  )
  const latest = useLatestStore()
  const sheet = useRef({ open, onClose })
  sheet.current = { open, onClose }
  const every = useRef(0)
  every.current = pollEvery(open, chat.status === 'running')
  const readNow = useRef<(() => void) | null>(null)
  const [servers, setServers] = useState<ThreadServer[]>([])
  const [stopping, setStopping] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    setServers([])
    if (!online || !owner || !taskId) return
    let active = true
    // A read a busy host has not answered by the next poll is left to finish rather than asked for again.
    let reading = false
    const read = () => {
      if (reading) return
      reading = true
      void latest()
        .invoke(hostId, 'servers.list', taskId)
        .then(
          (list) => {
            // Build daemons are not servers to open; Resources lists them, and Ramu stops them once the thread rests.
            if (!active) return
            const mine = list.filter((server) => server.taskId === taskId && !server.daemon)
            setServers(mine)
            // The last server stopped (here or by the agent): the sheet closes rather than staying open on nothing.
            if (!mine.length && sheet.current.open) sheet.current.onClose()
          },
          // A host without the call, or a read that failed, shows nothing rather than a stale list.
          () => {
            if (active) setServers([])
          },
        )
        .finally(() => (reading = false))
    }
    read()
    readNow.current = read
    // Rescheduled each time, so the pace follows the sheet opening and the thread starting or resting.
    let timer: ReturnType<typeof setTimeout>
    const next = () => {
      timer = setTimeout(() => {
        read()
        next()
      }, every.current)
    }
    next()
    return () => {
      active = false
      readNow.current = null
      clearTimeout(timer)
    }
  }, [hostId, taskId, online, owner, revision, latest])
  // Opening the list reads it at once rather than at the slower pace it was on.
  useEffect(() => {
    if (open) readNow.current?.()
  }, [open])
  if (!servers.length && !open) return null
  const key = (server: ThreadServer) => `${server.pid}:${server.port}`
  const stop = (server: ThreadServer) => {
    setStopping(key(server))
    setError(null)
    void latest()
      .invoke(hostId, 'servers.stop', server.taskId, server.pid, server.port)
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => {
        setStopping(null)
        setRevision((value) => value + 1)
      })
  }
  const first = servers[0]
  return (
    <>
      {first ? (
        <ActivityPill
          // The browser's own pill wears the globe; a server is a server, as on the desktop.
          icon={Server}
          // A fixed name and a count, as the desktop's chip: a label that changed with each server moved the row.
          label={say('Running apps')}
          count={servers.length}
          accessibilityLabel={`${say('Running apps')}, ${servers.map(serverAddress).join(', ')}`}
          onPress={onOpen}
        />
      ) : null}
      <Sheet open={open} onClose={onClose} title={say('Running apps')}>
        <View style={{ padding: space.l, gap: space.s }}>
          <T size={font.caption} tone="text2">
            {say(
              'What this thread’s agent, terminals and commands are listening on. Open one in the thread’s browser.',
            )}
          </T>
          {error ? <T tone="bad">{error}</T> : null}
          {servers.length ? (
            <Card>
              {servers.map((server, index) => {
                const address = serverAddress(server)
                const origin = [server.owner.kind === 'agent' ? say('Agent') : server.owner.name, server.process]
                  .filter(Boolean)
                  .join(' · ')
                const Icon = server.web ? Server : Unplug
                return (
                  <View key={key(server)}>
                    {index ? <Divider {...ACTIVITY_ITEM_DIVIDER} /> : null}
                    <ActivityItem
                      lead={<Icon size={16} color={c.text2} />}
                      // What is running names the row and its address sits under it, as on the desktop.
                      title={origin || address}
                      detail={server.orphaned ? `${address} · ${say('Outlived what started it')}` : address}
                      detailTone={server.orphaned ? 'need' : 'text2'}
                      accessibilityLabel={
                        server.web ? say('Open {0}', { 0: address }) : `${address}, ${say('Not a web page')}`
                      }
                      onPress={
                        server.web
                          ? () => {
                              onClose()
                              onOpenPage(serverUrl(server))
                            }
                          : undefined
                      }
                      actions={
                        <Button
                          kind="ghost"
                          size="sm"
                          title={stopping === key(server) ? say('Stopping') : say('Stop')}
                          accessibilityLabel={say('Stop {0}', { 0: address })}
                          disabled={!online || stopping !== null}
                          onPress={() => stop(server)}
                        />
                      }
                    />
                  </View>
                )
              })}
            </Card>
          ) : (
            <T tone="text2">{say('Nothing in this thread is listening now.')}</T>
          )}
        </View>
      </Sheet>
    </>
  )
}
