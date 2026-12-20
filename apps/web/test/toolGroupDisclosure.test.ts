import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { ToolResult } from '../src/views/agent/types'
import type { ToolEntry } from '../src/views/agent/lib/toolThinking'
import { OpenMemory } from '@ramu/shared/chat/openFolds'
import { OpenRows } from '../src/views/agent/lib/openRows'
import { ToolGroup } from '../src/views/agent/components/ToolGroup'

vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
vi.mock('../src/chat/CommandOutput', () => ({ CommandOutput: () => null }))
// A tool row reads the thread's waiting commands from the workspace, which needs the desktop bridge.
vi.mock('../src/workspace/workspace', () => ({ useHostTask: () => undefined }))
vi.mock('../src/chat/AgentContentView', () => ({ AgentContentView: () => null, AgentRead: () => null }))
vi.mock('../src/views/agent/components/RamuToolBody', () => ({ RamuToolBody: () => null }))
vi.mock('../src/views/agent/components/ThinkingRow', () => ({ ThinkingRow: () => null }))
vi.mock('../src/views/agent/components/ShadowPre', () => ({ ShadowPre: () => null }))

const tool = { kind: 'tool-use' as const, toolUseId: 'read', name: 'Read', summary: 'file.ts' }
const render = (entries: ToolEntry[]) =>
  renderToStaticMarkup(
    createElement(ToolGroup, {
      tools: [tool],
      entries,
      results: new Map(),
      cwd: '',
      active: true,
    }),
  )

it('starts a tool and thinking group collapsed while working', () => {
  const html = render([{ kind: 'thinking', text: 'Inspect the files' }, tool])
  expect(html).toContain('aria-expanded="false"')
  expect(html).not.toContain('data-tool-use-id="read"')
})

it('keeps a lone tool visible without a group disclosure', () => {
  expect(render([tool])).toContain('data-tool-use-id="read"')
})

it('keeps image results inside their collapsed tool group', () => {
  const image = { ...tool, toolUseId: 'image', name: 'view_image', summary: '{"path":"/tmp/screen.png"}' }
  const html = renderToStaticMarkup(
    createElement(ToolGroup, {
      tools: [tool, image],
      results: new Map<string, ToolResult>([
        [
          'image',
          {
            kind: 'tool-result',
            toolUseId: 'image',
            summary: '',
            isError: false,
            content: [{ type: 'image', mimeType: 'image/png', data: 'AAAA' }],
          },
        ],
      ]),
      cwd: '',
      active: false,
    }),
  )
  expect(html).toContain('aria-expanded="false"')
  expect(html).not.toContain('tool-images')
})

it('labels a viewed image with its filename and image icon while leaving its preview closed', () => {
  const image = {
    ...tool,
    name: 'view_image',
    input: '{"path":"/tmp/screenshots/my-image.png"}',
    title: 'Read image output',
  }
  const html = renderToStaticMarkup(
    createElement(ToolGroup, { tools: [image], results: new Map(), cwd: '', active: false }),
  )
  expect(html).toContain('my-image.png')
  expect(html).toContain('lucide-image')
  expect(html).not.toContain('Read image output')
  expect(html).not.toContain('tool-images')
})

it('headlines the latest live step and keeps a failure marker visible while details are collapsed', () => {
  const failed = { ...tool, toolUseId: 'failed', title: 'Check configuration' }
  const first = { ...tool, toolUseId: 'first', title: 'Read earlier file' }
  const latest = { ...tool, toolUseId: 'latest', title: 'Run focused checks' }
  const html = renderToStaticMarkup(
    createElement(ToolGroup, {
      tools: [failed, first, latest],
      cwd: '',
      active: true,
      results: new Map<string, ToolResult>([
        ['failed', { kind: 'tool-result', toolUseId: 'failed', summary: 'failed', isError: true }],
      ]),
    }),
  )
  expect(html).toContain('Run focused checks')
  expect(html).toContain('text-bad/60')
  expect(html).toContain('>Failed</span>')
  expect(html).not.toContain('Read earlier file')
  expect(html).toContain('aria-expanded="false"')
})

