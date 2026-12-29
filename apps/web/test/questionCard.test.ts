import { rowText } from './rowText'
import { SCROLL_IN_MARGIN } from '../src/components/scroll-in-margin'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { QuestionRequest, QuestionState } from '@ramu/shared/chat/questions'
import { QuestionDock, QuestionRow } from '../src/chat/QuestionCard'
import { OpenMemory } from '@ramu/shared/chat/openFolds'
import { OpenRows } from '../src/views/agent/lib/openRows'

vi.mock('../src/i18n', () => ({
  useLanguage: () => {},
  t: (text: string, values?: Record<string, string | number>) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values?.[key] ?? `{${key}}`)),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ invoke: vi.fn() }) }))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: String }))
// An approval's detail is Markdown; its code frame pulls in Monaco, which needs a browser.
vi.mock('../src/chat/ChatCodeBlock', () => ({ chatCodeComponents: {} }))
vi.mock('../src/ipc', () => ({ copyText: vi.fn() }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/chat/ActionAnswers', () => ({
  ActionAnswers: ({ request }: { request: object }) =>
    createElement('div', { 'data-actions': JSON.stringify(request) }),
}))
// A link in agent text opens files through the workspace, which needs a browser.
vi.mock('../src/chat/ChatReferences', () => ({ ChatLink: () => null }))

const state = vi.hoisted(() => ({ expanded: false }))
vi.mock('@/components/ui/collapsible', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/components/ui/collapsible')>()
  return {
    ...actual,
    Collapsible: (props: React.ComponentProps<typeof actual.Collapsible>) =>
      createElement(actual.Collapsible, { ...props, open: state.expanded || props.open }),
  }
})
beforeEach(() => {
  state.expanded = false
})

const request: QuestionRequest = {
  kind: 'question',
  requestId: 'jira',
  responseMode: 'message',
  questions: [
    {
      id: 'target',
      header: 'Jira target',
      question: 'Which Jira target?',
      multiSelect: false,
      options: [
        { label: 'Create under a Story', description: 'Use the existing story.' },
        { label: 'Create a new Epic', description: 'Group the drafts in a new epic.' },
      ],
    },
  ],
} as QuestionRequest
/** A settled question is one line; `rowOpen` opens it, as the reader would, to its questions and answers. */
const render = (answer?: string, multiSelect = false, rowOpen = true) => {
  const status: QuestionState = {
    answers: answer ? { target: answer } : {},
    drafts: { target: 'Create a new Epic' },
    waiting: false,
    outcome: answer ? 'answered' : 'dismissed',
  }
  return renderToStaticMarkup(
    createElement(
      OpenRows.Provider,
      { value: new OpenMemory([['question:jira', rowOpen]]) },
      createElement(QuestionRow, {
        request: { ...request, questions: request.questions.map((q) => ({ ...q, multiSelect })) },
        status,
        pending: false,
      }),
    ),
  )
}

it('settles to one closed line saying how it ended and what it asked, like a tool row', () => {
  const html = render('Create under a Story', false, false)
  expect(rowText(html)).toBe('Which Jira target? · Answered · Asked a question')
  expect(html).toContain('aria-expanded="false"')
  expect(html).toContain('data-question-request="jira"')
  expect(html).not.toContain('>Answer</span>')
})

it('keeps all offered options and descriptions with the chosen option checked and the answer below', () => {
  state.expanded = true
  const html = render('Create under a Story')
  expect(html).toContain('Use the existing story.')
  expect(html).toContain('Group the drafts in a new epic.')
  expect(html).toMatch(/checked=""[^>]*\/><span[^>]*>Create under a Story/)
  expect(html).toMatch(/<input[^>]+type="radio"(?![^>]*checked)[^>]*\/><span[^>]*>Create a new Epic/)
  expect(html.indexOf('>Answer</span>')).toBeGreaterThan(html.indexOf('</ul>'))
  expect(html).toMatch(/font-semibold text-foreground[^>]*>Create under a Story<\/p>/)
  expect(html).not.toContain('grid-template-columns')
})

it('marks each selected option in a multiple-choice answer', () => {
  state.expanded = true
  const html = render('Create under a Story, Create a new Epic', true)
  expect(html.match(/checked=""/g)).toHaveLength(2)
  expect(html.match(/type="checkbox"/g)).toHaveLength(2)
})

