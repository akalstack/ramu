import { useEffect, useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import { UserRound } from '@/icons'
import type { ChannelLearned } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { openChannelPerson } from '../connectors/ChannelPeople'
import { queryClient } from '../dataQueries'
import { t, useLanguage } from '../i18n'
import { invokeOn, invokeUncachedOn } from '../ipc'
import { errorText } from '../lib/errors'
import { notifyError } from '../chat/Notifications'
import { onHostEvent } from '../workspace/workspace'
import { FeedSection, NeedsYouList, NeedsYouMark, NeedsYouRow } from './NeedsYouParts'

const peopleKey = (host: string) => ['channel-people', host]

/** What introductions on each host's chat apps taught Ramu this week; only the host itself lists them. */
export function useLearnedPeople(hosts: string[]): { host: string; entry: ChannelLearned }[] {
  const key = hosts.join('\n')
  useEffect(() => {
    const offs = key
      .split('\n')
      .filter(Boolean)
      .map((host) =>
        onHostEvent(host, 'channels:changed', () => {
          void queryClient.invalidateQueries({ queryKey: peopleKey(host) }, { cancelRefetch: false })
        }),
      )
    return () => offs.forEach((off) => off())
  }, [key])
  const results = useQueries({
    queries: hosts.map((host) => ({
      queryKey: peopleKey(host),
      queryFn: () => invokeUncachedOn(host, 'channels.people'),
    })),
  })
  return hosts.flatMap((host, index) => (results[index]?.data?.learned ?? []).map((entry) => ({ host, entry })))
}

/**
 * People Ramu got to know from introductions on chat apps: each new or changed entry with **Edit**, which opens it in
 * People, and **Undo**. Nothing waits on the person, so these are not counted.
 */
export function LearnedPeopleList({
  learned,
  where,
}: {
  learned: { host: string; entry: ChannelLearned }[]
  where?: (host: string) => string
}) {
  useLanguage()
  if (!learned.length) return null
  return (
    <FeedSection title={t('People Ramu got to know')}>
      <NeedsYouList>
        {learned.map(({ host, entry }) => (
          <LearnedRow key={`${host}:${entry.id}`} host={host} entry={entry} where={where?.(host)} />
        ))}
      </NeedsYouList>
    </FeedSection>
  )
}

function LearnedRow({ host, entry, where }: { host: string; entry: ChannelLearned; where: string | undefined }) {
  const [busy, setBusy] = useState(false)
  const title = entry.created
    ? t('Met {0}', { 0: entry.called })
    : entry.before
      ? t('{0} is now called {1}', { 0: entry.before, 1: entry.called })
      : t('{0} said who they are', { 0: entry.called })
  const edit = () => openChannelPerson(entry.personId, host)
  return (
    <NeedsYouRow
      mark={
        <NeedsYouMark>
          <UserRound />
        </NeedsYouMark>
      }
      title={title}
      meta={[entry.said && t('They said: {0}', { 0: entry.said }), where].filter(Boolean).join(' · ')}
      at={entry.at}
      onOpen={edit}
      actions={
        <>
          <Button variant="ghost" size="sm" onClick={edit}>
            {t('Edit')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              invokeOn(host, 'channels.learned.undo', entry.id)
                .then(
                  (next) => queryClient.setQueryData(peopleKey(host), next),
                  (reason: unknown) => notifyError(errorText(reason)),
                )
                .finally(() => setBusy(false))
            }}
          >
            {t('Undo')}
          </Button>
        </>
      }
    />
  )
}
