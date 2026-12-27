import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Alert, View } from 'react-native'
import type { AgentProvider, BackgroundStatus, HostUpdateResult } from '@ramu/shared/types'
import {
  followHostUpdate,
  hostUpdateSummary,
  hoursUntil,
  serviceBehindInstalledApp,
  type HostUpdateSummary,
  type WaitingUpdate,
} from '@ramu/shared/updates'
import { restartAndWait, workingThreadTitles } from '@ramu/shared/hostRestart'
import { providerName } from '@ramu/shared/providers/providers'
import { followedUpdateText, remoteUpdateBlockText, updateErrorText } from '@ramu/shared/updateView'
import { openLink } from '../runtime/feedback'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { useSay } from '../i18n'
import { font, space } from '../theme'
import { CutText } from './CutText'
import { Button, Card, Divider, SectionLabel, T } from './ui'
import { useHostChanges } from '../runtime/useHostChanges'

/**
 * A host's Ramu version and provider CLIs on its card, with Update for each when something is newer. The phone asks the
 * host; the host decides how it can install Ramu (its desktop app, or rebuilding a headless checkout) and says why not.
 * A device that may only view gets no answer from the host, so it shows nothing here. A host on an older Ramu can do
 * nothing else, so it offers Update this host whatever its release check says, and installs a release in its first day.
 */