it('headlines a live group with its newest thought when the agent is thinking after a call', () => {
  const html = renderToStaticMarkup(
    createElement(ToolGroup, {
      tools: [tool],
      entries: [tool, { kind: 'thinking', text: 'First idea\n\nCheck the config next' }],
      results: new Map<string, ToolResult>([
        ['read', { kind: 'tool-result', toolUseId: 'read', summary: 'ok', isError: false }],
      ]),
      cwd: '',
      active: true,
      live: true,
    }),
  )
  // The paragraph still being written waits; the one before it is the newest finished thought.
  expect(html).toContain('First idea')
  expect(html).not.toContain('Check the config next')
  expect(html).not.toContain('Thinking')
  expect(html).toContain('lucide-lightbulb')
})

it('keeps the live group thought in view after its call finishes, until the group settles', () => {
  const props = {
    tools: [tool],
    entries: [{ kind: 'thinking' as const, text: 'Read the config before editing' }, tool],
    results: new Map<string, ToolResult>([
      ['read', { kind: 'tool-result', toolUseId: 'read', summary: 'ok', isError: false }],
    ]),
    cwd: '',
    active: true,
  }
  // Between calls the group is still live, so the thought stays under the headline.
  expect(renderToStaticMarkup(createElement(ToolGroup, { ...props, live: true }))).toContain(
    'Read the config before editing',
  )
  // Settled, the group folds to its summary and the thought waits inside it.
  expect(renderToStaticMarkup(createElement(ToolGroup, { ...props, live: false }))).not.toContain(
    'Read the config before editing',
  )
})

it('names the command itself, not a count of one, while it runs and once the group settles', () => {
  const bash = (id: string, summary: string) => ({ kind: 'tool-use' as const, toolUseId: id, name: 'Bash', summary })
  const group = (results: Map<string, ToolResult>, live: boolean) =>
    renderToStaticMarkup(
      createElement(ToolGroup, {
        tools: [bash('a', 'pnpm lint'), bash('b', 'pnpm test')],
        results,
        cwd: '',
        active: live,
        live,
      }),
    )
  const ran = (id: string): [string, ToolResult] => [
    id,
    { kind: 'tool-result', toolUseId: id, summary: 'ok', isError: false },
  ]
  const running = group(new Map([ran('a')]), true)
  expect(running).toContain('Running pnpm test')
  expect(running).not.toContain('1 command')
  const single = renderToStaticMarkup(
    createElement(ToolGroup, {
      tools: [bash('a', 'pnpm lint'), { ...tool, toolUseId: 'r' }],
      results: new Map([ran('a'), ran('r')]),
      cwd: '',
      active: false,
    }),
  )
  expect(single).toContain('Ran pnpm lint')
})

it('keeps a live group to one line under its headline, its latest thought cut to that line', () => {
  const second = { ...tool, toolUseId: 'grep', name: 'Grep', summary: 'TODO' }
  const done = new Map<string, ToolResult>([
    ['read', { kind: 'tool-result', toolUseId: 'read', summary: '', isError: false }],
    ['grep', { kind: 'tool-result', toolUseId: 'grep', summary: '', isError: false }],
  ])
  const live = (entries: ToolEntry[]) =>
    renderToStaticMarkup(
      createElement(ToolGroup, { tools: [tool, second], entries, results: done, cwd: '', active: true, live: true }),
    )
  const thought =
    'First I will read the file.\n\nThen I will check every place that calls it, one by one, and note each.'
  const withThought = live([tool, { kind: 'thinking', text: thought }, second])
  expect(withThought).toContain('min-h-[1lh]')
  expect(withThought).not.toContain('line-clamp-3')
  // With no thought yet, the line is still there, so the first thought does not move the end of the chat.
  expect(live([tool, second])).toContain('min-h-[1lh]')
})

