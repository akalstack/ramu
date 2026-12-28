import { describe, expect, it } from 'vitest'
import { indonesian } from '../src/locales/id'
import { ownFolderNotice, projectNamesHost, type OwnFolder } from '../src/workspace/projectPlace'

describe('the host in a project’s header', () => {
  it('names a project’s only host while it cannot be reached, since work waits on it', () => {
    expect(projectNamesHost(1)).toBe(false)
    expect(projectNamesHost(1, false)).toBe(true)
    expect(projectNamesHost(2)).toBe(true)
  })
})

describe('a project’s folder that needs the person', () => {
  it('is said with its path, in both languages, and only then', () => {
    const at = (state: OwnFolder['state'], path: string | null = '/Volumes/Work/Ramu/Garden') =>
      ownFolderNotice({ path, state })
    expect(at('ready')).toBeNull()
    expect(at('unmade')).toBeNull()
    expect(at('unmade', null)).toBeNull()
    // An older host cannot say.
    expect(ownFolderNotice(undefined)).toBeNull()
    for (const [state, words] of [
      ['missing', /not where it was/],
      ['away', /not connected/],
    ] as const) {
      const notice = at(state)!
      expect(notice.text).toMatch(words)
      expect(notice.values[0]).toBe('/Volumes/Work/Ramu/Garden')
      expect(indonesian[notice.text]).toContain('{0}')
    }
  })
})
