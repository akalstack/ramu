import { describe, expect, it } from 'vitest'
import { threadSources } from '../src/chat/threadSources'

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
