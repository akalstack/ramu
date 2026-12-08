import { describe, expect, it } from 'vitest'
import type { PullRequestInfo } from '../src/types'
import { translate } from '../src/i18n'
import {
  DEFAULT_SHIP_OPTIONS,
  FINISH_LINES,
  shipActivityText,
  shipOptionRow,
  shipOptions,
  shipOptionsFor,
  recommendDelivery,
  deliveryChoices,
  deliverySetup,
  finishLineHelp,
  recommendedFinishLine,
  shipUndoText,
  defaultFinishLine,
  earlierFinishLine,
  reachableFinishLines,
  shipExplanation,
  shipStep,
} from '../src/ship'

const pr = (overrides: Partial<PullRequestInfo> = {}): PullRequestInfo => ({
  number: 7,
  title: 'Fix login',
  url: 'https://github.com/o/r/pull/7',
  state: 'open',
  draft: false,
  baseBranch: 'main',
  headBranch: 'fix-login',
  reviewDecision: null,
  checks: [{ name: 'Build', state: 'success', url: null }],
  ...overrides,
})

describe('finish lines', () => {
  it('lets a repository only stop the loop earlier', () => {
    expect(earlierFinishLine('live', 'review')).toBe('review')
    expect(earlierFinishLine('pull-request', 'live')).toBe('pull-request')
    expect(earlierFinishLine('merged', null)).toBe('merged')
  })

  it('starts a team repository at review and a personal one as far as Ramu can check', () => {
    expect(defaultFinishLine({ onGitHost: true, personal: false, liveAddress: true })).toBe('review')
    expect(defaultFinishLine({ onGitHost: true, personal: true, liveAddress: true })).toBe('live')
    expect(defaultFinishLine({ onGitHost: true, personal: true, liveAddress: false })).toBe('merged')
    expect(defaultFinishLine({ onGitHost: false, personal: true, liveAddress: true })).toBe('pull-request')
  })
})

describe('shipStep', () => {
  it('keeps working while checks fail or run, or the pull request is a draft', () => {
    expect(shipStep(pr({ checks: [{ name: 'Build', state: 'failure', url: null }] }), 'pull-request')).toBe('working')
    expect(shipStep(pr({ checks: [{ name: 'Build', state: 'pending', url: null }] }), 'pull-request')).toBe('working')
    expect(shipStep(pr({ draft: true }), 'pull-request')).toBe('working')
  })

  it('reaches a pull request finish line once its checks pass, without waiting for review', () => {
    expect(shipStep(pr(), 'pull-request')).toBe('reached')
    expect(shipStep(pr({ checks: [] }), 'pull-request')).toBe('reached')
  })

  it('waits for approval before review counts as reached', () => {
    expect(shipStep(pr({ reviewDecision: 'changes-requested' }), 'review')).toBe('working')
    // Green with no verdict yet is a reviewer's turn, not the agent's: nothing for it to spend turns on.
    expect(shipStep(pr(), 'review')).toBe('waiting')
    expect(shipStep(pr({ reviewDecision: 'review-required' }), 'live')).toBe('waiting')
    expect(shipStep(pr({ reviewDecision: 'approved' }), 'review')).toBe('reached')
  })

  it('hands an approved pull request to the person to merge when the line is past review', () => {
    expect(shipStep(pr({ reviewDecision: 'approved' }), 'merged')).toBe('merge')
    expect(shipStep(pr({ reviewDecision: 'approved' }), 'live')).toBe('merge')
  })

  it('deploys after a merge only when the line goes past it', () => {
    expect(shipStep(pr({ state: 'merged' }), 'merged')).toBe('reached')
    expect(shipStep(pr({ state: 'merged' }), 'review')).toBe('reached')
    expect(shipStep(pr({ state: 'merged' }), 'preview')).toBe('deploy')
    expect(shipStep(pr({ state: 'closed' }), 'live')).toBe('closed')
  })
})

