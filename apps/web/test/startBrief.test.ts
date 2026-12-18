import { describe, expect, it } from 'vitest'
import { withHiddenContext } from '@ramu/shared/chat/visibleMessage'
import {
  PLAN_FIRST_LINE,
  briefText,
  issueRepository,
  planFirstPrompt,
  startTarget,
  startedThread,
} from '../src/work/startBrief'

describe('Start thread from an issue', () => {
  it('adds the plan-first line to what is typed and keeps the hidden context last', () => {
    const prompt = withHiddenContext('Work on a/b#1: Fix', 'Issue: https://x.test/1')
    expect(planFirstPrompt(prompt)).toBe(
      withHiddenContext(`Work on a/b#1: Fix\n\n${PLAN_FIRST_LINE}`, 'Issue: https://x.test/1'),
    )
    expect(planFirstPrompt('Just text')).toBe(`Just text\n\n${PLAN_FIRST_LINE}`)
  })

  it('shows the whole brief as plain text, without the context markers', () => {
    const text = briefText(withHiddenContext('Work on A-1: Fix', 'Issue: u\n\nBody'))
    expect(text).toBe('Work on A-1: Fix\n\nIssue: u\n\nBody')
    expect(text).not.toContain('ramu-context')
  })

  it('names the repository only for forge issues', () => {
    expect(issueRepository({ tracker: 'github', key: 'acme/api#12' })).toBe('acme/api')
    expect(issueRepository({ tracker: 'gitlab', key: 'group/sub/app#3' })).toBe('group/sub/app')
    expect(issueRepository({ tracker: 'jira', key: 'ABC-123' })).toBeNull()
    expect(issueRepository({ tracker: 'github', key: '#12' })).toBeNull()
  })

  it('starts in the issue’s project, else the host’s first, listing the others', () => {
    const projects = [
      { id: 'a', name: 'a' },
      { id: 'b', name: 'b' },
    ]
    expect(startTarget('b', projects)).toEqual({ home: projects[1], others: [projects[0]] })
    expect(startTarget(null, projects).home).toBe(projects[0])
    expect(startTarget('gone', projects).home).toBe(projects[0])
    expect(startTarget(null, [])).toEqual({ home: null, others: [] })
  })

  it('opens the thread still being worked on before a finished one', () => {
    const threads = [{ taskId: 'old' }, { taskId: 'live' }]
    expect(startedThread(threads, (id) => id === 'old')).toBe(threads[1])
    expect(startedThread(threads, () => true)).toBe(threads[0])
    expect(startedThread([], () => false)).toBeUndefined()
  })
})
