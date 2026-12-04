import { Brief } from './Brief'
import { useInboxModel } from './useBrief'
import { useState } from 'react'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { Sparkles } from '@/icons'
import { HostNotice, InboxEmpty, InboxList, InboxMark, InboxRow, InboxTabsList } from './InboxParts'
import { useHostSelection } from '../workspace/HostSelection'
import { t, useLanguage } from '../i18n'
import { timeAgo } from '../Menu'
import { StateDot } from '../sidebar/projects/TaskStateIcon'
import { saveNeedsYouTab, savedNeedsYouTab, type NeedsYouTab } from './navigation'
import { LearningReviewList } from './LearningReviews'
import { useLearningReviews } from '../learning/learningQueries'
import { useComputers } from '../workspace/computers'
import { Reminders } from './Reminders'
import { HeldThreads } from './HeldThreads'
import { MorningBriefCards } from '../ramu/MorningBriefCard'
import { ShipActivityList } from './ShipActivity'

/** All sections are derived after host filtering, including counts and limits. Actions always carry the owning host. */
export function HostsInbox() {
  useLanguage()
  const { select } = useHostSelection()
  // Only hosts that answer are asked; an offline host's waiting reviews return with it.
  const reviews = useLearningReviews(
    (useComputers()?.computers ?? []).filter((c) => c.status === 'connected').map((c) => c.id),
  )
  const { model, hosts, computers } = useInboxModel({ reviews })
  const host = computers?.scope ?? null
  const [tab, setTab] = useState<NeedsYouTab>(savedNeedsYouTab)
  const choose = (value: NeedsYouTab) => {
    setTab(value)
    saveNeedsYouTab(value)
  }
  const pc = (id: string) => computers?.computers.find((c) => c.id === id)
  const data = (id: string) => hosts.find((entry) => entry.id === id)?.data
  const where = (id: string) => pc(id)?.name ?? ''
  const available = (id: string) => pc(id)?.status === 'connected'
  const scopedHosts = hosts.filter((entry) => !host || entry.id === host)
  const pending = scopedHosts.some((entry) => available(entry.id) && entry.isPending)
  const tabs: { id: NeedsYouTab; label: string; count: number }[] = [
    { id: 'brief', label: t('Needs you'), count: model.needsYou },
    { id: 'learned', label: t('Learned'), count: model.learnedCount },
  ]
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-5 px-6 pt-6 pb-10">
        <Tabs value={tab} onValueChange={(value) => choose(value as NeedsYouTab)} className="flex-col gap-5">
          <InboxTabsList tabs={tabs} />
          <TabsContent value={tab} className="flex flex-col gap-5">
            {scopedHosts.map((entry) => {
              const computer = pc(entry.id)
              if (!computer || (available(entry.id) && !entry.error && !entry.data?.errors.length)) return null
              return (
                <HostNotice
                  key={entry.id}
                  name={computer.name}
                  status={computer.status}
                  stale={!available(entry.id) && !!entry.data}
                  failed={available(entry.id)}
                  {...(available(entry.id) ? { onRetry: () => void entry.refetch() } : {})}
                />
              )
            })}
            {pending && (
              <p role="status" className="text-caption text-muted-foreground">
                {t('Loading…')}
              </p>
            )}
            {tab === 'brief' && (
              <>
                <MorningBriefCards
                  hosts={scopedHosts.filter((entry) => available(entry.id)).map((entry) => entry.id)}
                />
                <Reminders />
                <HeldThreads />
                <Brief />
                <ShipActivityList />
              </>
            )}
            {tab === 'learned' && (
              <LearningReviewList
                reviews={model.learningReviews}
                taskOf={(computerId, sessionId) =>
                  data(computerId)?.agents.find((agent) => agent.id === sessionId)?.taskId
                }
                where={(computerId) => pc(computerId)?.name ?? ''}
                available={available}
              />
            )}
            {tab === 'learned' && model.summaries.length > 0 && (
              <InboxList>
                {model.summaries.map(({ computerId, summary }) => (
                  <InboxRow
                    key={JSON.stringify([computerId, summary.id])}
                    mark={
                      <InboxMark>
                        <Sparkles />
                      </InboxMark>
                    }
                    title={summary.headline}
                    meta={[t('{0} changes', { 0: summary.items.length }), where(computerId)].join(' · ')}
                    at={summary.periodEnd}
                    {...(summary.status === 'unread'
                      ? {
                          trailing: (
                            <span className="flex flex-none items-center gap-2">
                              <StateDot kind="dot unread" label={t('Unread')} />
                              <span className="min-w-6 text-right text-caption text-muted-foreground tabular-nums">
                                {timeAgo(summary.periodEnd)}
                              </span>
                            </span>
                          ),
                        }
                      : {})}
                    disabled={!available(computerId)}
                    onOpen={() => select(computerId, { kind: 'summary', summaryId: summary.id })}
                  />
                ))}
              </InboxList>
            )}
            {!pending && tab === 'learned' && !model.summaries.length && !model.learningReviews.length && (
              <InboxEmpty
                icon={<Sparkles />}
                title={t('No summaries yet')}
                detail={t('Ramu summarizes the memories and skills it saves from your threads.')}
              />
            )}
          </TabsContent>
        </Tabs>
      </div>
    </div>
  )
}
