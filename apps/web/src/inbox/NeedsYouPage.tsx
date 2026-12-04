import { Brief } from './Brief'
import { useInboxModel } from './useBrief'
import { useHost } from '../workspace/HostProvider'
import { useComputers } from '../workspace/computers'
import { HostsInbox } from './HostsInbox'
import { useState } from 'react'
import { Sparkles } from '@/icons'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { InboxEmpty, InboxTabsList } from './InboxParts'
import { t, useLanguage } from '../i18n'
import { useAgentOverview } from '../HomeAgents'
import { saveNeedsYouTab, savedNeedsYouTab, type NeedsYouTab } from './navigation'
import { LearningReviewList } from './LearningReviews'
import { useLearningReviews } from '../learning/learningQueries'
import { Reminders } from './Reminders'
import { HeldThreads } from './HeldThreads'
import { MorningBriefCards } from '../ramu/MorningBriefCard'
import { ShipActivityList } from './ShipActivity'

/**
 * The one queue of what waits on the person: reminders, approvals, questions, failures and pull requests on the first
 * tab, and learning reviews waiting for Apply on the second.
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
  const [tab, setTab] = useState<NeedsYouTab>(savedNeedsYouTab)
  const choose = (next: NeedsYouTab) => {
    setTab(next)
    saveNeedsYouTab(next)
  }
  const tabs: { id: NeedsYouTab; label: string; count: number }[] = [
    { id: 'brief', label: t('Needs you'), count: model.needsYou },
    { id: 'learned', label: t('Learned'), count: model.learnedCount },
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
                {!model.learningReviews.length && (
                  <InboxEmpty
                    icon={<Sparkles />}
                    title={t('Nothing to review')}
                    detail={t('When Ramu asks before saving what it learned from a thread, the review waits here.')}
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
