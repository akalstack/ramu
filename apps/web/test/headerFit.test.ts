import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { newHeaderFit, nextHeaderFit } from '../src/views/agent/lib/headerFit'
import { AGENT_HEADER_CLASS, AGENT_HEADER_COMPACT_CLASS } from '../src/views/agent/styles'

describe('the thread header row', () => {
  it('turns compact once the full row overflows, and back only when the full row fits again', () => {
    const wide = nextHeaderFit(newHeaderFit(), { content: 900, width: 1000 })
    expect(wide.compact).toBe(false)
    const narrow = nextHeaderFit(wide, { content: 760, width: 320 })
    expect(narrow).toEqual({ compact: true, needed: 760 })
    // Compact, the row fits at 320px; that alone must not bring the full row back.
    expect(nextHeaderFit(narrow, { content: 320, width: 320 }).compact).toBe(true)
    expect(nextHeaderFit(narrow, { content: 600, width: 600 }).compact).toBe(true)
    expect(nextHeaderFit(narrow, { content: 760, width: 760 }).compact).toBe(false)
  })

  it('stays one line: it never wraps, and compact it keeps labels for screen readers while chips truncate', () => {
    const row = AGENT_HEADER_CLASS.split(/\s+/)
    expect(row).toContain('flex-nowrap')
    expect(row).not.toContain('flex-wrap')
    expect(AGENT_HEADER_COMPACT_CLASS).toContain('[&_.header-label]:sr-only')
    expect(AGENT_HEADER_COMPACT_CLASS).toContain('[&_>_.header-fit]:shrink')
  })

  it('moves only secondary actions into More when compact, keeping questions and the primary chips in the row', () => {
    const header = readFileSync(new URL('../src/views/agent/components/AgentHeader.tsx', import.meta.url), 'utf8')
    for (const key of ['aside', 'agents', 'inspector']) expect(header).toContain(`key: '${key}'`)
    expect(header).toMatch(/\{pendingQuestionCount > 0 && \(/)
    // They stay in the row, in that order; a chat, which has no project, shows neither.
    expect(header).toMatch(
      /\{!chat && <SessionChangesButton[^>]*\/>\}\n\s*\{!chat && taskId && !readOnly && <CommitPushButton/,
    )
    // The words that go when compact are the header buttons' own, not those of the menus they open.
    const commit = readFileSync(new URL('../src/git/CommitPushButton.tsx', import.meta.url), 'utf8')
    expect(commit).toMatch(
      /title=\{`\$\{t\('Commit & Push'\)\}[\s\S]*?<span className="header-label">\{t\('Commit & Push'\)\}<\/span>\n\s*<\/Button>/,
    )
    expect(commit).toMatch(/<CloudUpload size=\{14\} \/>\n\s*\{t\('Commit & Push'\)\}/)
  })
})
