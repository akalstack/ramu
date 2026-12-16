import { describe, expect, it } from 'vitest'
import { translate } from '../src/i18n'
import { parsePushHookMessage, pushHookMessage } from '../src/pushHook'

describe('pre-push hook messages', () => {
  it('are read back with their values and the hook output, and say it in Indonesian', () => {
    const values = { tool: 'eslint', folder: '/work/my app (v2)', command: 'npm ci' }
    const read = parsePushHookMessage(`${pushHookMessage('dependencies', values)}\ngit push failed: sh: eslint`)!
    expect(read).toMatchObject({ values, detail: '\ngit push failed: sh: eslint' })
    expect(translate('id', read.text, read.values)).toBe(
      'Tidak ada yang di-push. Hook pre-push memerlukan eslint, dan dependensi di /work/my app (v2) belum dipasang. Jalankan npm ci di sana, lalu coba lagi.',
    )
  })
  it('leave other failures alone', () => {
    expect(parsePushHookMessage('git push failed: rejected')).toBeNull()
  })
})
