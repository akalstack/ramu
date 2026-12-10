import { expect, it } from 'vitest'
import { indonesian } from '../src/locales/id'
import { reviewVerdicts } from '../src/pullRequestReadiness'
import {
  canWithdrawReview,
  reviewVerdictCopy,
  threadStatusChoices,
  unsupportedVerdictText,
  withdrawReviewLabel,
} from '../src/pullRequestSupport'
import type { ForgeService } from '../src/types'

const SERVICES: ForgeService[] = ['github', 'gitlab', 'bitbucket', 'azure']

it('names each verdict in the service’s own words, with Azure DevOps’s votes', () => {
  expect(reviewVerdicts('azure', false).map((verdict) => reviewVerdictCopy('azure', verdict).label)).toEqual([
    'Comment',
    'Approve',
    'Approve with suggestions',
    'Wait for author',
    'Reject',
  ])
  expect(reviewVerdictCopy('bitbucket', 'request-changes').label).toBe('Request changes')
})

it('refuses a verdict a service has no such thing for, and nothing it has', () => {
  for (const service of SERVICES)
    for (const verdict of reviewVerdicts(service, false)) expect(unsupportedVerdictText(service, verdict)).toBeNull()
  expect(unsupportedVerdictText('bitbucket', 'approve-with-suggestions')).toBe(
    'Bitbucket has no “approve with suggestions” vote.',
  )
})

it('offers to take back only a verdict on someone else’s pull request', () => {
  for (const service of SERVICES) {
    expect(canWithdrawReview(service, false, { verdict: 'approve' })).toBe(true)
    expect(canWithdrawReview(service, true, { verdict: 'approve' })).toBe(false)
    expect(canWithdrawReview(service, false, { verdict: 'comment' })).toBe(false)
    expect(canWithdrawReview(service, false, undefined)).toBe(false)
  }
  expect(withdrawReviewLabel('azure', 'reject')).toBe('Reset your vote')
  expect(withdrawReviewLabel('gitlab', 'request-changes')).toBe('Take back your change request')
})

it('offers Azure DevOps’s closing statuses beside Resolve, and only Resolve or Reopen elsewhere', () => {
  expect(threadStatusChoices('azure', false).map((choice) => choice.status)).toEqual([
    'resolved',
    'wont-fix',
    'by-design',
    'closed',
  ])
  for (const service of ['github', 'gitlab', 'bitbucket'] as const)
    expect(threadStatusChoices(service, false).map((choice) => choice.status)).toEqual(['resolved'])
  expect(threadStatusChoices('bitbucket', true)).toEqual([{ status: 'active', label: 'Reopen' }])
})

it('has Indonesian copy for every verdict, withdrawal and thread status the apps show', () => {
  const copy = SERVICES.flatMap((service) => [
    ...reviewVerdicts(service, false).flatMap((verdict) => Object.values(reviewVerdictCopy(service, verdict))),
    ...(['approve', 'request-changes'] as const).map((verdict) => withdrawReviewLabel(service, verdict)),
    ...[false, true].flatMap((resolved) => threadStatusChoices(service, resolved).map((choice) => choice.label)),
  ])
  expect(copy.filter((text) => !Object.hasOwn(indonesian, text))).toEqual([])
})
