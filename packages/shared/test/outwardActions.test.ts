import { describe, expect, it } from 'vitest'
import {
  checkAction,
  describeOutward,
  flagPhrase,
  maskSensitive,
  outwardAction,
  outwardKindOf,
  scanSensitive,
  shellWords,
} from '../src/outwardActions'

// Test values only: a Visa test number, a made-up NIK, a fake GitHub token.
const CARD = '4111 1111 1111 1111'
const NIK = '3171014506900003'
const TOKEN = `ghp_${'a1B2c3D4e5'.repeat(4)}`

describe('describeOutward', () => {
  it('reads a mail send in full: every recipient, the subject and the exact body', () => {
    const recipients = Array.from({ length: 40 }, (_, i) => `person${i}@example.com`)
    const action = describeOutward(
      'mcp__gmail__send_email',
      { to: recipients.slice(0, 30).join(', '), cc: recipients.slice(30), subject: 'Q3 numbers', body: 'Hi all' },
      { server: 'Gmail', action: 'write' },
    )!
    expect(action.kind).toBe('message')
    expect(action.destination).toBe('Gmail')
    // No truncation hides a recipient.
    expect(action.recipients).toEqual(recipients)
    expect(action.subject).toBe('Q3 numbers')
    expect(action.content).toBe('Hi all')
  })

  it('names the channel a chat message goes to and reads recipient objects', () => {
    const action = describeOutward('slack_post_message', {
      channel: '#releases',
      text: 'Shipped',
      users: [{ name: 'Ana', email: 'ana@example.com' }],
    })!
    expect(action.destination).toBe('#releases')
    expect(action.recipients).toEqual(['Ana <ana@example.com>'])
  })

  it('leaves reads alone, by name or by the connector’s own mark', () => {
    expect(outwardKindOf('list_messages')).toBeNull()
    expect(outwardKindOf('get_email')).toBeNull()
    expect(describeOutward('send_email', { to: 'a@b.c' }, { action: 'read' })).toBeNull()
  })

  it('tells the kinds apart', () => {
    expect(outwardKindOf('create_charge_payment')).toBe('payment')
    expect(outwardKindOf('deleteFile')).toBe('delete')
    expect(outwardKindOf('mcp__github__push_files')).toBe('push')
    expect(outwardKindOf('add_issue_comment')).toBe('comment')
    expect(outwardKindOf('npm_publish')).toBe('publish')
  })

  it('reads shell pushes, comments, releases and deletes without running anything', () => {
    expect(describeOutward('Bash', { command: 'git push -u origin feature' })).toMatchObject({
      kind: 'push',
      destination: 'origin feature',
      targets: ['feature'],
    })
    expect(describeOutward('Bash', { command: 'git push --force origin main' })).toMatchObject({ subject: 'force' })
    expect(describeOutward('Bash', { command: `gh pr comment 12 --body "Looks good; see CI"` })).toMatchObject({
      kind: 'comment',
      destination: 'PR 12',
      content: 'Looks good; see CI',
    })
    expect(describeOutward('Bash', { command: 'rm -rf build ../other' })).toMatchObject({
      kind: 'delete',
      targets: ['build', '../other'],
    })
    expect(describeOutward('Bash', { command: 'git status && pnpm test' })).toBeNull()
    expect(shellWords(`a "b c" 'd;e' f\\ g`)).toEqual(['a', 'b c', 'd;e', 'f g'])
  })

  it('keeps the exact destination’s identity independent of recipient order and case', () => {
    const one = describeOutward('send_email', { to: 'A@x.com, b@y.com' }, { server: 'Gmail' })!
    const two = describeOutward('send_email', { to: 'b@y.com, a@x.com' }, { server: 'Gmail' })!
    const three = describeOutward('send_email', { to: 'b@y.com, c@x.com' }, { server: 'Gmail' })!
    expect(one.destinationKey).toBe(two.destinationKey)
    expect(one.destinationKey).not.toBe(three.destinationKey)
  })
})

