import { expect, it } from 'vitest'
import { agentErrorView } from '../src/chat/agentErrorView'

it('offers the step that fixes a known error', () => {
  expect(agentErrorView("The 'gpt-6.1-sol' model is not supported when using Codex with a ChatGPT account.")).toEqual({
    title: 'This model isn’t available',
    action: 'model',
  })
  expect(agentErrorView('Not logged in. Please run /login').action).toBe('providers')
  expect(agentErrorView('Cannot use this model: gpt-9-mega').action).toBe('model')
  expect(agentErrorView('429 Too many requests').action).toBe('retry')
})

it('says a free Cursor account needs a paid plan instead of offering a retry', () => {
  expect(agentErrorView('[plan_required] Cloud Agent is not available for free users. Please upgrade to Pro.')).toEqual(
    {
      title: 'This account needs a paid plan',
      action: 'providers',
    },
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
  ).toEqual({ title: 'Model not changed', action: 'model' })
  expect(agentErrorView('The model change could not be applied: Codex is not signed in')).toEqual({
    title: 'Model not changed',
    action: 'model',
  })
})
