import { describe, expect, it } from 'vitest'
import { CI_WAIT_REFUSAL, ciWaitRefusal } from '../src/ciWaitCommands'

describe('ciWaitRefusal', () => {
  const blocked = [
    'gh pr checks --watch',
    'gh pr checks 42 --watch',
    'gh pr checks 42 --watch=true --interval 10',
    'gh pr checks 42 -w',
    'gh pr checks 42 -fw',
    'gh run watch',
    'gh run watch 123456',
    'gh run watch 123456 --exit-status',
    'gh event listen',
    'gh event listen --type check_run',
    'cd repo && gh pr checks --watch',
    'FOO=1 env gh run watch 999',
    'npx gh pr checks --watch',
    'timeout 600 gh run watch 123',
    'bash -c "gh pr checks --watch"',
    "sh -lc 'gh run watch 42'",
    'sleep 30 && gh pr checks 42',
    'sleep 300 && gh pr view 42 --json statusCheckRollup',
    'sleep 60; gh run view 123',
    'sleep 120s && gh run list',
    'sleep 2m && gh pr status',
    'sleep 1m && glab ci status',
    'sleep 45 && glab mr view 12',
    'sleep 60 && gh api repos/org/repo/commits/sha/check-runs',
    'sleep 60 && gh pr merge 42 --auto --squash',
    'while true; do gh pr checks 42; sleep 10; done',
    'until gh pr checks 42; do sleep 5; done',
    'while gh run view 123 | grep -q in_progress; do sleep 15; done',
    'until gh pr merge 42 --auto --squash; do sleep 5; done',
    'for i in 1 2 3; do gh pr merge 42 --auto --squash && break; sleep 5; done',
    'while true; do glab ci status; sleep 10; done',
    'while ! gh api repos/o/r/actions/runs/1 | grep -q completed; do sleep 10; done',
  ]

  it.each(blocked)('blocks %s', (command) => {
    expect(ciWaitRefusal(command)).toBe(CI_WAIT_REFUSAL)
  })

  const allowed = [
    '',
    'gh pr checks',
    'gh pr checks 42',
    'gh pr checks 42 --json name,state,conclusion',
    'gh pr view 42',
    'gh pr view 42 --json statusCheckRollup',
    'gh pr status',
    'gh pr list',
    'gh run list',
    'gh run view 123456',
    'gh run view 123456 --log-failed',
    'gh run rerun 123456',
    'gh pr merge 42 --squash',
    'gh pr merge 42 --auto --squash',
    'glab ci status',
    'glab mr view 12',
    'sleep 5 && gh pr checks 42',
    'sleep 29 && gh pr checks 42',
    'sleep 60 && echo done',
    'sleep 30 && curl http://localhost:3000/health',
    'echo "never run gh pr checks --watch"',
    'git commit -m "block gh run watch and sleep 300 && gh pr view"',
    'rg "gh run watch" packages/',
    'grep -rn "gh pr checks --watch" apps/server/',
    'while read -r line; do echo "$line"; done',
    'while ! curl -sf http://localhost:3000; do sleep 2; done',
    'for f in *.ts; do echo "$f"; done',
  ]

  it.each(allowed)('allows %s', (command) => {
    expect(ciWaitRefusal(command)).toBeNull()
  })

  it('ignores null and undefined', () => {
    expect(ciWaitRefusal(undefined)).toBeNull()
    expect(ciWaitRefusal(null)).toBeNull()
  })
})
