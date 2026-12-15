import { describe, expect, it } from 'vitest'
import type { AgentEvent, ChatGoal, Routine } from '@ramu/shared/types'
import { toBlocks } from '../src/views/agent/lib/blocks'
import { conversationBlocks } from '../src/views/agent/lib/conversationBlocks'
import { reduceTranscript } from '../src/views/agent/lib/transcriptModel'

const use = (toolUseId: string, name: string, input?: unknown): AgentEvent => ({
  kind: 'tool-use',
  toolUseId,
  name,
  summary: '',
  ...(input ? { input: JSON.stringify(input) } : {}),
})
const done = (toolUseId: string, summary = '{}', isError = false): AgentEvent => ({
  kind: 'tool-result',
  toolUseId,
  summary,
  isError,
})
const goal = (patch: Partial<ChatGoal> = {}): ChatGoal => ({
  id: 'g1',
  objective: 'Ship consistent tool rows',
  status: 'active',
  turns: 0,
  reason: '',
  updatedAt: 1,
  ...patch,
})
const routine = { id: 'r1', name: 'Morning standup' } as Routine

describe('consistent Ramu tool rows in the desktop transcript', () => {
  it('renders card-producing Ramu calls once as their card without a duplicate tool row', () => {
    const events: AgentEvent[] = [
      { kind: 'user', text: 'Set everything up', at: 1 },
      use('ts1', 'mcp__ramu__thread_start', { threads: [{ title: 'Worker' }] }),
      { kind: 'threads-started', threads: [{ taskId: 't1', title: 'Worker', projectName: 'ramu' }] },
      done('ts1'),
      use('ui1', 'mcp__ramu__show_ui', { messages: [{ createSurface: { surfaceId: 's1' } }] }),
      {
        kind: 'inline-ui',
        surface: {
          surfaceId: 's1',
          catalogId: 'basic',
          revision: 1,
          sendDataModel: false,
          components: [],
          dataModel: {},
        },
      },
      done('ui1'),
      use('rc1', 'mcp__ramu__routine_create', { name: 'Morning standup' }),
      { kind: 'routine', routine },
      done('rc1'),
      use('ask1', 'mcp__ramu__ask_user', { questions: [{ question: 'Proceed?', options: [] }] }),
      {
        kind: 'question',
        requestId: 'q1',
        questions: [{ question: 'Proceed?', header: '', options: [], multiSelect: false }],
      },
      done('ask1'),
      use('adv1', 'mcp__ramu__advisor', { focus: 'Check plan' }),
      { kind: 'threads-started', threads: [{ taskId: 't2', title: 'Advice', projectName: 'ramu' }] },
      done('adv1'),
    ]
    const blocks = toBlocks(events)
    expect(blocks.filter((block) => block.kind === 'tools')).toEqual([])
    expect(blocks.map((block) => (block.kind === 'event' ? block.event.kind : 'tools'))).toEqual([
      'user',
      'threads-started',
      'inline-ui',
      'routine',
      'question',
      'threads-started',
    ])
  })

  it('shows compact tool rows for Ramu calls that do not render a transcript card, grouped consecutively', () => {
    const events: AgentEvent[] = [
      { kind: 'user', text: 'Check state', at: 1 },
      use('sg1', 'mcp__ramu__set_goal', { objective: 'Ship consistent tool rows', continuationReason: 'Multi-step' }),
      { kind: 'goal', goal: goal() },
      done('sg1'),
      use('qs1', 'mcp__ramu__question_status', { requestId: 'q1' }),
      done('qs1'),
      use('cq1', 'mcp__ramu__close_question', { requestId: 'q1', reason: 'Resolved' }),
      done('cq1'),
      use('ru1', 'mcp__ramu__routine_update', { id: 'r1', paused: true }),
      done('ru1'),
      use('adv2', 'mcp__ramu__advisor', { focus: 'Second check' }),
      done('adv2'),
      use('ui2', 'mcp__ramu__show_ui', { messages: [{ deleteSurface: { surfaceId: 's2' } }] }),
      {
        kind: 'inline-ui',
        surface: {
          surfaceId: 's2',
          catalogId: 'basic',
          revision: 2,
          sendDataModel: false,
          deleted: true,
          components: [],
          dataModel: {},
        },
      },
      done('ui2'),
      use('ts2', 'mcp__ramu__thread_start', { threads: [{ title: 'Declined' }] }),
      done('ts2', JSON.stringify({ declined: true })),
      use('ug1', 'mcp__ramu__update_goal', { status: 'paused', reason: 'Waiting' }),
      { kind: 'goal', goal: goal({ status: 'paused' }) },
      done('ug1'),
      use('ask-no-card', 'mcp__ramu__ask_user', { questions: [{ question: 'Any blockers?', options: [] }] }),
      done('ask-no-card'),
      use('read1', 'Read', { file_path: 'src/index.ts' }),
      done('read1'),
    ]
    const blocks = toBlocks(events)
    // All consecutive calls stay in one tool group, with no duplicate GoalNote splitting them.
    expect(blocks.map((block) => block.kind)).toEqual(['event', 'tools'])
    const group = blocks[1]
    expect(group?.kind === 'tools' ? group.tools.map((t) => t.toolUseId) : []).toEqual([
      'sg1',
      'qs1',
      'cq1',
      'ru1',
      'adv2',
      'ui2',
      'ts2',
      'ug1',
      'ask-no-card',
      'read1',
    ])
    // Respects the Hide tool calls toggle.
    expect(conversationBlocks(blocks, 'hidden').map((block) => block.kind)).toEqual(['event'])
    // Incremental transcript reducer matches full rebuild.
    let model = null
    for (let i = 1; i <= events.length; i++) model = reduceTranscript(model, events.slice(0, i))
    expect(model?.blocks).toEqual(blocks)
  })

  it('keeps GoalNote rows for user/system goal events and old transcripts without goal tool calls', () => {
    const events: AgentEvent[] = [
      { kind: 'user', text: '/goal Ship it', at: 1 },
      { kind: 'goal', goal: goal() },
      { kind: 'text', text: 'On it.', at: 2 },
      { kind: 'goal', goal: goal({ status: 'paused' }) },
    ]
    const blocks = toBlocks(events)
    expect(blocks.map((block) => (block.kind === 'event' ? block.event.kind : 'tools'))).toEqual([
      'user',
      'goal',
      'text',
      'goal',
    ])
  })

  it('keeps failed card calls visible as tool rows', () => {
    const events: AgentEvent[] = [
      use('ask-fail', 'mcp__ramu__ask_user', { questions: [] }),
      done('ask-fail', 'Could not save', true),
      use('rc-fail', 'mcp__ramu__routine_create', { name: 'Broken' }),
      done('rc-fail', 'Invalid schedule', true),
    ]
    const blocks = toBlocks(events)
    expect(blocks).toHaveLength(1)
    expect(blocks[0]?.kind === 'tools' ? blocks[0].tools.map((t) => t.toolUseId) : []).toEqual(['ask-fail', 'rc-fail'])
  })
})
