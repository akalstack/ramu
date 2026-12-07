import { CloudOff } from '@/icons'
import { t, useLanguage } from '../i18n'
import { useHostSelection } from '../workspace/HostSelection'
import { ContinueButtons, lostText, useContinuable } from '../work/continueFromCheckpoint'
import { NeedsYouMark, NeedsYouRow } from './NeedsYouParts'

/**
 * A thread that was working when its host went offline, with **Continue on ‹host›** for every reachable host holding its
 * last checkpoint, for Needs you's detail pane. `only` is `<host id>:<task>`.
 */
export function StrandedThreads({ only }: { only: string }) {
  useLanguage()
  const { entries: all, computers } = useContinuable({ stuck: true })
  const entries = all.filter(({ copy }) => `${copy.hostId}:${copy.taskId}` === only)
  const { select } = useHostSelection()
  if (!entries.length) return null
  return (
    <>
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
    </>
  )
}