export function HostUpdates({
  hostId,
  name,
  running,
  about = false,
}: {
  hostId: string
  name: string
  running: number
  /** On About, which is about this host's version: it is named, can be checked, and says when it cannot be read. */
  about?: boolean
}) {
  const say = useSay()
  const store = useStore()
  const [summary, setSummary] = useState<HostUpdateSummary | null>(null)
  // What is updating: Ramu, every provider, or one provider by name.
  const [busy, setBusy] = useState<'ramu' | 'providers' | 'service' | AgentProvider | null>(null)
  const [service, setService] = useState<BackgroundStatus | null>(null)
  const [unread, setUnread] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  // A host on an older Ramu says why it cannot install only when asked to; then it is not offered again.
  const [refused, setRefused] = useState<string | null>(null)
  const outdated = store.computers.find((computer) => computer.id === hostId)?.status === 'hostOutdated'
  const online = store.isOnline(hostId) || outdated
  const load = useCallback(() => {
    if (!online) return
    void Promise.all([
      store.invoke(hostId, 'updates.status').then(
        (status) => {
          setUnread(null)
          return status
        },
        (error) => {
          setUnread(error instanceof Error ? error.message : String(error))
          return null
        },
      ),
      store.invoke(hostId, 'providers.updates').catch(() => []),
    ]).then(([app, providers]) => setSummary(app || outdated ? hostUpdateSummary(app, providers) : null))
    if (!outdated) void store.invoke(hostId, 'background.status').then(setService, () => setService(null))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [hostId, online, outdated]; the store is current as of that run
  }, [hostId, online, outdated])
  useEffect(load, [load])
  useHostChanges(hostId, ['providers:updates'], load)
  const label = about ? say('Updates on {0}', { 0: name }) : say('Updates')
  if (!summary)
    return about && unread ? (
      <>
        <SectionLabel>{label}</SectionLabel>
        <Card style={{ marginHorizontal: space.l, padding: space.l }}>
          <T size={font.caption} tone="text2">
            {say(unread)}
          </T>
        </Card>
      </>
    ) : null
  const nextVersion =
    summary.nextVersion ??
    (outdated ? (summary.waiting.find((entry) => entry.provider === 'ramu')?.version ?? null) : null)
  const block = remoteUpdateBlockText(
    summary.remoteUpdate,
    name,
    nextVersion ?? summary.waiting.find((entry) => entry.provider === 'ramu')?.version ?? null,
  )
  const blocked = block ? say(block.text, block.values) : refused
  // The first answer only says that the install started; the host is watched until it runs the release or says why not.
  const report = async (result: HostUpdateResult) => {
    if (result.follow) {
      const { version } = result
      const end = await followHostUpdate({ status: () => store.invoke(hostId, 'updates.status'), version })
      const said = followedUpdateText(end, name, version)
      Alert.alert(name, say(said.text, said.values))
      return
    }
    if (result.outcome === 'unavailable') setRefused(result.message)
    Alert.alert(name, result.message, [
      ...(result.notesUrl ? [{ text: say('Open release'), onPress: () => void openLink(result.notesUrl!) }] : []),
      { text: say('OK') },
    ])
  }
  const check = () => {
    setChecking(true)
    store
      .invoke(hostId, 'updates.check')
      .catch((error) => showError(error instanceof Error ? error.message : String(error)))
      .finally(() => {
        setChecking(false)
        load()
      })
  }
  const updateRamu = () =>
    Alert.alert(
      say('Update {0}?', { 0: name }),
      [
        nextVersion
          ? say('Ramu {0} installs on {1}, which restarts and reconnects.', { 0: nextVersion, 1: name })
          : say('The newest Ramu installs on {0}, which restarts and reconnects.', { 0: name }),
        running
          ? say(
              '{0} threads are working there. Threads continue after the restart when Continue threads after restart is on.',
              { 0: running },
            )
          : '',
      ]
        .filter(Boolean)
        .join(' '),
      [
        { text: say('Cancel'), style: 'cancel' },
        {
          text: outdated ? say('Update this host') : say('Update Ramu'),
          onPress: () => {
            setBusy('ramu')
            store
              .invoke(hostId, 'updates.apply', outdated)
              .then(report)
              .catch((error) =>
                Alert.alert(name, say(updateErrorText(error instanceof Error ? error.message : String(error)))),
              )
              .finally(() => {
                setBusy(null)
                load()
              })
          },
        },
      ],
    )
  // The host brings its own service back, on the newest Ramu installed there; the phone confirms and watches.
  const restartService = async () => {
    const working = workingThreadTitles(await store.invoke(hostId, 'agent.all').catch(() => []), say('Untitled thread'))
    Alert.alert(
      say('Restart the service on {0}?', { 0: name }),
      [
        working.length
          ? say('This stops the agents working in {0} there. Unfinished threads resume after the restart.', {
              0: working.join(', '),
            })
          : say('No agents are working there. Unfinished threads resume after the restart.'),
        say('The service comes back on the newest Ramu installed on that host.'),
      ].join('\n\n'),
      [
        { text: say('Cancel'), style: 'cancel' },
        {
          text: say('Restart service'),
          onPress: () => {
            setBusy('service')
            restartAndWait(
              {
                status: () => store.invoke(hostId, 'background.status'),
                restart: () => store.invoke(hostId, 'background.restart'),
              },
              say('The host has not answered since it restarted.'),
            )
              .then(
                (next) => {
                  setService(next)
                  Alert.alert(
                    name,
                    next.version
                      ? say('The service restarted on Ramu {0}.', { 0: next.version })
                      : say('The service restarted.'),
                  )
                },
                (error) => Alert.alert(name, error instanceof Error ? error.message : String(error)),
              )
              .finally(() => {
                setBusy(null)
                load()
              })
          },
        },
      ],
    )
  }
  const updateProviders = async (only?: AgentProvider) => {
    setBusy(only ?? 'providers')
    const failed: string[] = []
    for (const entry of summary.providers.filter((item) => !only || item.provider === only))
      await store.invoke(hostId, 'providers.update', entry.provider).catch((error) =>
        failed.push(
          say('{0} could not be updated: {1}', {
            0: providerName(entry.provider),
            1: (error instanceof Error ? error.message : String(error)).replace(/^CLI update failed:?\s*/, ''),
          }),
        ),
      )
    setBusy(null)
    // Where the other results of an action show: an error toast near the bottom, not a dialog to dismiss.
    if (failed.length) showError(failed.join('\n'))
    load()
  }
  // A filled button is for something to do now; a choice that can wait (a release in its first day, a restart nothing
  // asks for) gets a quiet one, so an idle host never looks as if it needs attention.
  const action = (label: string, onPress: () => void, urgent = true) => (
    <Button kind={urgent ? 'secondary' : 'ghost'} size="sm" title={label} disabled={!!busy} onPress={onPress} />
  )
  const rows: ReactNode[] = []
  const row = (key: string, label: string, detail: string, button: ReactNode, full = false) =>
    rows.push(
      <View key={key}>
        {rows.length ? <Divider inset={space.l} /> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, padding: space.l }}>
          <View style={{ flex: 1, gap: 2 }}>
            <CutText>{label}</CutText>
            {detail ? (
              <T size={font.caption} tone="text2" numberOfLines={full ? undefined : 2}>
                {detail}
              </T>
            ) : null}
          </View>
          {button}
        </View>
      </View>,
    )
  // A release out less than a day: installing it now is a choice, asked once.
  const installNow = (entry: WaitingUpdate) => {
    const label = `${entry.provider === 'ramu' ? 'Ramu' : providerName(entry.provider)} ${entry.version}`
    Alert.alert(
      say('Install {0} now?', { 0: label }),
      say(
        '{0} came out less than a day ago. Ramu waits a day before offering a release, because a bad one is usually pulled by then.',
        { 0: label },
      ),
      [
        { text: say('Cancel'), style: 'cancel' },
        {
          text: say('Install it anyway'),
          style: 'destructive',
          onPress: () => {
            const provider = entry.provider
            setBusy(provider)
            const run =
              provider === 'ramu'
                ? store.invoke(hostId, 'updates.apply', true).then(report)
                : store.invoke(hostId, 'providers.update', provider, true).then(() => {})
            run
              .catch((error) =>
                Alert.alert(name, say(updateErrorText(error instanceof Error ? error.message : String(error)))),
              )
              .finally(() => {
                setBusy(null)
                load()
              })
          },
        },
      ],
    )
  }
  const checkButton = about ? action(checking ? say('Checking…') : say('Check for updates'), check, false) : null
  if ((nextVersion || outdated) && !blocked)
    row(
      'ramu',
      nextVersion ? say('Ramu {0}', { 0: nextVersion }) : say('Update this host'),
      [
        summary.currentVersion ? say('Now Ramu {0}', { 0: summary.currentVersion }) : '',
        say('Restarts {0}', { 0: name }),
      ]
        .filter(Boolean)
        .join(' · '),
      action(busy === 'ramu' ? say('Updating…') : say('Update'), updateRamu),
    )
  else
    row(
      'ramu',
      summary.currentVersion ? say('Ramu {0}', { 0: summary.currentVersion }) : 'Ramu',
      [
        nextVersion
          ? say('Ramu {0} is available', { 0: nextVersion })
          : summary.waiting.some((entry) => entry.provider === 'ramu') || blocked
            ? ''
            : say('Up to date'),
        blocked,
      ]
        .filter(Boolean)
        .join(' · '),
      checkButton,
      !!blocked,
    )
  // The service runs the Ramu it started with; only a newer installed app makes restarting it worth asking for.
  const behind = !!service && serviceBehindInstalledApp(service)
  if (behind)
    row(
      'service',
      say('Restart to finish updating'),
      say('Its service still runs Ramu {0}; Ramu {1} is installed.', {
        0: service.version ?? '',
        1: service.installedVersion ?? '',
      }),
      action(busy === 'service' ? say('Restarting…') : say('Restart'), () => void restartService()),
    )
  for (const entry of summary.providers)
    row(
      entry.provider,
      providerName(entry.provider),
      entry.version && entry.latest ? `${entry.version} → ${entry.latest}` : (entry.latest ?? ''),
      action(
        busy === entry.provider || busy === 'providers' ? say('Updating…') : say('Update'),
        () => void updateProviders(entry.provider),
      ),
    )
  for (const entry of summary.waiting)
    row(
      `waiting:${entry.provider}`,
      `${entry.provider === 'ramu' ? 'Ramu' : providerName(entry.provider)} ${entry.version}`,
      entry.until
        ? say('Out less than a day; offered in {0}h', { 0: hoursUntil(entry.until) })
        : say('Out less than a day'),
      entry.provider === 'ramu' && blocked
        ? null
        : action(busy === entry.provider ? say('Updating…') : say('Update now'), () => installNow(entry), false),
    )
  if (summary.providers.length > 1)
    row(
      'providers',
      say('Update all providers ({0})', { 0: summary.providers.length }),
      '',
      action(busy === 'providers' ? say('Updating…') : say('Update'), () => void updateProviders()),
    )
  if (service?.restartable && !behind)
    row(
      'service',
      say('Restart background service'),
      say(
        'Only needed when something is stuck. Stops running agents; unfinished threads resume if restart recovery is enabled.',
      ),
      action(busy === 'service' ? say('Restarting…') : say('Restart'), () => void restartService(), false),
    )
  return (
    <>
      <SectionLabel>{label}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>{rows}</Card>
    </>
  )
}
