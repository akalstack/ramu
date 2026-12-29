import { expect, it } from 'vitest'
import { CHAT_APPS, chatAppLines, chatAppState, whoCanWrite } from '../src/chatAppSetup'
import { CHANNEL_KINDS, type ChannelInfo } from '../src/types/channels'

const channel = (change: Partial<ChannelInfo> = {}): ChannelInfo => ({
  id: 'c1',
  kind: 'telegram',
  account: '@ramu_bot',
  link: '',
  owner: { id: 'me', name: 'Me' },
  linkCode: null,
  canAsk: [],
  groups: [],
  reactions: 'status',
  limitUsd: 2,
  spentUsd: 0,
  ignored: [],
  qr: null,
  state: 'connected',
  error: null,
  ...change,
})
const stands = (change: Partial<ChannelInfo>) => {
  const { text, action } = chatAppState(channel(change))
  return [text, action]
}

it('says how an app stands and the one thing to do about it', () => {
  expect(chatAppState(null)).toMatchObject({ text: 'Not set up', action: 'set-up' })
  expect(stands({})).toEqual(['Connected as {0}', 'open'])
  expect(stands({ owner: null, linkCode: '123456' })).toEqual(['{0} waits for the code from you', 'finish'])
  expect(stands({ kind: 'whatsapp', account: '', qr: 'code', state: 'connecting', owner: null })).toEqual([
    'Waiting for its code to be scanned',
    'finish',
  ])
  expect(stands({ state: 'error', error: 'refused', needsToken: true })).toEqual(['Needs sign-in', 'sign-in'])
  // WhatsApp signed the linked number out: a new code to scan, not a new set-up.
  expect(stands({ kind: 'whatsapp', qr: 'code', state: 'error', error: 'signed out' })).toEqual([
    'Needs sign-in',
    'sign-in',
  ])
  expect(chatAppState(channel({ state: 'error', error: 'No internet' }))).toMatchObject({
    text: 'Not connected',
    detail: 'No internet',
    action: 'retry',
  })
})

it('says who can write, counting nobody who cannot', () => {
  const rina = { id: 'rina', name: 'Rina' }
  const ignored = [{ ...rina, kind: 'sender' as const, count: 3, last: 1 }]
  expect(whoCanWrite(channel({ ignored })).text).toBe('Only you can write to it.')
  expect(whoCanWrite(channel({ canAsk: [rina], groups: [rina] }))).toEqual({
    text: 'You can write to it, and people you allowed: {0}. Also in groups: {1}.',
    values: { 0: '1', 1: '1' },
  })
  expect(whoCanWrite(channel({ owner: null })).text).toBe('Nobody can write to it yet.')
})

it('asks for each token an app needs in the step that says where it is', () => {
  const tokens = CHANNEL_KINDS.map((kind) => [
    kind,
    CHAT_APPS[kind].steps.flatMap((step) => (step.field ? [step.field.token] : [])),
  ])
  expect(Object.fromEntries(tokens)).toEqual({
    telegram: ['token'],
    discord: ['token'],
    slack: ['token', 'appToken'],
    whatsapp: [],
  })
})

it('says one short thing about an app nobody linked, and how a linked one stands and who can write to it', () => {
  const lines = (...args: Parameters<typeof chatAppLines>) => chatAppLines(...args).map((line) => line.text)
  expect(lines(null, 'telegram', true)).toEqual([CHAT_APPS.telegram.about])
  expect(lines(null, 'telegram', false)).toEqual(['Not set up'])
  expect(lines(channel({}), 'telegram', true)).toEqual(['Connected as {0}', 'Only you can write to it.'])
  expect(lines(channel({ owner: null }), 'telegram', true)).toEqual(['{0} waits for the code from you'])
})
