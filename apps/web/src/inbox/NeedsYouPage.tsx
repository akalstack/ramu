import { Brief } from './Brief'
import { useInboxModel } from './useBrief'
import { useHost } from '../workspace/HostProvider'
import { useComputers } from '../workspace/computers'
import { HostsInbox } from './HostsInbox'
import { useState } from 'react'
import { Sparkles } from '@/icons'
import type { LibrarySummary } from '@ramu/shared/types'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { InboxEmpty, InboxList, InboxMark, InboxRow, InboxTabsList } from './InboxParts'
import { t, useLanguage } from '../i18n'
import { useAgentOverview } from '../HomeAgents'
import { useSummaries } from '../summaries/useSummaries'
import { openSummary } from '../summaries/openSummary'
import { timeAgo } from '../Menu'
import { StateDot } from '../sidebar/projects/TaskStateIcon'
import { saveNeedsYouTab, savedNeedsYouTab, type NeedsYouTab } from './navigation'
import { LearningReviewList } from './LearningReviews'
import { useLearningReviews } from '../learning/learningQueries'
import { Reminders } from './Reminders'
import { HeldThreads } from './HeldThreads'
import { MorningBriefCards } from '../ramu/MorningBriefCard'
import { ShipActivityList } from './ShipActivity'

/** What Ramu learned, one row per summary: the headline, how many changes, and its age or an unread dot. */
function LearnedList({ summaries }: { summaries: LibrarySummary[] }) {
  const host = useHost()
  return (
    <InboxList>
      {summaries.map((summary) => (
        <InboxRow
          key={summary.id}
          mark={
            <InboxMark>
              <Sparkles />
            </InboxMark>
          }
          title={summary.headline}
          meta={t('{0} changes', { 0: summary.items.length })}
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
          onOpen={() => openSummary(summary.id, host.invoke, host.id)}
        />
      ))}
    </InboxList>
  )
}

const LEARNED_MAX = 20

/**
 * The one queue of what waits on the person: reminders, approvals, questions, failures and pull requests on the first
 * tab, and what Ramu learned, with learning reviews waiting for Apply, on the second.
 */
export function NeedsYouPage() {
  const computers = useComputers()
  return computers && computers.computers.length > 1 ? <HostsInbox /> : <CurrentHostInbox />
}

function CurrentHostInbox() {
  useLanguage()
  const { groups, error } = useAgentOverview()
  const host = useHost()
  const reviews = useLearningReviews([host.id])
  const { model } = useInboxModel({ reviews })
  const { snapshot } = useSummaries()
  const [tab, setTab] = useState<NeedsYouTab>(savedNeedsYouTab)
  const choose = (next: NeedsYouTab) => {
    setTab(next)
    saveNeedsYouTab(next)
  }
  const summaries = (snapshot?.summaries ?? []).slice(0, LEARNED_MAX)
  const unread = summaries.filter((summary) => summary.status === 'unread').length
  const tabs: { id: NeedsYouTab; label: string; count: number }[] = [
    { id: 'brief', label: t('Needs you'), count: model.needsYou },
    { id: 'learned', label: t('Learned'), count: unread + model.learningReviews.length },
  ]
  return (
    <div className="inbox-page flex min-h-0 flex-1 flex-col overflow-auto">
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-5 px-6 pt-6 pb-10">
        {error && (
          <p role="alert" className="text-bad small text-caption">
            {String(error)}
          </p>
        )}
        <Tabs value={tab} onValueChange={(value) => choose(value as NeedsYouTab)} className="flex-col gap-5">
          <InboxTabsList tabs={tabs} />

          <TabsContent value="brief" className="flex flex-col gap-6">
            {tab === 'brief' && (
              <>
                <MorningBriefCards hosts={[host.id]} />
                <Reminders />
                <HeldThreads />
                <Brief />
                <ShipActivityList />
              </>
            )}
          </TabsContent>

          <TabsContent value="learned" className="flex flex-col gap-6">
            {tab === 'learned' && (
              <>
                <LearningReviewList
                  reviews={model.learningReviews}
                  taskOf={(_, sessionId) =>
                    Object.values(groups)
                      .flat()
                      .find((agent) => agent.id === sessionId)?.taskId
                  }
                />
                {summaries.length > 0 ? (
                  <LearnedList summaries={summaries} />
                ) : model.learningReviews.length ? null : (
                  <InboxEmpty
                    icon={<Sparkles />}
                    title={t('No summaries yet')}
                    detail={t('Ramu summarizes the memories and skills it saves from your threads.')}
                  />
                )}
              </>
            )}
          </TabsContent>
        </Tabs>
      </div>
    </div>
  )
}
