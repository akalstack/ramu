import { describe, expect, it } from 'vitest'
import { threadAtPlace } from '../src/navigation/threadPlace'

describe('⌘1–⌘9 open a thread by its place in the sidebar', () => {
  it('opens the thread at that place as the sidebar shows them, and ⌘9 the last one', () => {
    const shown = ['a', 'b', 'c']
    const unused = () => ['x']
    expect(threadAtPlace(shown, unused, 1)).toBe('a')
    expect(threadAtPlace(shown, unused, 2)).toBe('b')
    expect(threadAtPlace(shown, unused, 9)).toBe('c')
    expect(threadAtPlace(shown, unused, 5)).toBeUndefined()
  })

  it('with no sidebar on screen, counts the threads by when they were last active', () => {
    expect(threadAtPlace([], () => ['newest', 'older'], 1)).toBe('newest')
    expect(threadAtPlace([], () => [], 9)).toBeUndefined()
  })
})