it('retains offered options for a typed answer without marking any as chosen', () => {
  state.expanded = true
  const html = render('Use PROJ-25293 directly')
  expect(html).toContain('Create under a Story')
  expect(html).toContain('Create a new Epic')
  expect(html).toMatch(/font-semibold text-foreground[^>]*>Use PROJ-25293 directly<\/p>/)
  expect(html).not.toContain('checked=""')
})

it('does not present an unsent draft as the user’s submitted choice', () => {
  const html = render()
  expect(html).toContain('No answer')
  expect(html).not.toContain('checked=""')
  expect(html).not.toContain('>Answer</span>')
})

it('opened, lists each question with its answer, options collapsed behind an accessible control', () => {
  const html = render('Create under a Story')
  expect(html).toContain('Which Jira target?')
  expect(html).toMatch(/font-semibold text-foreground[^>]*>Create under a Story<\/p>/)
  expect(html).toContain('aria-expanded="false"')
  expect(html).not.toContain('Use the existing story.')
  expect(html).not.toContain('Create a new Epic')
})

it('keeps a custom answer visible while the offered options are collapsed', () => {
  const html = render('Use PROJ-25293 directly')
  expect(html).toContain('Use PROJ-25293 directly')
  expect(html).not.toContain('Create under a Story')
  expect(html).not.toContain('Create a new Epic')
})

it.each(['', '   ', 'The app closed instead of saving.'])(
  'renders a free-text-only question with explicit submission for draft %j',
  (draft) => {
    const freeText: QuestionRequest = {
      ...request,
      responseMode: 'ramu',
      questions: [{ id: 'details', header: 'Details', question: 'What happened?', options: [], multiSelect: false }],
    }
    const html = renderToStaticMarkup(
      createElement(QuestionDock, {
        sessionId: 'session',
        requests: [freeText],
        states: new Map([[freeText.requestId, { answers: {}, drafts: { details: draft }, waiting: true }]]),
        open: true,
        onOpenChange() {},
        focus: null,
      }),
    )
    expect(html).toContain('The agent is waiting for your answer')
    expect(html).toContain('placeholder="Type your answer"')
    expect(html).toContain('aria-label="Answer: What happened?"')
    expect(html).not.toMatch(/type="(?:radio|checkbox)"/)
    expect(html).toContain('Send answer')
    const sendButton = html.match(/<button[^>]*>Send answer<\/button>/)?.[0]
    expect(sendButton).toBeDefined()
    // A disabled button with a reason stays focusable, so it is marked aria-disabled rather than natively disabled.
    expect(/\s(?:disabled(?:=|\s|>)|aria-disabled="true")/.test(sendButton!)).toBe(!draft.trim())
  },
)

it('keeps an approval to one line and shows what it is about as rendered Markdown below it', () => {
  const approval: QuestionRequest = {
    ...request,
    responseMode: 'ramu',
    questions: [
      {
        id: 'choice',
        header: 'Skills',
        question: 'Change the skill worklog?',
        detail: '**Instructions**\n\n```diff\n-Old step.\n+New step.\n```',
        options: [
          { label: 'Save', description: '' },
          { label: 'Cancel', description: '' },
        ],
        multiSelect: false,
      },
    ],
  }
  const html = renderToStaticMarkup(
    createElement(QuestionDock, {
      sessionId: 'session',
      requests: [approval],
      states: new Map([[approval.requestId, { answers: {}, drafts: {}, waiting: true }]]),
      open: true,
      onOpenChange() {},
      focus: null,
    }),
  )
  expect(html).toContain('<p>Change the skill worklog?</p>')
  expect(html).toMatch(/class="[^"]*question-detail[^"]*"/)
  expect(html).toContain('<strong>Instructions</strong>')
  expect(html).toContain('Old step.')
  expect(html).toContain('New step.')
  expect(html).not.toContain('```')
})

