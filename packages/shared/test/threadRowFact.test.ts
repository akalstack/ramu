import { expect, it } from 'vitest'
import { showsStateWord, threadRowFact } from '../src/chat/threadRowFact'

const pr = { number: 231 }

it('shows the pull request first, then the branch, then nothing', () => {
  expect(threadRowFact({ pullRequest: pr, branch: 'feat/x' })).toEqual({ kind: 'pull-request', pullRequest: pr })
  expect(threadRowFact({ pullRequest: null, branch: 'feat/x' })).toEqual({ kind: 'branch', branch: 'feat/x' })
  expect(threadRowFact({ branch: '  ' })).toBeNull()
  expect(threadRowFact({})).toBeNull()
})

it('gives a row a state word only while there is something to say', () => {
  for (const kind of ['working', 'approval', 'input', 'failed', 'waiting', 'limit'])
    expect(showsStateWord({ kind })).toBe(true)
  // Finished shows its check and time alone; an idle thread shows its time alone.
  expect(showsStateWord({ kind: 'finished' })).toBe(false)
  expect(showsStateWord(null)).toBe(false)
  expect(showsStateWord(undefined)).toBe(false)
})
