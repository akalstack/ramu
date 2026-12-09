import { expect, it } from 'vitest'
import { heldDetail } from '../src/needs-you/heldDetail'

it('says why cleanup held a thread and what it would have done', () => {
  const held = { taskId: 't', title: 'T', projectId: 'p', at: 0 }
  expect(heldDetail({ ...held, reason: 'uncommitted', due: 'archive' })).toBe(
    'Uncommitted changes · Due to be archived',
  )
  expect(heldDetail({ ...held, reason: 'unpushed', due: 'delete' })).toBe('Commits not pushed · Due to be deleted')
})