it('tags the recommended option, heads each group and keeps the rest under More options with their number keys', () => {
  const delivery: QuestionRequest = {
    ...request,
    responseMode: 'ramu',
    questions: [
      {
        id: 'delivery',
        header: 'Delivery',
        question: 'How should finished work in shop be delivered?',
        options: [
          { label: 'Merge pull request after checks', description: 'Asks you to merge.' },
          { label: 'Merge pull request after checks, only when I ask', description: 'The same, when you ask.' },
          { label: 'Pull request (you merge)', description: 'You merge it.', group: 'Review first' },
          { label: 'Land on main (no PR)', description: 'No pull request.', group: 'Straight to main', more: true },
        ],
        recommended: 'Merge pull request after checks',
        multiSelect: false,
      },
    ],
  }
  const dock = (drafts: Record<string, string>) =>
    renderToStaticMarkup(
      createElement(QuestionDock, {
        sessionId: 'session',
        requests: [delivery],
        states: new Map([[delivery.requestId, { answers: {}, drafts, waiting: true }]]),
        open: true,
        onOpenChange() {},
        focus: null,
      }),
    )
  const html = dock({})
  expect(html).toMatch(/>Merge pull request after checks<span[^>]*><span[^>]*>Recommended<\/span>/)
  expect(html).not.toContain('(Recommended)')
  expect(html).toMatch(/question-option-group[^>]*>Review first</)
  expect(html).not.toContain('Land on main (no PR)')
  expect(html).toContain('More options')
  // A folded option that is picked, such as with its number key, shows, and keeps its number.
  const picked = dock({ delivery: 'Land on main (no PR)' })
  expect(picked).toMatch(/question-option-group[^>]*>Straight to main</)
  expect(picked).toMatch(/>Land on main \(no PR\)<\/span><kbd[^>]*>4<\/kbd>/)
  // Each heading's choices are a list of their own.
  expect(picked.match(/data-option-list/g)).toHaveLength(3)
  expect(picked).not.toContain('More options')
})

it('draws a question and its choices as Markdown, and lists the open one as plain words', () => {
  const marked: QuestionRequest = {
    ...request,
    questions: [
      {
        id: 'target',
        header: 'Layout',
        question: 'Which **layout**?\n\n- `compact`\n- wide',
        multiSelect: false,
        options: [{ label: 'Compact', description: 'Uses `one` column.' }],
      },
    ],
  }
  const dock = renderToStaticMarkup(
    createElement(QuestionDock, {
      sessionId: 's',
      requests: [marked],
      states: new Map(),
      open: true,
      onOpenChange: () => {},
      focus: null,
    }),
  )
  expect(dock).toContain('<strong>layout</strong>')
  expect(dock).toContain('<li>wide</li>')
  expect(dock).not.toContain('**layout**')
  expect(dock).not.toContain('`one`')
  const row = renderToStaticMarkup(
    createElement(QuestionRow, {
      request: marked,
      status: { answers: {}, drafts: {}, waiting: false },
      pending: true,
    }),
  )
  expect(row).toContain('Which layout? compact wide')
})

it('scrolls into the margin beside the message box, and shows whole in a card of the conversation', () => {
  const body = (inCard: boolean) =>
    /class="(question-dock-body[^"]*)"/.exec(
      renderToStaticMarkup(
        createElement(QuestionDock, {
          sessionId: 's',
          taskId: 't',
          requests: [request],
          states: new Map(),
          open: true,
          onOpenChange: () => {},
          focus: null,
          shown: true,
          inCard,
        } as unknown as React.ComponentProps<typeof QuestionDock>),
      ),
    )![1]!
  expect(body(false)).toContain(SCROLL_IN_MARGIN)
  expect(body(false)).toContain('scroll-fade-y')
  expect(body(true)).toBe('question-dock-body')
})

const dock = (question: object) =>
  renderToStaticMarkup(
    createElement(QuestionDock, {
      sessionId: 's',
      taskId: 't',
      requests: [{ ...request, questions: [{ id: 'q', header: '', multiSelect: false, ...question }] } as never],
      states: new Map(),
      open: true,
      onOpenChange: () => {},
      focus: null,
    }),
  )
const short = [
  { label: 'Done', description: '' },
  { label: "I can't", description: '' },
]

it('asks someone to act with one row, and nothing to pick, type, send or dismiss', () => {
  const html = dock({
    question: 'Sign in to the bank',
    detail: 'The payment needs it.',
    options: short,
    open: { kind: 'browser', label: 'Open sign-in' },
  })
  expect(html).toContain('Sign in to the bank')
  expect(html).toContain('The payment needs it.')
  expect(html).toContain('data-actions=')
  expect(html).not.toMatch(/<(input|textarea|fieldset|kbd)/)
  expect(html).not.toMatch(/>(Send answer|Dismiss)</)
})

it('puts two short answers side by side, still picked first and sent after, and lists ones to read about', () => {
  const beside = dock({ question: 'Approved?', options: short, recommended: 'Done' })
  expect(beside).toContain('data-option-list="row"')
  expect(beside).toContain('Recommended')
  expect(beside).toContain('Send answer')
  expect(beside).toContain('type="radio"')
  const described = [{ label: 'Done', description: 'Publishes it.' }, short[1]]
  expect(dock({ question: 'Approved?', options: described })).toContain('data-option-list=""')
})
