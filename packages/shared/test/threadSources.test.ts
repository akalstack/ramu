import { describe, expect, it } from 'vitest'
import {
  capSources,
  groupSourceCalls,
  keyFields,
  readableServerName,
  readableToolName,
  threadSources,
  type SourceCall,
} from '../src/chat/threadSources'

describe('threadSources', () => {
  it('names each MCP server once, in both providers’ spellings, without Ramu’s own tools', () => {
    expect(
      threadSources(
        [
          'Bash',
          'mcp__atlassian__search',
          'mcp__atlassian__getJiraIssue',
          'mcp_linear_list_issues',
          'mcp__ramu__set_goal',
        ],
        [],
      ),
    ).toEqual({ connectors: ['atlassian', 'linear'], skills: [] })
  })

  it('reads the skill a Skill call named, whether its input is JSON or plain text', () => {
    expect(threadSources([], ['{"skill":"pdf"}', '{"command":"/review"}', 'docx', 'not a skill name'])).toEqual({
      connectors: [],
      skills: ['docx', 'pdf', 'review'],
    })
  })
})

describe('reading a source in words', () => {
  it('splits camelCase, snake_case and kebab-case tool names into a sentence', () => {
    expect(readableToolName('searchJiraIssuesUsingJql')).toBe('Search Jira issues using JQL')
    expect(readableToolName('get_confluence_page')).toBe('Get Confluence page')
    expect(readableToolName('list-issues')).toBe('List issues')
    expect(readableToolName('getJiraIssue')).toBe('Get Jira issue')
  })

  it('names a connector from its server', () => {
    expect(readableServerName('atlassian')).toBe('Atlassian')
    expect(readableServerName('claude_ai_Gmail')).toBe('Gmail')
  })
})

describe('groupSourceCalls', () => {
  const call = (id: string, name: string, input?: string): SourceCall => ({ id, sessionId: 's', name, input })

  it('groups calls by connector then tool, most used first, leaving Ramu’s own tools out', () => {
    const groups = groupSourceCalls([
      call('1', 'mcp__atlassian__searchJiraIssuesUsingJql'),
      call('2', 'mcp__atlassian__getJiraIssue'),
      call('3', 'mcp__atlassian__searchJiraIssuesUsingJql'),
      call('4', 'mcp_linear_list_issues'),
      call('5', 'mcp__ramu__set_goal'),
      call('6', 'Bash'),
    ])
    expect(groups.map((group) => [group.label, group.count])).toEqual([
      ['Atlassian', 3],
      ['Linear', 1],
    ])
    expect(groups[0]!.tools.map((tool) => [tool.label, tool.calls.length])).toEqual([
      ['Search Jira issues using JQL', 2],
      ['Get Jira issue', 1],
    ])
  })

  it('collects skills as one group with a tool for each skill', () => {
    const groups = groupSourceCalls([
      call('1', 'Skill', '{"skill":"pdf"}'),
      call('2', 'Skill', 'docx'),
      call('3', 'Skill', '{}'),
    ])
    expect(groups).toHaveLength(1)
    expect(groups[0]).toMatchObject({ kind: 'skill', count: 2 })
    expect(groups[0]!.tools.map((tool) => tool.label)).toEqual(['docx', 'pdf'])
  })

  it('lists nothing for a thread that used none', () => {
    expect(groupSourceCalls([])).toEqual([])
  })
})

describe('capSources', () => {
  it('shows the first three and counts the rest', () => {
    expect(capSources([1, 2, 3, 4, 5])).toEqual({ shown: [1, 2, 3], hidden: 2 })
    expect(capSources([1, 2, 3])).toEqual({ shown: [1, 2, 3], hidden: 0 })
    expect(capSources([])).toEqual({ shown: [], hidden: 0 })
  })
})

describe('keyFields', () => {
  it('puts the title, status and link of a result first, reading into the first item of a list', () => {
    expect(
      keyFields({ issues: [{ key: 'ABC-1', fields: { summary: 'Fix it', status: 'Done', other: 1 } }], total: 3 }),
    ).toEqual([
      { key: 'key', value: 'ABC-1' },
      { key: 'summary', value: 'Fix it' },
      { key: 'status', value: 'Done' },
    ])
    expect(keyFields('plain')).toEqual([])
  })
})