describe('what a project shows', () => {
  const status = {
    chosen: null,
    suggested: 'live' as const,
    repositoryLimit: 'review' as const,
    finishLine: 'review' as const,
    limits: { maxCiFixes: 2, maxReviewRounds: 5 },
    options: DEFAULT_SHIP_OPTIONS,
    forbidden: [],
    deployedOnce: false,
    recommended: recommendDelivery({ hasRemote: true, solo: false, protectedBranch: false, liveAddress: false }),
    decided: false,
    fullSuite: { chosen: null, repository: null, place: 'local' as const },
  }

  it('offers only the finish lines the repository allows', () => {
    expect(reachableFinishLines(status)).toEqual(['pull-request', 'review'])
    expect(reachableFinishLines({ repositoryLimit: null })).toHaveLength(6)
    // A repository that stops at merged keeps work on pull requests, so landing on main is out of reach.
    expect(reachableFinishLines({ repositoryLimit: 'merged' })).not.toContain('main')
  })

  it('explains shipping in the person’s language, with the repository’s limit', () => {
    expect(shipExplanation(status, (key, values) => translate('en', key, values))).toEqual([
      'Ramu opens a pull request, fixes failing checks and answers review comments until it is approved. You merge it.',
      'This repository’s ramu.json stops shipping at Approved pull request (you merge).',
    ])
    expect(shipExplanation(status, (key, values) => translate('id', key, values))[1]).toBe(
      'ramu.json repositori ini menghentikan ship di Pull request disetujui (kamu yang merge).',
    )
  })

  it('describes the finish line being picked before the host answers', () => {
    const en = (key: string, values?: Record<string, string | number>) => translate('en', key, values)
    expect(shipExplanation(status, en, 'pull-request')[0]).toBe(
      'Ramu opens a pull request and fixes failing checks until they pass. You review and merge it.',
    )
  })
})

it('says what Ship did unasked, and that it was undone', () => {
  const t = (key: string, values?: Record<string, string | number>) => translate('en', key, values)
  const entry = { number: 42, from: 'aaaaaaa111', to: 'bbbbbbb222' }
  expect(shipActivityText(entry, t)).toEqual({
    title: 'Fixed failing checks on #42',
    detail: 'Pushed aaaaaaa..bbbbbbb',
  })
  expect(shipActivityText({ ...entry, number: null, undoneAt: 1 }, t)).toEqual({
    title: 'Fixed failing checks',
    detail: 'Undone with a revert',
  })
})

describe('what Ship may do without asking', () => {
  it('sends fix replies and keeps deploying by default, and merges only when asked to', () => {
    expect(shipOptions(undefined)).toEqual({
      autoShip: false,
      sendReplies: true,
      autoMerge: false,
      autoDeploy: true,
      push: false,
      archive: false,
    })
    expect(shipOptions({ autoMerge: true }).autoMerge).toBe(true)
  })

  it('lets a repository keep a step with a person, never give one away', () => {
    expect(shipOptions({ autoMerge: true, sendReplies: true }, { autoMerge: true, sendReplies: true })).toMatchObject({
      sendReplies: false,
      autoMerge: false,
      autoDeploy: true,
    })
    // Nothing a repository says turns on what the person left off.
    expect(shipOptions({ autoMerge: false }, {}).autoMerge).toBe(false)
  })

  it('offers only the choices the finish line reaches', () => {
    expect(shipOptionsFor('pull-request')).toEqual(['autoShip'])
    expect(shipOptionsFor('review')).toEqual(['autoShip', 'sendReplies'])
    expect(shipOptionsFor('merged')).toEqual(['autoShip', 'sendReplies', 'autoMerge', 'archive'])
    expect(shipOptionsFor('main')).toEqual(['autoShip', 'push', 'archive'])
    expect(shipOptionsFor('live')).toEqual(['autoShip', 'sendReplies', 'autoMerge', 'autoDeploy', 'archive'])
  })
})

