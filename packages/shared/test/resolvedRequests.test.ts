import { describe, expect, it } from 'vitest'
import { elicitationAnswers, elicitationOutcome, secretFields, secretOutcome } from '../src/chat/resolvedRequests'
import type { AgentElicitation, AgentEvent } from '../src/types'

type SecretRequest = Extract<AgentEvent, { kind: 'secret-request' }>

const form: AgentElicitation = {
  requestId: 'e1',
  serverName: 'Linear',
  message: 'Pick a team',
  mode: 'form',
  fields: [
    {
      id: 'team',
      label: 'Team',
      type: 'string',
      required: true,
      options: [
        { value: 'eng', label: 'Engineering' },
        { value: 'ops', label: 'Operations' },
      ],
    },
    { id: 'notify', label: 'Notify', type: 'boolean', required: false, options: [] },
    {
      id: 'labels',
      label: 'Labels',
      type: 'array',
      required: false,
      options: [
        { value: 'bug', label: 'Bug' },
        { value: 'ui', label: 'UI' },
      ],
    },
    { id: 'note', label: 'Note', type: 'string', required: false, options: [] },
  ],
}

describe('elicitationOutcome', () => {
  it('reads each way a form ends', () => {
    expect(elicitationOutcome('answered')).toEqual({ text: 'Submitted', done: true })
    expect(elicitationOutcome('declined')).toEqual({ text: 'Declined', done: false })
    expect(elicitationOutcome('cancelled')).toEqual({ text: 'Cancelled', done: false })
    expect(elicitationOutcome(undefined)).toEqual({ text: 'Cancelled', done: false })
  })
})

describe('elicitationAnswers', () => {
  it('reads values as the person picked them and leaves out empty fields', () => {
    expect(
      elicitationAnswers(form, { team: 'eng', notify: 'true', labels: JSON.stringify(['bug', 'ui']), note: '' }),
    ).toEqual([
      { label: 'Team', value: 'Engineering' },
      { label: 'Notify', value: 'Yes', translate: true },
      { label: 'Labels', value: 'Bug, UI' },
    ])
  })

  it('keeps a typed value and survives a broken list', () => {
    expect(elicitationAnswers(form, { note: 'ship it', labels: 'not json' })).toEqual([
      { label: 'Note', value: 'ship it' },
    ])
  })

  it('has nothing to show before anything was sent', () => {
    expect(elicitationAnswers(form, undefined)).toEqual([])
  })
})

describe('secret requests', () => {
  const request: SecretRequest = {
    kind: 'secret-request',
    requestId: 's1',
    label: 'Vercel token',
    reason: 'Deploys the preview',
    envName: 'VERCEL_TOKEN',
    url: 'https://vercel.com/account/tokens',
  }

  it('says how a secret request ended', () => {
    expect(secretOutcome(request, 'saved')).toEqual({ text: 'Saved for this thread', done: true })
    expect(secretOutcome(request, 'saved-env')).toEqual({
      text: 'Saved and kept as {0}',
      values: { 0: 'VERCEL_TOKEN' },
      done: true,
    })
    expect(secretOutcome({ ...request, more: [{ label: 'Team ID' }] }, 'saved-env').text).toBe(
      'Saved, some kept for later threads',
    )
    expect(secretOutcome(request, 'declined').done).toBe(false)
    expect(secretOutcome(request, 'timed_out').text).toBe('Timed out')
    expect(secretOutcome(request, undefined).text).toBe('Cancelled')
  })

  it('lists what was asked for, never a value', () => {
    expect(
      secretFields({ ...request, placeholder: 'tok_…', more: [{ label: 'Team ID', placeholder: 'team_…' }] }),
    ).toEqual([
      { label: 'Vercel token', envName: 'VERCEL_TOKEN', url: 'https://vercel.com/account/tokens' },
      { label: 'Team ID' },
    ])
  })
})
