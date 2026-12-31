import { describe, expect, it, vi } from 'vitest'
import type { AgentEvent } from '@ramu/shared/types'
import { SkillReminder, skillReminderHooks, watchForReminder } from '../src/agent/skillReminder'

type Step = [command: string, failed?: 'failed', output?: string]
const loads = (call: AgentEvent) => call.kind === 'tool-use' && call.summary.includes('ramu-ship-it')
const bash = (command: string) => ({ kind: 'tool-use' as const, toolUseId: 'c', name: 'Bash', summary: command })
/** How many reminders a made-up turn gives. */
const count = (steps: Step[], reminder = new SkillReminder(loads)) =>
  steps.filter(([command, failed, output]) => reminder.ended(bash(command), !!failed, output ?? '')).length

describe('the reminder to save what was learned', () => {
  it('comes once when something failed twice and then worked', () => {
    const steps: Step[] = [
      ['cd app && shipit upload --all', 'failed', 'unknown flag'],
      ['shipit upload', 'failed', 'missing channel'],
      ['shipit upload --channel beta'],
      ['otherit run', 'failed'],
      ['otherit run', 'failed'],
      ['otherit run --now'],
    ]
    expect(count(steps)).toBe(1)
    expect(count(steps.slice(1, 3))).toBe(0)
  })

  it('comes when a step fails after a learned skill was loaded', () => {
    const load: Step = ['cat skills/ramu-ship-it/SKILL.md']
    expect(count([load, ['shipit upload'], ['shipit publish', 'failed', 'no such command']])).toBe(1)
    expect(count([load, ['shipit upload'], ['shipit publish']])).toBe(0)
  })

  it.each<[string, Step[]]>([
    ['a refused permission', Array(3).fill(['shipit upload', 'failed', 'Permission denied by the person'])],
    ['a search with no result', Array(3).fill(['rg "word" src', 'failed'])],
    ['a test that fails while its code is written', Array(3).fill(['pnpm test a.test.ts', 'failed', 'expected 1'])],
  ])('does not count %s', (_what, failing) => {
    const [command] = failing[0]!
    expect(count([...failing, [command]])).toBe(0)
    expect(count([['cat skills/ramu-ship-it/SKILL.md'], ...failing])).toBe(0)
  })

  it('stays out of a turn that saved a skill itself, and starts again with the next', () => {
    const reminder = new SkillReminder(loads)
    const learned: Step[] = [['shipit upload', 'failed'], ['shipit upload', 'failed'], ['shipit upload --channel beta']]
    reminder.ended({ ...bash(''), name: 'mcp__ramu__skill_update' }, false, '')
    expect(count(learned, reminder)).toBe(0)
    reminder.turnEnded()
    expect(count(learned, reminder)).toBe(1)
  })

  it('says nothing while Skill learning is off', () => {
    const steps: Step[] = [['shipit up', 'failed'], ['shipit up', 'failed'], ['shipit up']]
    expect(count(steps, new SkillReminder(() => null))).toBe(0)
  })

  it('reaches Claude beside the tool result, and leaves its sub-agents alone', async () => {
    const run = async (
      hook: 'PostToolUse' | 'PostToolUseFailure',
      hooks: ReturnType<typeof skillReminderHooks>,
      more = {},
    ) =>
      hooks[hook]![0]!.hooks[0]!(
        {
          hook_event_name: hook,
          tool_name: 'Bash',
          tool_input: { command: 'shipit upload' },
          tool_use_id: 'c',
          error: 'Exit code 1',
          ...more,
        } as never,
        'c',
        { signal: new AbortController().signal },
      )
    const hooks = skillReminderHooks(new SkillReminder(loads))
    await run('PostToolUseFailure', hooks)
    await run('PostToolUseFailure', hooks)
    expect(await run('PostToolUse', hooks, { agent_id: 'helper' })).toEqual({})
    expect(await run('PostToolUse', hooks)).toMatchObject({
      hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: expect.stringContaining('skill_update') },
    })
  })

  it('reaches the other providers in the running turn, marked as not from the person', () => {
    const tell = vi.fn()
    const watch = watchForReminder(new SkillReminder(loads), tell)
    for (const isError of [true, true, false]) {
      watch(bash('shipit upload'))
      watch({ kind: 'tool-result', toolUseId: 'c', isError, summary: '' })
    }
    expect(tell).toHaveBeenCalledOnce()
    expect(tell.mock.calls[0]![0]).toMatch(/^<ramu-context>\nFrom Ramu, not from the person\./)
  })
})
