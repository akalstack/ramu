import { describe, expect, it } from 'vitest'
import { fileProblemView, plainSystemError, systemErrorCode, systemErrorKind } from '../src/systemErrors'

const missing = "ENOENT: no such file or directory, stat '/Volumes/Drive/repo/apps/site/public/wordmark.svg'"

describe('system errors', () => {
  it('reads the code the host sent before the message', () => {
    expect(systemErrorCode(Object.assign(new Error('Something failed'), { code: 'EACCES' }))).toBe('EACCES')
    expect(systemErrorKind(Object.assign(new Error('Something failed'), { code: 'EACCES' }))).toBe('denied')
  })

  it('falls back to the code at the start of a Node message, through Electron’s wrapper', () => {
    expect(systemErrorCode(new Error(`Error invoking remote method 'ramu:invoke': Error: ${missing}`))).toBe('ENOENT')
    expect(systemErrorCode('connect ECONNREFUSED 127.0.0.1:4100')).toBe('ECONNREFUSED')
    expect(systemErrorKind('connect ECONNREFUSED 127.0.0.1:4100')).toBe('offline')
  })

  it('does not take a word in a sentence for a code', () => {
    expect(systemErrorCode('The stream hit an unexpected EOF while reading.')).toBeNull()
    expect(plainSystemError('Enter a file or folder name.')).toBeNull()
  })

  it('maps each kind of file trouble', () => {
    expect(systemErrorKind(missing)).toBe('missing')
    expect(systemErrorKind("EPERM: operation not permitted, open '/a'")).toBe('denied')
    expect(systemErrorKind("EISDIR: illegal operation on a directory, read '/a'")).toBe('folder')
    expect(systemErrorKind('This is a binary file and cannot be shown as text.')).toBe('binary')
    expect(systemErrorKind('This file is larger than 20 MB and is too large to open in the editor.')).toBe('tooLarge')
    expect(systemErrorKind({ message: 'x', ambiguous: true })).toBe('offline')
    expect(systemErrorKind('Background service request timed out')).toBe('offline')
    expect(systemErrorKind('Something odd')).toBe('unknown')
  })

  it('names the file, never its absolute path, and keeps the raw words as detail', () => {
    const plain = plainSystemError(`Not sent: ${missing}`)
    expect(plain).toEqual({
      text: '“{0}” no longer exists. It may have been moved or deleted.',
      values: { '0': 'wordmark.svg' },
      detail: `Not sent: ${missing}`,
    })
    expect(plainSystemError('EMFILE: too many open files')?.text).toBe('Something went wrong on the host.')
  })

  it('gives a file tab one kind, with unknown system trouble kept for Details', () => {
    expect(fileProblemView(missing, { hostName: 'Mac' }).kind).toBe('missing')
    expect(fileProblemView("ENOSPC: no space left on device, write '/a'", { hostName: 'Mac' })).toMatchObject({
      kind: 'unknown',
      detail: "ENOSPC: no space left on device, write '/a'",
    })
  })
})

describe('file tab problems', () => {
  const deleted = "ENOENT: no such file or directory, stat '/repo/public/wordmark.svg'"

  it('offers the deletion in Changes and a restore while Git still has the file', () => {
    const view = fileProblemView(deleted, { hostName: 'Mac', change: { staged: null, unstaged: 'deleted' } })
    expect(view).toMatchObject({ kind: 'missing', title: 'This file was deleted', detail: null })
    expect(view.actions).toEqual(['viewChange', 'restore', 'close'])
    expect(JSON.stringify(view)).not.toContain('/repo/public')
  })

  it('offers only the change for a staged deletion, and only Close when Git does not know the file', () => {
    expect(
      fileProblemView(deleted, { hostName: 'Mac', change: { staged: 'deleted', unstaged: null } }).actions,
    ).toEqual(['viewChange', 'close'])
    expect(fileProblemView(deleted, { hostName: 'Mac' }).actions).toEqual(['close'])
  })

  it('says a file that is too large or of another kind can’t be shown here, with nothing to close or retry', () => {
    const large = fileProblemView('Files larger than 100 MB cannot be previewed.', { hostName: 'Mac' })
    const other = fileProblemView('This is a binary file and cannot be shown as text.', { hostName: 'Mac' })
    expect([large.kind, other.kind]).toEqual(['tooLarge', 'binary'])
    for (const view of [large, other]) {
      expect(view.title).toBe('This file can’t be shown here')
      expect(view.actions).toEqual([])
      expect(view.body).not.toContain('host')
    }
  })

  it('takes an answer past the connection’s limit for a file that is too large, which trying again cannot cure', () => {
    const view = fileProblemView('The answer was too large to send (18 MB).', { hostName: 'Mac' })
    expect(view).toMatchObject({ kind: 'tooLarge', actions: [], detail: null })
  })

  it('offers Retry for an unknown failure only when trying again can go better', () => {
    const actions = (error: string) => fileProblemView(error, { hostName: 'Mac' }).actions
    expect(actions('This file is still being written. Try again in a moment.')).toContain('retry')
    expect(actions('EMFILE: too many open files')).toContain('retry')
    const refused = fileProblemView('Unsupported file format.', { hostName: 'Mac' })
    expect(refused.actions).toEqual(['close'])
    expect(refused.body).not.toContain('Try again')
  })

  it('names the host it cannot reach, sends folders to the tree and keeps unknown words for Details', () => {
    expect(fileProblemView({ message: 'x', notSent: true }, { hostName: 'Studio' })).toMatchObject({
      kind: 'offline',
      values: { '0': 'Studio' },
      actions: ['retry'],
    })
    expect(fileProblemView("EISDIR: illegal operation on a directory, read '/a'", { hostName: 'Mac' }).actions).toEqual(
      ['reveal', 'close'],
    )
    expect(fileProblemView('EMFILE: too many open files', { hostName: 'Mac' })).toMatchObject({
      kind: 'unknown',
      detail: 'EMFILE: too many open files',
    })
  })
})
