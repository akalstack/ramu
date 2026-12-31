import { ASKER_PROVIDER_REFUSED } from '../src/providers/askers'
import { expect, it } from 'vitest'
import { agentErrorView, cardGoesOn } from '../src/chat/agentErrorView'
import { failedResult, failureEchoes, fruitlessRetries } from '../src/chat/turnResult'
import { RESUME_PROMPT } from '../src/chat/visibleMessage'
import type { AgentEvent } from '../src/types'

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

it('sends a thread whose folder is gone on to a new thread, not to a retry that cannot work', () => {
  expect(agentErrorView('The folder this thread works in is gone: /work/shop. Put it back where it was.')).toEqual({
    title: 'The folder is gone',
    action: 'continue',
  })
  // Its card carries both steps, so the strip above the message box does not say it again.
  expect(cardGoesOn('The folder this thread works in is gone: /work/shop.')).toBe(true)
  expect(cardGoesOn('429 Too many requests')).toBe(false)
  expect(cardGoesOn(undefined)).toBe(false)
  // An unplugged drive is not a folder that is gone.
  expect(agentErrorView('The drive with this folder is not connected: /Volumes/Work/shop. Connect it.')).toEqual({
    title: 'The drive is not connected',
    action: 'retry',
  })
})

it('finds each Try again that only failed the same way again', () => {
  const failed = (text: string): AgentEvent[] => [
    { kind: 'result', isError: true, text, costUsd: null } as AgentEvent,
    { kind: 'state', state: 'failed' } as AgentEvent,
  ]
  const retry = (): AgentEvent => ({ kind: 'user', text: RESUME_PROMPT }) as AgentEvent
  const [same, other, worked, after] = [retry(), retry(), retry(), retry()]
  const events = [
    { kind: 'user', text: 'go' } as AgentEvent,
    ...failed('Location not found'),
    same,
    ...failed('Location not found'),
    other,
    ...failed('Another reason'),
    worked,
    { kind: 'text', text: 'Back at it' } as AgentEvent,
    ...failed('Another reason'),
    { kind: 'user', text: 'my own words' } as AgentEvent,
    ...failed('Another reason'),
    after,
  ]
  expect([...fruitlessRetries(events)]).toEqual([same])
})

it('offers the way back where a thread may not run', () => {
  expect(agentErrorView(ASKER_PROVIDER_REFUSED).action).toBe('switch-back')
})
