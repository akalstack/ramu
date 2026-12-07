import { buildNeedsYou, type NeedsYouReview } from '@ramu/shared/needsYou'
import { needsYouInput } from '@ramu/shared/hostOverview'
import { useComputers } from '../workspace/computers'
import { useHostOverviews } from '../workspace/hostOverview'
import { useFailureSeen } from './failureSeen'
import { lastVisit } from './lastVisit'
import { quietInput } from '@ramu/shared/goneQuiet'
import { useQuietSnapshots } from './GoneQuiet'

/**
 * The Needs you model across every host, so Needs you and its badge all give the same answer. A host the window does
 * not reach counts nothing: its last known rows sit apart in `model.offline`. One still connecting counts, so a
 * reconnect does not blink the badge.
 */
export function useNeedsYouModel({
  everyHost = false,
  reviews,
}: { everyHost?: boolean; reviews?: NeedsYouReview[] } = {}) {
  const computers = useComputers()
  const failureSeen = useFailureSeen()
  const hosts = useHostOverviews(computers?.computers.map((computer) => computer.id) ?? [])
  const quiet = useQuietSnapshots()
  const visit = lastVisit()
  const status = (id: string) => computers?.computers.find((computer) => computer.id === id)?.status
  const fromHosts = quietInput(quiet, Date.now())
  const model = buildNeedsYou({
    ...needsYouInput(hosts),
    computerId: everyHost ? null : (computers?.scope ?? null),
    failureSeen,
    online: (id) => status(id) === 'connected' || status(id) === 'connecting',
    ...(reviews ? { reviews } : {}),
    // Each host's learned rules and Later list hide its rows, and its gone quiet items count as the rest do.
    ...fromHosts,
  })
  return { model, hosts, computers, visit, quiet, later: fromHosts.later }
}
