import { expect, it, vi } from 'vitest'
import { errorText } from '../src/lib/errors'
import { unsentDetail, unsentReason } from '../src/views/agent/lib/messages'

vi.mock('../src/i18n', async () => {
  const { translate } = await import('@ramu/shared/i18n')
  return { t: (text: string, values?: Record<string, string>) => translate('en', text, values) }
})

const missing = "ENOENT: no such file or directory, stat '/Users/me/repo/assets/logo.svg'"

it('words a raw system error plainly, naming only the file', () => {
  expect(errorText(new Error(`Error invoking remote method 'ramu:invoke': Error: ${missing}`))).toBe(
    '“logo.svg” no longer exists. It may have been moved or deleted.',
  )
  expect(errorText(new Error('connect ECONNREFUSED 127.0.0.1:4100'))).toBe(
    'Can’t reach the host. Check that it’s online, then try again.',
  )
  expect(errorText(new Error('Enter a file or folder name.'))).toBe('Enter a file or folder name.')
})

it('says why a message was not sent in plain words, with the raw words for Details', () => {
  expect(unsentReason(missing)).toBe('Not sent: “logo.svg” no longer exists. It may have been moved or deleted.')
  expect(unsentDetail(missing)).toBe(missing)
  expect(unsentReason('The thread was archived.')).toBe('Not sent: The thread was archived.')
  expect(unsentDetail('The thread was archived.')).toBeNull()
})