it('shows an Allowed or Denied mark on a tool row with a folded approval and renders the full approval detail when expanded', () => {
  const bash = { kind: 'tool-use' as const, toolUseId: 't-bash', name: 'Bash', summary: 'git push origin main' }
  const approvals = new Map([
    [
      't-bash',
      {
        event: {
          kind: 'permission-request' as const,
          requestId: 'req-push',
          toolUseId: 't-bash',
          toolName: 'Bash',
          title: 'Allow Bash?',
          detail: 'Pushes commits to the remote\ngit push origin main',
          approvalCommand: 'git push origin main',
        },
        outcome: 'allowed-project',
        pattern: 'Bash(git push:*)',
      },
    ],
  ])
  const collapsed = renderToStaticMarkup(
    createElement(ToolGroup, {
      tools: [bash],
      results: new Map<string, ToolResult>([
        ['t-bash', { kind: 'tool-result', toolUseId: 't-bash', summary: 'ok', isError: false }],
      ]),
      approvals,
      cwd: '',
      active: false,
      onForgetApproval: vi.fn(),
    }),
  )
  expect(collapsed).toContain('data-tool-approval="allowed"')
  expect(collapsed).toContain('Allowed')
  expect(collapsed).not.toContain('Pushes commits to the remote')

  const expanded = renderToStaticMarkup(
    createElement(
      OpenRows.Provider,
      { value: new OpenMemory([['tool:t-bash', true]]) },
      createElement(ToolGroup, {
        tools: [bash],
        results: new Map<string, ToolResult>([
          ['t-bash', { kind: 'tool-result', toolUseId: 't-bash', summary: 'ok', isError: false }],
        ]),
        approvals,
        cwd: '',
        active: false,
        onForgetApproval: vi.fn(),
      }),
    ),
  )
  expect(expanded).toContain('Approval')
  expect(expanded).toContain('Allowed for this project')
  expect(expanded).toContain('Bash(git push:*)')
  expect(expanded).toContain('git push origin main')
  expect(expanded).toContain('Copy command')
  expect(expanded).toContain('Pushes commits to the remote')
  expect(expanded).toContain('Forget')
})

it('marks a failed call only by its words and a faint tint on its icon', () => {
  const bash = { kind: 'tool-use' as const, toolUseId: 'test', name: 'Bash', summary: 'pnpm test' }
  const html = renderToStaticMarkup(
    createElement(ToolGroup, {
      tools: [bash],
      results: new Map<string, ToolResult>([
        [
          'test',
          { kind: 'tool-result', toolUseId: 'test', summary: 'Error: 2 tests failed\nExit code 1', isError: true },
        ],
      ]),
      cwd: '',
      active: false,
    }),
  )
  // The verb reads in the row's sans and the command in the code face.
  expect(html).toMatch(/Couldn’t run <span class="tool-code [^"]*font-mono[^"]*">pnpm test<\/span>/)
  expect(html).not.toContain('Ran pnpm test')
  expect(html).toContain('data-failed="true"')
  expect(html).toContain('text-bad/60')
  expect(html).not.toContain('before:bg-bad')
  // What the command printed reads in the opened row, not in red along the closed one.
  expect(html).not.toContain('Error: 2 tests failed')
})

it('opens rows with a right arrow that turns down when open', () => {
  const html = render([{ kind: 'thinking', text: 'Inspect the files' }, tool])
  expect(html).toContain('lucide-chevron-right')
  expect(html).toContain('caret')
  expect(html).not.toContain('lucide-chevron-down')
})

it("offers a running command's Run in background as the row's quiet tag, outside the row's toggle", () => {
  const bash = { kind: 'tool-use' as const, toolUseId: 'bash', name: 'Bash', summary: 'pnpm dev' }
  const html = renderToStaticMarkup(
    createElement(ToolGroup, {
      tools: [bash],
      results: new Map(),
      cwd: '',
      active: true,
      onBackground: () => {},
    }),
  )
  const tag = html.indexOf('Run in background')
  expect(tag).toBeGreaterThan(-1)
  // Closed: the tag is on the row's line, not in its folded detail, and not inside the row's own button.
  expect(html.indexOf('aria-expanded="false"')).toBeLessThan(tag)
  // A quiet link: no border or fill at rest, a rounded fill and underline only on hover or focus.
  const button = html.slice(html.lastIndexOf('<button', tag), tag)
  expect(button).toContain('border-0')
  expect(button).toContain('bg-transparent')
  expect(button).toContain('hover:underline')
  expect(button).toContain('focus-visible:ring-2')
  expect(button).not.toContain('rounded-full')
  expect(button).not.toContain('border-line')
  expect(html.slice(html.lastIndexOf('<button', tag), tag)).not.toContain('aria-expanded="')
})