describe('sensitive data', () => {
  it('finds card numbers, government IDs, passwords, tokens and keys, and counts them without their values', () => {
    const text = [
      `card ${CARD}`,
      `NIK ${NIK}`,
      'NPWP 01.234.567.8-901.234',
      'SSN 123-45-6789',
      'password: hunter2hunter2',
      TOKEN,
      '-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----',
    ].join('\n')
    const found = Object.fromEntries(scanSensitive(text).map((entry) => [entry.kind, entry.count]))
    expect(found).toEqual({ card: 1, 'government-id': 3, password: 1, token: 1, 'private-key': 1 })
    expect(JSON.stringify(scanSensitive(text))).not.toContain('1111')
  })

  it('masks values and keeps the last four digits so the person can tell which', () => {
    const masked = maskSensitive(`Pay with ${CARD}, token ${TOKEN}`)
    expect(masked).toBe('Pay with •••• 1111, token ••••••••')
  })

  it('leaves ordinary numbers, hashes and IDs alone', () => {
    expect(scanSensitive('Order 1234567890123 shipped; commit 3f2a9c1d0e; phone 0812-3456-7890')).toEqual([])
    // Luhn-invalid 16 digits that are not a NIK either.
    expect(scanSensitive('1234567812345678')).toEqual([])
  })

  it('masks the content a card shows and marks the call as carrying sensitive data', () => {
    const action = describeOutward('send_message', { channel: '#ops', text: `token ${TOKEN}` })!
    expect(action.content).toBe('token ••••••••')
    expect(action.sensitive).toEqual([{ kind: 'token', count: 1 }])
  })

  it('treats a connector write carrying sensitive data as outward whatever it is called', () => {
    expect(describeOutward('create_issue', { body: CARD }, { action: 'write' })?.sensitive).toEqual([
      { kind: 'card', count: 1 },
    ])
    expect(describeOutward('create_issue', { body: 'hello' }, { action: 'write' })).toBeNull()
  })
})

describe('checkAction', () => {
  const scope = (...requests: string[]) => ({ requests })

  it('flags a recipient the person never mentioned', () => {
    const action = outwardAction(
      'send_email',
      { to: 'ana@example.com, stranger@evil.test' },
      scope('Email the report to ana@example.com'),
    )!
    expect(action.flags).toEqual([{ code: 'recipient-not-mentioned', values: ['stranger@evil.test'] }])
    expect(flagPhrase(action.flags[0]!)).toEqual({
      text: 'Sends to a recipient never mentioned in this thread: {0}',
      value: 'stranger@evil.test',
    })
  })

  it('accepts a recipient named by handle, name or address part', () => {
    const action = describeOutward('send_message', { users: ['@budi', 'Siti <siti@x.id>'] })!
    expect(checkAction(action, scope('Tell budi and siti the deploy is done'))).toEqual([])
    const mail = describeOutward('send_email', { to: 'ana@example.com' })!
    expect(checkAction(mail, scope('Send the notes to Ana'))).toEqual([])
    // A short name counts only as a word of its own.
    expect(checkAction(mail, scope('Buy bananas'))).toHaveLength(1)
  })

  it('flags a channel the person never named, an unasked amount and a delete outside the folder', () => {
    const message = describeOutward('post_message', { channel: '#general', text: 'hi' })!
    expect(checkAction(message, scope('post in #releases'))).toEqual([
      { code: 'destination-not-mentioned', values: ['#general'] },
    ])
    const payment = describeOutward('create_payment', { amount: 150000, currency: 'IDR', payee: 'Toko A' })!
    expect(checkAction(payment, scope('pay Toko A 150.000'))).toEqual([])
    expect(checkAction(payment, scope('pay Toko A 15.000'))).toContainEqual({
      code: 'amount-not-mentioned',
      values: ['150000 IDR'],
    })
    const deletion = describeOutward('Bash', { command: 'rm -rf /Users/me/photos' })!
    expect(checkAction(deletion, { requests: ['clean the build'], folder: '/Users/me/app' })).toEqual([
      { code: 'target-not-mentioned', values: ['/Users/me/photos'] },
      { code: 'outside-folder', values: ['/Users/me/photos'] },
    ])
  })

  it('flags a push to main only when the thread never asked for it', () => {
    const push = describeOutward('Bash', { command: 'git push origin main' })!
    expect(checkAction(push, scope('fix the typo'))).toEqual([{ code: 'default-branch', values: ['main'] }])
    expect(checkAction(push, scope('fix it and push to main'))).toEqual([])
  })

  it('flags a long recipient list', () => {
    const action = describeOutward('send_email', {
      to: Array.from({ length: 25 }, (_, i) => `p${i}@x.com`),
    })!
    expect(checkAction(action, scope(action.recipients.join(' ')))).toEqual([{ code: 'many-recipients', count: 25 }])
  })
})
