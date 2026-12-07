import { CloudOff } from '@/icons'
import { t, useLanguage } from '../i18n'
import { useHostSelection } from '../workspace/HostSelection'
import { ContinueButtons, lostText, useContinuable } from '../work/continueFromCheckpoint'
import { NeedsYouList, NeedsYouMark, NeedsYouRow } from './NeedsYouParts'

/**
 * Threads that were working when their host went offline, each with **Continue on ‹host›** for every reachable host
 * holding its last checkpoint. Absent while there are none.
 */
export function StrandedThreads() {
  useLanguage()
  const { entries, computers } = useContinuable({ stuck: true })
  const { select } = useHostSelection()
  if (!entries.length) return null
  return (
    <section className="flex flex-col gap-2" aria-label={t('Stuck on an offline host')}>
      <h2 className="m-0 text-caption font-medium text-muted-foreground">{t('Stuck on an offline host')}</h2>
      <NeedsYouList>
        {entries.map(({ copy, hosts }) => {
          const home = computers.find((computer) => computer.hostId === copy.hostId)
          return (
            <NeedsYouRow
              key={copy.taskId}
              mark={
                <NeedsYouMark tone="warn">
                  <CloudOff />
                </NeedsYouMark>
              }
              title={copy.title}
              meta={[t('{0} is offline', { 0: copy.hostName }), copy.projectName, lostText(copy)].join(' · ')}
              at={copy.recordedAt}
              onOpen={() => home && select(home.id, { kind: 'task', taskId: copy.taskId, section: 'needs-you' })}
              actions={<ContinueButtons copy={copy} hosts={hosts} computers={computers} />}
            />
          )
        })}
      </NeedsYouList>
    </section>
  )
}