describe('how Ramu recommends a project’s threads end', () => {
  const facts = { hasRemote: true, solo: true, protectedBranch: false, liveAddress: false }

  it('lands a solo or unpublished repository on main, pushing it, and ships and archives by itself', () => {
    for (const recommended of [recommendDelivery(facts), recommendDelivery({ ...facts, hasRemote: false })])
      expect(recommended).toMatchObject({
        finishLine: 'main',
        options: { autoShip: true, push: true, archive: true, autoMerge: false },
      })
  })

  it('sends a team’s or a protected repository through a merged pull request', () => {
    expect(recommendDelivery({ ...facts, solo: false })).toMatchObject({
      finishLine: 'merged',
      options: { autoShip: true, archive: true, push: false },
    })
    expect(recommendDelivery({ ...facts, protectedBranch: true }).finishLine).toBe('merged')
  })

  it('goes live for a project with a live address', () => {
    expect(recommendDelivery({ ...facts, liveAddress: true }).finishLine).toBe('live')
  })

  it('offers the recommendation first and tagged, the same only when asked, then the rest by group', () => {
    const t = (key: string, values?: Record<string, string | number>) => translate('en', key, values)
    const choices = deliveryChoices(
      { recommended: recommendDelivery(facts), repositoryLimit: null, forbidden: ['push'] },
      t,
    )
    expect(choices.map((choice) => [choice.label, choice.group ?? null, !!choice.more])).toEqual([
      ['Land on main (no PR)', null, false],
      ['Land on main (no PR), only when I ask', null, false],
      // Landing on main has its group to itself, so every other line is less likely and folded.
      ['Pull request (you merge)', 'Review first', true],
      ['Approved pull request (you merge)', 'Review first', true],
      ['Merge pull request after checks', 'Review first', true],
      ['Merge and deploy a preview', 'Deploy', true],
      ['Live in production', 'Deploy', true],
    ])
    expect(choices.filter((choice) => choice.recommended)).toHaveLength(1)
    expect(choices[0]!.options).toMatchObject({ autoShip: true, push: false, archive: true })
    expect(choices[1]!.options.autoShip).toBe(false)
    // The card says what the Delivery settings say, with why it is recommended.
    expect(choices[0]!.description).toBe(
      `${finishLineHelp('main', choices[0]!.options, t)} Only you work on it and main is not protected, so finished work lands on main and is pushed.`,
    )
    expect(choices[2]!.description).toBe(finishLineHelp('pull-request', choices[2]!.options, t))
    expect(new Set(choices.map((choice) => choice.description)).size).toBe(choices.length)
  })

  it('keeps the recommendation’s own group in view', () => {
    const t = (key: string, values?: Record<string, string | number>) => translate('en', key, values)
    const choices = deliveryChoices(
      { recommended: recommendDelivery({ ...facts, solo: false }), repositoryLimit: null, forbidden: [] },
      t,
    )
    expect(choices.filter((choice) => !choice.more).map((choice) => choice.finishLine)).toEqual([
      'merged',
      'merged',
      'pull-request',
      'review',
    ])
  })

  it('says what each finish line leaves for the person, following merging and pushing', () => {
    const t = (key: string, values?: Record<string, string | number>) => translate('en', key, values)
    const off = { autoMerge: false, push: false }
    // Every finish line has its own description, in Indonesian too.
    const all = FINISH_LINES.map((line) => finishLineHelp(line, off, t))
    expect(new Set(all).size).toBe(FINISH_LINES.length)
    for (const line of FINISH_LINES)
      expect(finishLineHelp(line, off, (key, values) => translate('id', key, values))).not.toBe(
        all[FINISH_LINES.indexOf(line)],
      )
    expect(finishLineHelp('merged', off, t)).toContain('Ramu asks you to merge it')
    expect(finishLineHelp('merged', { ...off, autoMerge: true }, t)).toContain('You only approve it')
    expect(finishLineHelp('main', off, t)).toContain('You push main when you want to')
    expect(finishLineHelp('main', { ...off, push: true }, t)).toContain('then pushes main')
  })

  it('sets up a picked finish line the way the recommendation would, keeping what the repository forbids off', () => {
    const status = {
      recommended: recommendDelivery(facts),
      repositoryLimit: 'merged' as const,
      forbidden: ['archive' as const],
    }
    // The recommendation lands on main, which this repository rules out, so its latest allowed line is offered.
    expect(recommendedFinishLine(status)).toBe('merged')
    expect(deliverySetup(status, 'main', true)).toMatchObject({ autoShip: true, push: true, archive: false })
    expect(deliverySetup(status, 'review', false)).toMatchObject({ autoShip: false, push: false })
  })

  it('shows a choice the repository keeps with a person as off and says why', () => {
    const say = (key: string, values?: Record<string, string | number>) => translate('en', key, values)
    const status = {
      options: shipOptions({ autoMerge: true }, { autoMerge: true }),
      forbidden: ['autoMerge' as const],
      deployedOnce: false,
    }
    expect(shipOptionRow(status, 'autoMerge', say)).toMatchObject({
      title: 'Merge when approved',
      help: 'This repository’s ramu.json keeps this with a person.',
      on: false,
      locked: true,
    })
    // Until the first production deploy was allowed, the choice says it has not started applying.
    expect(shipOptionRow(status, 'autoDeploy', say).help).toMatch(
      /Applies after the first production deploy is allowed\.$/,
    )
    expect(shipOptionRow({ ...status, deployedOnce: true }, 'autoDeploy', say).help).not.toMatch(/Applies after/)
  })

  it('says what replies it posted and what undoing them does', () => {
    const say = (key: string, values?: Record<string, string | number>) => translate('en', key, values)
    const entry = { kind: 'replies-sent' as const, number: 42, url: 'https://example.com/pr/42', replies: 2 }
    expect(shipActivityText(entry, say)).toEqual({
      title: 'Replied to reviewers on #42',
      detail: '2 replies reporting fixes',
    })
    expect(shipUndoText(entry, say)).toEqual({
      title: 'Delete these replies?',
      body: 'Ramu deletes the replies it posted on #42. The fixes stay pushed.',
      confirm: 'Delete replies',
    })
  })
})
