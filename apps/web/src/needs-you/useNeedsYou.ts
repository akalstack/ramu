import { buildNeedsYou, type NeedsYouReview } from '@ramu/shared/needsYou'
import { needsYouInput } from '@ramu/shared/hostOverview'
import { useComputers } from '../workspace/computers'
import { useHostOverviews } from '../workspace/hostOverview'
import { useFailureSeen } from './failureSeen'
import { lastVisit } from './lastVisit'

/** The Needs you model across every connected host, so Home, Needs you and the badge all give the same answer. */
export function useNeedsYouModel({
  everyHost = false,
  reviews,
}: { everyHost?: boolean; reviews?: NeedsYouReview[] } = {}) {
  const computers = useComputers()
  const failureSeen = useFailureSeen()
  const hosts = useHostOverviews(computers?.computers.map((computer) => computer.id) ?? [])
  const visit = lastVisit()
  const model = buildNeedsYou({
    ...needsYouInput(hosts),
    computerId: everyHost ? null : (computers?.scope ?? null),
    failureSeen,
    ...(reviews ? { reviews } : {}),
  })
  return { model, hosts, computers, visit }
}
