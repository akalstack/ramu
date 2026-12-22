import { expect, it } from 'vitest'
import { CHECKS_RERUN, checksRerunLabel } from '../src/checksRerun'
import { indonesian } from '../src/locales/id'

it('has an Indonesian sentence for everything a re-run says', () => {
  for (const text of Object.values(CHECKS_RERUN)) expect(indonesian[text], text).toBeTruthy()
})

it('shows only a real failure as failed', () => {
  const rerun = { id: '1', url: '', note: { text: '' } }
  expect(checksRerunLabel({ ...rerun, state: 'failed' })).toEqual({ text: 'Failed', tone: 'bad' })
  expect(checksRerunLabel({ ...rerun, state: 'failed', checks: [{ name: 'Vercel', url: null }] }).tone).toBe('muted')
  expect(checksRerunLabel({ ...rerun, state: 'waiting' }).tone).toBe('muted')
})
