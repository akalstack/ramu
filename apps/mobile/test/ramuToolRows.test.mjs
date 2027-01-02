import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

// Shared and runtime modules import their siblings without an extension, as the app's bundler resolves them.
registerHooks({
  resolve: (specifier, context, next) =>
    specifier.startsWith('.') && !/\.\w+$/.test(specifier) && !context.parentURL?.includes('/node_modules/')
      ? next(`${specifier}.ts`, context)
      : next(specifier, context),
})
const { transcript } = await import('../src/runtime/transcript.ts')
const { conversationRows } = await import('../src/runtime/toolCallRows.ts')
const { foldTurns } = await import('../src/runtime/turns.ts')

const use = (toolUseId, name, input) => ({
  kind: 'tool-use',
  toolUseId,
  name,
  summary: '',
  input: JSON.stringify(input),
})
const done = (toolUseId, isError = false) => ({
  kind: 'tool-result',
  toolUseId,
  isError,
  summary: isError ? 'boom' : '{}',
})

test("Ramu's own tools read as what they did, with their facts, not as raw tool names", () => {
  const rows = transcript([
    use('m1', 'mcp__ramu__memory_save', { title: 'Prefers pnpm', kind: 'preference', content: 'Use pnpm' }),
    done('m1'),
  ])
  const row = rows.find((item) => item.kind === 'tool')
  assert.equal(row.ramu.done, 'Saved memory')
  assert.equal(row.ramu.subject, '“Prefers pnpm”')
  assert.deepEqual(
    row.ramu.facts.map((fact) => fact.label),
    ['Kind', 'Content'],
  )
})

test('card-producing calls render once as their card; calls without a card render as compact tool rows', () => {
  // With a paired question event, the question row IS the row (no duplicate tool row).
  const withQuestion = transcript([
    use('q1', 'mcp__ramu__ask_user', { questions: [{ question: 'Pick one', options: [] }] }),
    { kind: 'question', requestId: 'req-1', questions: [{ question: 'Pick one', options: [] }] },
    done('q1'),
  ])
  assert.deepEqual(
    withQuestion.map((item) => item.kind),
    ['question'],
  )

  // Without a question event (or when failed), ask_user renders a compact tool row.
  const withoutQuestion = transcript([use('q2', 'mcp__ramu__ask_user', { questions: [] }), done('q2')])
  assert.equal(withoutQuestion.filter((item) => item.kind === 'tool').length, 1)
  assert.equal(withoutQuestion[0].ramu.done, 'Asked a question')
  const failed = transcript([use('q3', 'mcp__ramu__ask_user', { questions: [] }), done('q3', true)])
  assert.equal(failed.filter((item) => item.kind === 'tool').length, 1)

  // thread_start, show_ui, routine_create, advisor with cards render once as their card.
  const withCards = transcript([
    use('ts1', 'mcp__ramu__thread_start', { threads: [{ title: 'Worker' }] }),
    { kind: 'threads-started', threads: [{ taskId: 't1', title: 'Worker', projectName: 'ramu' }] },
    done('ts1'),
    use('ui1', 'mcp__ramu__show_ui', { messages: [{ createSurface: { surfaceId: 's1' } }] }),
    { kind: 'inline-ui', surface: { surfaceId: 's1', revision: 1, components: [], dataModel: {} } },
    done('ui1'),
    use('rc1', 'mcp__ramu__routine_create', { name: 'Daily check' }),
    { kind: 'routine', routine: { id: 'r1', name: 'Daily check' } },
    done('rc1'),
    use('adv1', 'mcp__ramu__advisor', { focus: 'Review' }),
    { kind: 'threads-started', threads: [{ taskId: 't2', title: 'Advice', projectName: 'ramu' }] },
    done('adv1'),
  ])
  assert.deepEqual(
    withCards.map((item) => item.kind),
    ['threads', 'inline-ui', 'routine', 'threads'],
  )

  // Goal calls, question_status, close_question, pause routine_update, advisor reuse stay grouped as one tool group
  // without a duplicate GoalNote, and hide when tool calls are hidden.
  const goalObj = { id: 'g1', objective: 'Ship it', status: 'active', turns: 0, reason: '', updatedAt: 1 }
  const rows = transcript([
    { kind: 'user', text: 'Work on it', at: 1 },
    use('g1', 'mcp__ramu__set_goal', { objective: 'Ship it', continuationReason: 'Multi-step' }),
    { kind: 'goal', goal: goalObj },
    done('g1'),
    use('qs1', 'mcp__ramu__question_status', { requestId: 'req-1' }),
    done('qs1'),
    use('cq1', 'mcp__ramu__close_question', { requestId: 'req-1', reason: 'Done' }),
    done('cq1'),
    use('ru1', 'mcp__ramu__routine_update', { id: 'r1', paused: true }),
    done('ru1'),
    use('adv2', 'mcp__ramu__advisor', { focus: 'Follow-up' }),
    done('adv2'),
    use('g2', 'mcp__ramu__update_goal', { status: 'paused', reason: 'Hold' }),
    { kind: 'goal', goal: { ...goalObj, status: 'paused' } },
    done('g2'),
  ])
  assert.deepEqual(
    rows.map((item) => item.kind),
    ['user', 'tool', 'tool', 'tool', 'tool', 'tool', 'tool'],
  )
  assert.equal(rows[1].ramu.done, 'Set a goal')
  assert.equal(rows[6].ramu.done, 'Paused the goal')
  // Consecutive tool rows fold into one group, and Hide tool calls leaves only the working line of them.
  const folded = foldTurns(rows, true, false)
  assert.equal(folded.filter((item) => item.kind === 'tools').length, 1)
  assert.deepEqual(
    conversationRows(folded, 'hidden', rows).map((item) => item.kind),
    ['user', 'summary'],
  )
})

