import { expect, it } from 'vitest'
import { agentErrorView } from '../src/chat/agentErrorView'
import { failedResult, failureEchoes } from '../src/chat/turnResult'

it('offers the step that fixes a known error', () => {
  expect(agentErrorView("The 'gpt-6.1-sol' model is not supported when using Codex with a ChatGPT account.")).toEqual({
    title: 'This model isn’t available',
    action: 'model',
  })
  expect(agentErrorView('Not logged in. Please run /login').action).toBe('providers')
  expect(agentErrorView('Cannot use this model: gpt-9-mega').action).toBe('model')
  expect(agentErrorView('429 Too many requests').action).toBe('retry')
})

it('sends a provider with no login on to Providers, not to the model picker', () => {
  expect(agentErrorView('The default Claude login is turned off in Settings → Providers.')).toEqual({
    title: 'A login is turned off',
    action: 'providers',
  })
  expect(agentErrorView('No enabled Claude login is available on this host.').action).toBe('providers')
})

it('says Grok Build refused the plan, without claiming a paying person has none', () => {
  expect(agentErrorView('[plan_required] Cloud Agent is not available for free users. Please upgrade to Pro.')).toEqual(
    {
      title: 'This plan doesn’t include this',
      action: 'providers',
    },
  )
})

it('reads a used-up free allowance as a limit, though it suggests an upgrade', () => {
  expect(agentErrorView("You've hit your usage limit. Upgrade to Pro for more.").title).toBe(
    'The provider is limiting requests',
  )
})

it('stays general for anything else', () => {
  expect(agentErrorView('Process exited with code 1').title).toBe('The agent stopped with an error')
})

it('reads a refused model change as such, whatever the reason inside it says', () => {
  expect(
    agentErrorView(
      'The model change could not be applied: The conversation is too large to carry to Claude in one handoff.',
    ),
  ).toEqual({ title: 'Model not changed', action: 'continue' })
  expect(agentErrorView('The model change could not be applied: Codex is not signed in')).toEqual({
    title: 'Model not changed',
    action: 'model',
  })
})

it('offers a larger model for a message too large to send, and a retry for a thread an older version stopped', () => {
  expect(agentErrorView('This message is too large to send to Claude in one piece. It waits in the queue.')).toEqual({
    title: 'Message too large',
    action: 'model',
  })
  expect(agentErrorView('The conversation is too large to carry to Claude in one handoff.').action).toBe('retry')
})

const REFUSED =
  "Claude Code can't use your Claude subscription, usually because a payment is past due · Pay or renew at https://claude.ai/settings/billing"

it('sends a refused subscription to the logins, not to a retry', () => {
  expect(agentErrorView(REFUSED)).toEqual({ title: 'Subscription needs attention', action: 'providers' })
})

it('finds a reply that only repeats why its turn failed, and no other', () => {
  const echo = { kind: 'text', text: REFUSED } as const
  const kept = { kind: 'text', text: 'Done.' } as const
  const fail = { kind: 'result', isError: true, text: REFUSED, costUsd: null } as const
  expect([...failureEchoes([echo, fail])]).toEqual([echo])
  expect(failureEchoes([kept, fail]).size).toBe(0)
  // A message from the person in between: the reply belonged to an earlier turn.
  expect(failureEchoes([echo, { kind: 'user', text: 'Go' }, fail]).size).toBe(0)
  expect(failedResult(fail)).toBe(true)
  expect(failedResult({ ...fail, isError: false })).toBe(false)
  expect(failedResult({ ...fail, text: 'interrupted' })).toBe(false)
})
