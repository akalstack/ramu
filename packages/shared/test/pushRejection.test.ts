import { describe, expect, it } from 'vitest'
import { isNonFastForwardPush, pushRejectionOf } from '../src/pushRejection'

const RAW = `git push failed: To bitbucket.org:o/r.git
 ! [rejected]        fix/x -> fix/x (non-fast-forward)
hint: Updates were rejected because the tip of your current branch is behind its remote counterpart. If you want to integrate the remote changes, use 'git pull' before pushing again.`

describe('push rejection', () => {
  it('recognises a non-fast-forward rejection in its common wordings', () => {
    expect(isNonFastForwardPush(RAW)).toBe(true)
    expect(isNonFastForwardPush('! [rejected] a -> a (fetch first)')).toBe(true)
    expect(isNonFastForwardPush('hint: Updates were rejected because the remote contains work that you do')).toBe(true)
  })
  it('leaves other failures alone', () => {
    expect(isNonFastForwardPush('remote: Permission denied')).toBe(false)
    expect(isNonFastForwardPush('! [remote rejected] a -> a (pre-receive hook declined)')).toBe(false)
  })
  it('reads a rejection from a host result or from an older host’s raw error', () => {
    expect(pushRejectionOf({ pushRejected: { reason: 'conflicts', details: 'd' } })).toEqual({
      reason: 'conflicts',
      details: 'd',
    })
    expect(pushRejectionOf({})).toBeNull()
    expect(pushRejectionOf(new Error(RAW))).toEqual({ reason: 'behind', details: RAW })
    expect(pushRejectionOf(new Error('boom'))).toBeNull()
  })
})
