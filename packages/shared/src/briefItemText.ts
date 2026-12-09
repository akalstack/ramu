import type { BriefItem } from './morningBrief'

// What a brief row says about its thread, worded the same on the desktop and the phone. Each passes its own translate
// function, so this stays free of either app (and loads in the phone's plain Node tests).

type Say = (text: string, values?: Record<string, string | number>) => string

/** Where a finished thread's work went, in a few words: "PR #12 open", "Landed on main as abc1234", "Pushed". */
export function briefDelivery(item: Pick<BriefItem, 'delivered'>, say: Say): string {
  const delivery = item.delivered
  if (!delivery) return ''
  if (delivery.via === 'pull-request')
    return delivery.number ? say('PR #{0} open', { 0: delivery.number }) : say('Pull request open')
  if (delivery.via === 'merged') {
    if (delivery.number) return say('PR #{0} merged', { 0: delivery.number })
    if (delivery.branch && delivery.commit)
      return say('Landed on {0} as {1}', { 0: delivery.branch, 1: delivery.commit.slice(0, 7) })
    return say('Merged')
  }
  return delivery.branch ? say('Pushed to {0}', { 0: delivery.branch }) : say('Pushed')
}

/**
 * What a brief row says about its thread. A finished one says where its work went and its outcome in its own words,
 * falling back to "Finished" when it left neither; one that waits says what it needs.
 */
export function briefItemDetail(item: BriefItem, say: Say): string {
  switch (item.kind) {
    case 'finished':
      return [briefDelivery(item, say), item.outcome ?? ''].filter(Boolean).join(' · ') || say('Finished')
    case 'failed':
      return say('Failed')
    case 'running':
      return say('Running')
    case 'pull-request':
      return say('Pull request')
    case 'waiting':
      switch (item.blocker) {
        case 'approval':
          return say('Needs approval')
        case 'connector':
          return say('Needs sign-in')
        case 'verification-failed':
          return say('Goal check failed')
        case 'goal-blocked':
          return say('Goal blocked')
        case 'turn-limit':
          return say('Goal reached its turn limit')
        case 'goal-paused':
          return say('Goal paused')
        default:
          return say('Has a question')
      }
  }
}

/**
 * A brief row's detail line: its project, its host only when the card's rows come from more than one host, then what it
 * says about its thread. The short names go first, so a long outcome is what the row cuts short.
 */
export function briefItemMeta(item: BriefItem, say: Say, hostName?: string): string {
  return [item.project, hostName, briefItemDetail(item, say)].filter(Boolean).join(' · ')
}