test("a sub-agent's report back is its own card, not text the person typed", () => {
  const [row] = transcript([{ kind: 'user', text: '[Sub-agent "Sonnet 5.5" finished]\nNothing to review.' }])
  assert.deepEqual(row && { kind: row.kind, name: row.name, verb: row.verb, body: row.body }, {
    kind: 'report',
    name: 'Sonnet 5.5',
    verb: 'finished',
    body: 'Nothing to review.',
  })
})

test('an older transcript with an ability call opens, without an ability row', () => {
  const call = { id: 'c', ability: 'image_generation', tool: 'generate_image', status: 'done', summary: 'A hero.' }
  const rows = transcript([
    { kind: 'user', text: 'Make a hero image' },
    { kind: 'ability', call },
  ])
  assert.deepEqual(
    rows.map((item) => item.kind),
    ['user'],
  )
})

test('stored Antigravity call_mcp_tool + tool_invoke rows unwrap to the real Ramu tool and clean input', () => {
  const payload = {
    Arguments: {
      arguments: {
        platform: 'ios',
        reason:
          'Verify pull request files paging, Changes view, and FileViewer scroll behavior on a small and large file',
      },
      name: 'test_device_open',
    },
    ServerName: 'ramu',
    ToolName: 'tool_invoke',
  }
  const rows = transcript([
    {
      kind: 'tool-use',
      toolUseId: 'call_wrap',
      name: 'call_mcp_tool',
      toolKind: 'execute',
      title: 'MCP Tool tool_invoke',
      summary: JSON.stringify(payload, null, 2),
      input: JSON.stringify(payload, null, 2),
    },
    done('call_wrap'),
  ])
  const row = rows.find((item) => item.kind === 'tool')
  assert.equal(row.source.name, 'mcp__ramu__test_device_open')
  assert.equal(row.source.ramu, 'test_device_open')
  assert.equal(row.tool, 'other')
  assert.equal(row.ramu.done, 'Opened test device')
  assert.equal(row.ramu.subject, 'ios')
  assert.deepEqual(row.ramu.facts, [{ label: 'Platform', value: 'ios' }])
  assert.equal(row.input, JSON.stringify(payload.Arguments.arguments, null, 2))
})

test('stored call_mcp_tool for an external MCP server unwraps to that server and tool', () => {
  const payload = {
    serverName: 'linear',
    toolName: 'list_issues',
    arguments: { team: 'ENG' },
  }
  const rows = transcript([
    {
      kind: 'tool-use',
      toolUseId: 'call_ext',
      name: 'call_mcp_tool',
      toolKind: 'execute',
      title: 'MCP Tool list_issues',
      summary: JSON.stringify(payload),
      input: JSON.stringify(payload),
    },
    done('call_ext'),
  ])
  const row = rows.find((item) => item.kind === 'tool')
  assert.equal(row.source.name, 'mcp__linear__list_issues')
  assert.equal(row.ramu, undefined)
  assert.equal(row.verb, 'List issues')
  assert.equal(row.subject, '')
  assert.equal(row.tool, 'other')
  assert.equal(row.input, JSON.stringify({ team: 'ENG' }, null, 2))
})
