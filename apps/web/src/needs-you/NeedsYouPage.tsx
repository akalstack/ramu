import { useEffect, useState } from 'react'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { PageHeader } from '@/components/page-header'
import { Sparkles } from '@/icons'
import { Brief } from './Brief'
import { useNeedsYouModel } from './useNeedsYou'
import { HostNotice, NeedsYouEmpty, NeedsYouTabsList } from './NeedsYouParts'
import { t, useLanguage } from '../i18n'
import { saveNeedsYouTab, savedNeedsYouTab, type NeedsYouTab } from './navigation'
import { LearningReviewList } from './LearningReviews'
import { useLearningReviews } from '../learning/learningQueries'
import { useComputers } from '../workspace/computers'
import { Reminders } from './Reminders'
import { LiveIncidents } from './LiveIncidents'
import { HeldThreads } from './HeldThreads'
import { StrandedThreads } from './StrandedThreads'
import { MorningBriefCards } from '../ramu/MorningBriefCard'
import { ShipActivityList } from './ShipActivity'
import { NEEDS_YOU_TAB_EVENT } from './NeedsYouList'
import { NotUrgentRules } from './GoneQuiet'

/**
 * Needs you's center with no thread chosen in its list: the Brief of what waits on the person across every host
 * (reminders, approvals, questions, failures, pull requests, held and stranded threads) on the first tab, and learning
 * reviews waiting for Apply on the second. Counts and limits are derived after host filtering, and actions always carry
 * the owning host.
 */
export function NeedsYouPage() {
  useLanguage()
  // Only hosts that answer are asked; an offline host's waiting reviews return with it.
  const reviews = useLearningReviews(
    (useComputers()?.computers ?? []).filter((c) => c.status === 'connected').map((c) => c.id),
  )
  const { model, hosts, computers, quiet } = useNeedsYouModel({ reviews })
  const host = computers?.scope ?? null
  const many = (computers?.computers.length ?? 0) > 1
  const [tab, setTab] = useState<NeedsYouTab>(savedNeedsYouTab)
  const choose = (value: NeedsYouTab) => {
    setTab(value)
    saveNeedsYouTab(value)
  }
  // The list's Learned row opens that tab here.
  useEffect(() => {
    const show = () => setTab(savedNeedsYouTab())
    window.addEventListener(NEEDS_YOU_TAB_EVENT, show)
    return () => window.removeEventListener(NEEDS_YOU_TAB_EVENT, show)
  }, [])
  const pc = (id: string) => computers?.computers.find((c) => c.id === id)
  const data = (id: string) => hosts.find((entry) => entry.id === id)?.data
  const available = (id: string) => pc(id)?.status === 'connected'
  const scopedHosts = hosts.filter((entry) => !host || entry.id === host)
  const pending = scopedHosts.some((entry) => available(entry.id) && entry.isPending)
  const tabs: { id: NeedsYouTab; label: string; count: number }[] = [
    { id: 'brief', label: t('Needs you'), count: model.needsYou },
    { id: 'learned', label: t('Learned'), count: model.learnedCount },
  ]
  return (
    <Tabs
      value={tab}
      onValueChange={(value) => choose(value as NeedsYouTab)}
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-0"
    >
      <PageHeader tabs={<NeedsYouTabsList tabs={tabs} />} />
      <div className="flex min-h-0 flex-1 flex-col overflow-auto">
        <div className="mx-auto flex w-full max-w-[760px] flex-col gap-5 px-6 pt-5 pb-10">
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
                <LiveIncidents />
                <Reminders />
                <StrandedThreads />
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
                {...(many ? { where: (computerId: string) => pc(computerId)?.name ?? '' } : {})}
                available={available}
              />
            )}
            {tab === 'learned' && (
              <NotUrgentRules
                hosts={quiet.filter((entry) => !host || entry.computerId === host)}
                where={(computerId) => (many ? (pc(computerId)?.name ?? '') : '')}
              />
            )}
            {!pending &&
              tab === 'learned' &&
              !model.learningReviews.length &&
              !quiet.some((entry) => (!host || entry.computerId === host) && entry.snapshot.rules.length) && (
                <NeedsYouEmpty
                  icon={<Sparkles />}
                  title={t('Nothing to review')}
                  detail={t('When Ramu asks before saving what it learned from a thread, the review waits here.')}
                />
              )}
          </TabsContent>
        </div>
      </div>
    </Tabs>
  )
}
