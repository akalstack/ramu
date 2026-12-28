import { describe, expect, it } from 'vitest'
import { translate, type TranslationValues } from '../src/i18n'
import type { LearningJob } from '../src/types'
import {
  learningCounts,
  learningLine,
  readLearningProposal,
  reviewsForTurn,
  suggestionText,
  undoneText,
  waitingReviews,
} from '../src/learningReviews'

const job = (over: Partial<LearningJob>): LearningJob => ({
  id: 'j',
  sessionId: 's',
  projectId: null,
  seq: 5,
  status: 'pending',
  createdAt: 1,
  error: null,
  proposal: null,
  ...over,
})
const proposal = JSON.stringify({
  checkpoint: 'x',
  memories: [{}, {}],
  skills: [{ name: 'new' }, { id: 'k', name: 'old' }],
  archive: [],
})
const changes = {
  memories: [{ id: 'm', title: 'Note', action: 'added' as const, updatedAt: 2 }],
  skills: [{ id: 'k', name: 'old', before: 1, after: 2 }],
}

describe('learningLine', () => {
  it('reads a proposal waiting for Apply', () => {
    expect(learningLine(job({ proposal }))).toEqual({
      state: 'proposed',
      saved: { notes: 0, newSkills: 0, updatedSkills: 0 },
      waiting: { notes: 2, newSkills: 1, updatedSkills: 1 },
    })
  })
  it('counts each part of a note a review splits as a note waiting for Apply', () => {
    const splitOnly = JSON.stringify({
      checkpoint: '',
      memories: [],
      split: [
        {
          id: 'm',
          notes: [
            { title: 'A', content: 'a' },
            { title: 'B', content: 'b' },
          ],
          reason: 'two facts',
        },
      ],
      skills: [],
      archive: [],
    })
    expect(learningLine(job({ proposal: splitOnly }))?.waiting).toEqual({ notes: 2, newSkills: 0, updatedSkills: 0 })
    expect(readLearningProposal(splitOnly)?.memories).toEqual([
      { title: 'A', content: 'a', reason: 'two facts' },
      { title: 'B', content: 'b', reason: 'two facts' },
    ])
  })
  it('reads what was saved, and what was taken back', () => {
    expect(learningLine(job({ status: 'applied', changes }))).toMatchObject({
      state: 'saved',
      saved: { notes: 1, newSkills: 0, updatedSkills: 1 },
    })
    expect(learningLine(job({ status: 'undone', changes }))?.state).toBe('undone')
  })
  it('shows nothing for a review with nothing to save or one that is not finished', () => {
    // Reviews stored before session checkpoints were gone still hold one.
    const nothing = JSON.stringify({ checkpoint: 'x', memories: [], skills: [], archive: [] })
    expect(learningLine(job({ proposal: nothing }))).toBeNull()
    expect(learningLine(job({ status: 'applied' }))).toBeNull()
    expect(learningLine(job({ status: 'queued' }))).toBeNull()
    expect(learningLine(job({ status: 'failed' }))).toBeNull()
    expect(learningLine(job({ proposal: 'not json' }))).toBeNull()
  })
})

it('lists reviews waiting for the person, newest first, and finds the one for a turn', () => {
  const jobs = [
    job({ id: 'a', proposal, createdAt: 1 }),
    job({ id: 'b', proposal, createdAt: 3, seq: 9 }),
    job({ id: 'c', status: 'applied', changes }),
  ]
  expect(waitingReviews(jobs).map((entry) => entry.id)).toEqual(['b', 'a'])
  expect(reviewsForTurn(jobs, 's', [6, 9]).map((entry) => entry.id)).toEqual(['b'])
  expect(reviewsForTurn(jobs, 'other', [6, 9])).toEqual([])
})

it('lists the skill fixes made during a turn before the review of the whole turn', () => {
  const jobs = [
    job({ id: 'review', seq: 20 }),
    job({ id: 'later-fix', seq: 14, inUse: true }),
    job({ id: 'early-fix', seq: 8, inUse: true }),
    job({ id: 'other-turn-fix', seq: 3, inUse: true }),
    job({ id: 'other-turn', seq: 4 }),
  ]
  expect(reviewsForTurn(jobs, 's', [5, 9, 20]).map((entry) => entry.id)).toEqual(['early-fix', 'later-fix', 'review'])
})

it('keeps the review of each result a carried-on turn ended on, and none whose events are gone or not read yet', () => {
  const jobs = [
    job({ id: 'second', seq: 20 }),
    job({ id: 'first', seq: 9 }),
    job({ id: 'past-the-end', seq: 800 }),
    job({ id: 'cleared', seq: -3 }),
    job({ id: 'cleared-fix', seq: -4, inUse: true }),
  ]
  expect(reviewsForTurn(jobs, 's', [5, 9, 14, 20]).map((entry) => entry.id)).toEqual(['first', 'second'])
  expect(reviewsForTurn(jobs, 's', [])).toEqual([])
})

describe('the words of a review', () => {
  const say = (text: string, values?: TranslationValues) => translate('en', text, values)
  it('counts only what it touches, one and many apart', () => {
    expect(learningCounts({ notes: 2, newSkills: 1, updatedSkills: 0 }, say)).toBe('2 notes, 1 new skill')
    expect(learningCounts({ notes: 1, newSkills: 0, updatedSkills: 3 }, say)).toBe('1 note, 3 updated skills')
  })
  it('says what a waiting one would save', () => {
    expect(suggestionText(learningLine(job({ proposal }))!, say)).toBe(
      'Ramu can save 2 notes, 1 new skill, 1 updated skill',
    )
  })
  it('says how many items Undo left because they changed since', () => {
    expect(undoneText(0, say)).toBe('Undone')
    expect(undoneText(1, say)).toBe('Undone. 1 item changed since, so it was kept.')
    expect(undoneText(2, say)).toBe('Undone. 2 items changed since, so they were kept.')
  })
})