it('unwraps stored call_mcp_tool + tool_invoke rows and stacks opened details under the row header', () => {
  const payload = {
    Arguments: {
      arguments: { platform: 'ios', reason: 'Verify scroll behavior' },
      name: 'test_device_open',
    },
    ServerName: 'ramu',
    ToolName: 'tool_invoke',
  }
  const wrapped = {
    kind: 'tool-use' as const,
    toolUseId: 'wrapped-1',
    name: 'call_mcp_tool',
    toolKind: 'execute' as const,
    title: 'MCP Tool tool_invoke',
    summary: JSON.stringify(payload),
    input: JSON.stringify(payload),
  }
  const openRows = new OpenMemory()
  openRows.set('tool:wrapped-1', true)
  const html = renderToStaticMarkup(
    createElement(
      OpenRows.Provider,
      { value: openRows },
      createElement(ToolGroup, {
        tools: [wrapped],
        results: new Map<string, ToolResult>([
          ['wrapped-1', { kind: 'tool-result', toolUseId: 'wrapped-1', summary: '{"opened":true}', isError: false }],
        ]),
        cwd: '',
        active: false,
      }),
    ),
  )
  expect(html).toContain('Opened test device ios')
  expect(html).not.toContain('MCP Tool tool_invoke')
  expect(html).toContain('grid-cols-[minmax(0,1fr)_auto]')
  expect(html).toContain('col-span-full')
})

it('opens every tool kind with the header above its full-width detail panel and wraps long input lines', () => {
  const cases = [
    {
      id: 'bash-1',
      name: 'Bash',
      summary: 'pnpm test',
      input: JSON.stringify({ command: 'pnpm test --filter=@ramu/web', description: 'Run web tests' }),
      expected: 'pnpm test --filter=@ramu/web',
    },
    {
      id: 'grep-1',
      name: 'Grep',
      summary: 'ToolGroup',
      input: JSON.stringify({ pattern: 'ToolGroup', path: 'apps/web/src/views/agent/components/ToolGroup.tsx' }),
      expected: '&quot;pattern&quot;: &quot;ToolGroup&quot;',
    },
    {
      id: 'fetch-1',
      name: 'WebFetch',
      summary: 'https://example.com/very/long/path/without/spaces/that/must/wrap/cleanly',
      input: JSON.stringify({ url: 'https://example.com/very/long/path/without/spaces/that/must/wrap/cleanly' }),
      expected: 'https://example.com/very/long/path/without/spaces/that/must/wrap/cleanly',
    },
  ]
  for (const item of cases) {
    const openRows = new OpenMemory([[`tool:${item.id}`, true]])
    const html = renderToStaticMarkup(
      createElement(
        OpenRows.Provider,
        { value: openRows },
        createElement(ToolGroup, {
          tools: [{ kind: 'tool-use', toolUseId: item.id, name: item.name, summary: item.summary, input: item.input }],
          results: new Map<string, ToolResult>([
            [item.id, { kind: 'tool-result', toolUseId: item.id, summary: 'ok', isError: false }],
          ]),
          cwd: '',
          active: false,
        }),
      ),
    )
    expect(html, item.name).toContain('grid-cols-[minmax(0,1fr)_auto]')
    expect(html, item.name).toContain('col-span-full min-w-0')
    expect(html, item.name).toContain('[overflow-wrap:anywhere]')
    expect(html, item.name).toContain(item.expected)
  }
})

it('keeps the header row above and separate from a tall opened JSON body so the trigger stays clickable to collapse', () => {
  const tallSteps = {
    steps: Array.from({ length: 12 }, (_, i) => ({
      status: i === 0 ? 'in_progress' : 'pending',
      title: `Step ${i + 1}: Investigate git history and mobile thread loading`,
    })),
  }
  const openRows = new OpenMemory([['tool:tall-1', true]])
  const html = renderToStaticMarkup(
    createElement(
      OpenRows.Provider,
      { value: openRows },
      createElement(ToolGroup, {
        tools: [
          {
            kind: 'tool-use',
            toolUseId: 'tall-1',
            name: 'update_steps',
            summary: JSON.stringify(tallSteps, null, 2),
            input: JSON.stringify(tallSteps, null, 2),
          },
        ],
        results: new Map<string, ToolResult>([
          ['tall-1', { kind: 'tool-result', toolUseId: 'tall-1', summary: 'OK', isError: false }],
        ]),
        cwd: '',
        active: false,
      }),
    ),
  )
  const triggerAt = html.indexOf('aria-expanded="true"')
  const panelAt = html.indexOf('data-slot="collapsible-content"', triggerAt)
  expect(triggerAt).toBeGreaterThan(-1)
  expect(panelAt).toBeGreaterThan(triggerAt)
  expect(html).not.toContain('basis-full')
  expect(html).toContain('grid-cols-[minmax(0,1fr)_auto]')
  expect(html).toContain('col-span-full min-w-0')
  expect(html).toContain('max-h-48 overflow-auto')
})
