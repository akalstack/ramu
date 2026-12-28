import { describe, expect, it } from 'vitest'
import { copiedMessage, messageSender, sameSender, senderLabel } from '../src/chat/messageSender'
import type { MessageOrigin } from '../src/types/agent'

const say = (text: string, values: Record<string, string> = {}) =>
  text.replace(/\{(\w+)\}/g, (_all, key: string) => values[key] ?? '')

const label = (from: MessageOrigin) => {
  const sender = messageSender(from)
  if (sender.kind === 'person') throw new Error('expected another sender')
  return senderLabel(sender, say)
}

describe('messageSender', () => {
  it('reads a message with no stored origin as the person’s own', () => {
    expect(messageSender(undefined)).toEqual({ kind: 'person' })
  })

  it('names a thread or chat that wrote it, linking the thread', () => {
    const from: MessageOrigin = { kind: 'thread-message', taskId: 't1', title: 'Plan the launch' }
    expect(messageSender(from)).toMatchObject({ kind: 'thread', taskId: 't1' })
    expect(label(from)).toBe('Message from Plan the launch')
    expect(label({ kind: 'thread-message', title: 'x', ramuChat: true })).toBe('Message from a project in Ramu')
  })

  it('names a report by the thread it reports on', () => {
    const from = {
      kind: 'thread-report',
      taskId: 't2',
      title: 'Fix login',
      outcome: 'finished',
    } as unknown as MessageOrigin
    expect(messageSender(from)).toMatchObject({ kind: 'report', taskId: 't2' })
    expect(label(from)).toBe('Report from Fix login')
  })

  it('names Ramu for its own notices', () => {
    const from: MessageOrigin = { kind: 'ramu', title: 'Check failed: {0}', values: { 0: 'pnpm test' } }
    expect(messageSender(from)).toEqual({ kind: 'ramu', title: 'Check failed: {0}', values: { 0: 'pnpm test' } })
    expect(label(from)).toBe('Ramu')
  })

  it('names a routine by the routine the host stored, and by its card title on older transcripts', () => {
    const stored: MessageOrigin = {
      kind: 'ramu',
      title: 'It happened: {0}',
      values: { 0: 'Deploy watch' },
      routine: { id: 'r1', name: 'Deploy watch' },
    }
    expect(messageSender(stored)).toEqual({ kind: 'routine', name: 'Deploy watch', routineId: 'r1' })
    expect(label(stored)).toBe('Routine · Deploy watch')
    expect(messageSender({ kind: 'ramu', title: 'Routine: {0}', values: { 0: 'Daily digest' } })).toEqual({
      kind: 'routine',
      name: 'Daily digest',
    })
    expect(label({ kind: 'ramu', title: 'Scheduled message: {0}', values: { 0: 'Standup' } })).toBe('Routine · Standup')
  })

  it('names someone in a chat app with the app', () => {
    const from: MessageOrigin = { kind: 'channel-message', channel: 'Telegram', sender: 'Budi', detail: 'hi' }
    expect(messageSender(from)).toMatchObject({ kind: 'channel', sender: 'Budi', channel: 'Telegram' })
    expect(label(from)).toBe('Budi via Telegram')
  })

  it('keeps what the owner wrote in a chat app of their own as their message, without the agent’s framing', () => {
    expect(
      messageSender({ kind: 'channel-message', channel: 'Slack', sender: 'Ahmad', detail: 'ship it', owner: true }),
    ).toEqual({ kind: 'person', via: 'Slack', text: 'ship it' })
  })

  it('joins messages only when one sender wrote both, and never the person’s own or a report', () => {
    const plan: MessageOrigin = { kind: 'thread-message', taskId: 't1', title: 'Plan', detail: 'a' }
    expect(sameSender(plan, { ...plan, title: 'Plan, renamed', detail: 'b' })).toBe(true)
    expect(sameSender(plan, { ...plan, taskId: 't2' })).toBe(false)
    expect(sameSender(plan, { ...plan, host: 'Studio' })).toBe(false)
    expect(sameSender(undefined, undefined)).toBe(false)
    const report: MessageOrigin = { kind: 'thread-report', taskId: 't1', title: 'Plan' } as MessageOrigin
    expect(sameSender(report, report)).toBe(false)
    const run = (id: string): MessageOrigin => ({ kind: 'ramu', title: 'Routine: {0}', routine: { id, name: 'Daily' } })
    expect(sameSender(run('a'), run('a'))).toBe(true)
    expect(sameSender(run('a'), run('b'))).toBe(false)
  })

  it('puts the sender on what is copied, so it never reads as the person’s own', () => {
    const say = (text: string, values?: Record<string, string>) => text.replace('{0}', values?.['0'] ?? '')
    expect(copiedMessage({ kind: 'thread-message', title: 'Plan' }, 'Start now', say)).toBe(
      'Message from Plan:\n\nStart now',
    )
  })
})
