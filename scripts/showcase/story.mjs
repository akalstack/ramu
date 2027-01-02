// The made-up story every public picture and the video tell: a small shop, one message, three threads. Names, words and
// code live here, so a change to the story is an edit to this file. Nothing in it is a real person, shop or repository.
import { readFileSync } from 'node:fs'

export const HOST = 'Studio Mac'
export const PHONE = 'iPhone'
export const OWNER = 'sari-studio'
export const PERSON = { name: 'Sari', email: 'sari@example.com', login: 'sari-studio' }
/** The time every clock starts from, in the pictures' own time zone (UTC). */
export const STARTS_AT = Date.UTC(2027, 0, 12, 9, 41, 0)

export const PROJECT = 'Shop to-dos'
export const MESSAGE =
  'Customers forget their appointments, receipts cut off the last line, and pricing needs a yearly plan. Sort all three and open pull requests.'

const booking = {
  'README.md': '# barbershop-booking\n\nOnline booking for the shop.\n',
  'package.json': '{\n  "name": "barbershop-booking",\n  "private": true\n}\n',
  'src/bookings.ts':
    'export interface Booking {\n  id: string\n  customer: string\n  phone: string\n  startsAt: Date\n}\n\nexport async function upcoming(from: Date, until: Date): Promise<Booking[]> {\n  return db.bookings.between(from, until)\n}\n',
  'src/jobs/index.ts': "import { closeDay } from './closeDay'\n\nexport const jobs = [closeDay]\n",
}
const pos = {
  'README.md': '# warung-pos\n\nThe till and its receipts.\n',
  'src/receipt.ts':
    "import { feed, print } from './printer'\n\nexport function printReceipt(lines: string[]) {\n  for (const line of lines) print(line)\n  feed(1)\n  cut()\n}\n",
  'test/receipt.test.ts':
    "import { printReceipt } from '../src/receipt'\n\ntest('prints every line', () => {\n  printReceipt(['Coffee', 'Total'])\n  expect(printed()).toEqual(['Coffee', 'Total'])\n})\n",
}
const site = {
  'README.md': '# studio-site\n\nThe studio’s website.\n',
  'src/pricing.ts':
    "export const plans = [\n  { id: 'solo', name: 'Solo', monthly: 12 },\n  { id: 'studio', name: 'Studio', monthly: 29 },\n]\n",
}
export const REPOSITORIES = { 'barbershop-booking': booking, 'warung-pos': pos, 'studio-site': site }

const REMIND = `import { upcoming } from '../bookings'
import { sendMessage } from '../messages'

const DAY = 24 * 60 * 60 * 1000

/** Every evening: one message to each customer with a booking tomorrow. */
export async function remindTomorrow(now = new Date()) {
  const from = startOfDay(new Date(now.getTime() + DAY))
  const until = new Date(from.getTime() + DAY)
  for (const booking of await upcoming(from, until)) {
    if (booking.remindedAt) continue
    await sendMessage(booking.phone, reminderText(booking))
    await markReminded(booking.id)
  }
}
`

/**
 * What each agent does, in order. A step is one thing the app then shows:
 *   say       a line of the reply            tool   a command or a read, with its output
 *   write     a file changed in the checkout commit a commit on the thread's branch
 *   ramu      one of Ramu's own tools, called for real, so the app's own cards appear
 *   until     waits until the capture script gives this cue
 */
export const THREADS = {
  reminders: {
    title: 'Remind customers the day before',
    repository: 'barbershop-booking',
    branch: 'feat/remind-customers',
    pull: {
      number: 24,
      title: 'Remind customers the day before their appointment',
      body: 'Each customer with a booking tomorrow gets one message the evening before.\n\n- A booking is reminded once\n- “Tomorrow” follows the shop’s time zone',
    },
    prompt:
      'Customers forget their appointments. Send each one a reminder the day before, once per booking, and open a pull request.',
    steps: [
      { say: 'I’ll look at how bookings are stored and which jobs already run.' },
      { tool: 'Read', input: { file_path: 'src/bookings.ts' }, output: booking['src/bookings.ts'] },
      { tool: 'Grep', input: { pattern: 'closeDay' }, output: 'src/jobs/index.ts:1' },
      { write: 'src/jobs/remindTomorrow.ts', content: REMIND },
      {
        write: 'src/jobs/index.ts',
        content:
          "import { closeDay } from './closeDay'\nimport { remindTomorrow } from './remindTomorrow'\n\nexport const jobs = [closeDay, remindTomorrow]\n",
      },
      { say: 'The reminder job is in. Running the tests before I open the pull request.' },
      {
        tool: 'Bash',
        input: { command: 'pnpm test reminders' },
        until: 'reminders:finish',
        output: '✓ 9 tests passed',
      },
      { commit: 'Remind customers the day before their appointment' },
      { push: true },
      {
        say: 'Customers now get one reminder the evening before their appointment.\n\n- **One message per booking.** A booking that was already reminded is skipped.\n- **Tomorrow only.** It uses the shop’s own time zone.\n- Nine tests cover the job, and all pass.\n\nThe pull request is open: #24.',
      },
    ],
  },
  receipts: {
    title: 'Fix the cut-off last line on receipts',
    repository: 'warung-pos',
    branch: 'fix/receipt-last-line',
    pull: {
      number: 11,
      title: 'Feed the paper before the cut',
      body: 'The blade sits four lines above the print head, so the last line was cut off. The till now feeds four lines first.',
    },
    prompt: 'Receipts lose their last line. Find out why, fix it with a test and open a pull request.',
    steps: [
      { say: 'The cut may happen before the last line has left the printer. Checking the receipt code.' },
      { tool: 'Read', input: { file_path: 'src/receipt.ts' }, output: pos['src/receipt.ts'] },
      {
        write: 'src/receipt.ts',
        content:
          "import { feed, print } from './printer'\n\n/** The blade sits this many lines above the print head. */\nconst LINES_TO_BLADE = 4\n\nexport function printReceipt(lines: string[]) {\n  for (const line of lines) print(line)\n  feed(LINES_TO_BLADE)\n  cut()\n}\n",
      },
      {
        write: 'test/receipt.test.ts',
        content:
          pos['test/receipt.test.ts'] +
          "\ntest('feeds the last line past the blade', () => {\n  printReceipt(['Total'])\n  expect(linesFedBeforeCut()).toBe(4)\n})\n",
      },
      { tool: 'Bash', input: { command: 'pnpm test receipt' }, until: 'receipts:finish', output: '✓ 6 tests passed' },
      { commit: 'Feed the paper before the cut' },
      { push: true },
      {
        say: 'Receipts now print to the last line.\n\nThe blade sits four lines above the print head, and the till fed only one line before cutting. It now feeds four, and a new test keeps it that way.\n\nThe pull request is open: #11.',
      },
    ],
  },
  pricing: {
    title: 'Add yearly plans to pricing',
    repository: 'studio-site',
    branch: 'feat/yearly-plans',
    pull: {
      number: 7,
      title: 'Add yearly plans to pricing',
      body: 'A yearly price for both plans: pay for ten months, get twelve.',
    },
    prompt: 'Add a yearly plan to the pricing page and open a pull request.',
    steps: [
      { say: 'I’ll read the pricing page first.' },
      { tool: 'Read', input: { file_path: 'src/pricing.ts' }, output: site['src/pricing.ts'] },
      { until: 'pricing:ask' },
      {
        ramu: 'ask_user',
        arguments: {
          blocking: true,
          questions: [
            {
              id: 'yearly',
              header: 'Yearly price',
              question: 'What should people get for paying yearly?',
              recommended: 'Two months free',
              options: [
                { label: 'Two months free', description: 'Pay for ten months, get twelve' },
                { label: '10% off', description: 'A smaller, simpler discount' },
                { label: 'No discount', description: 'Only the convenience of one payment' },
              ],
            },
          ],
        },
      },
      { say: 'Two months free it is. Adding the yearly price to both plans.' },
      {
        write: 'src/pricing.ts',
        content:
          "/** Paying yearly costs ten months. */\nconst yearly = (monthly: number) => monthly * 10\n\nexport const plans = [\n  { id: 'solo', name: 'Solo', monthly: 12, yearly: yearly(12) },\n  { id: 'studio', name: 'Studio', monthly: 29, yearly: yearly(29) },\n]\n",
      },
      { tool: 'Bash', input: { command: 'pnpm test pricing' }, until: 'pricing:finish', output: '✓ 4 tests passed' },
      { commit: 'Add yearly plans to pricing' },
      { push: true },
      {
        say: 'Both plans now have a yearly price: ten months paid, twelve months of use.\n\nThe pull request is open: #7.',
      },
    ],
  },
}

/** The project's own agent: what it answers to the first message, and to its threads' reports. */
export const PROJECT_STEPS = {
  first: [
    { until: 'project:start' },
    {
      ramu: 'thread_start',
      arguments: {
        request: 'Reminders, receipts and yearly pricing',
        threads: Object.values(THREADS).map((thread) => ({
          title: thread.title,
          project: thread.repository,
          prompt: thread.prompt,
          checkout: 'worktree',
          branch: thread.branch,
        })),
      },
    },
    {
      say: 'Three threads are on it, each in its own repository and on its own branch. I’ll tell you when they’re done.',
    },
  ],
  report: [
    { say: 'All three are done, and their pull requests passed every check. They’re yours to review and merge.' },
  ],
}

const bars = [
  ['Mon', 9],
  ['Tue', 14],
  ['Wed', 12],
  ['Thu', 17],
  ['Fri', 23],
  ['Sat', 28],
]
/** The artifact in the pictures: a small page the shop keeps, made with Ramu's own kit. */
export const ARTIFACT = {
  title: 'Bookings this week',
  summary: 'Bookings per day, missed appointments and the busiest hour.',
  icon: '💈',
  html: `<link rel="stylesheet" href="ramu:kit"><style>.bars{display:flex;align-items:flex-end;gap:10px;height:200px}.bars div{flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:6px;height:100%}.bars i{display:block;width:100%;border-radius:6px 6px 2px 2px;background:var(--primary,#8b5cf6)}</style><div class="stack"><div class="row"><h2 style="margin:0">Bookings this week</h2><span class="spacer"></span><span class="badge" data-tone="success">12% up</span></div><div class="grid"><div class="card stat"><span class="stat-label">Bookings</span><span class="stat-value">103</span></div><div class="card stat"><span class="stat-label">Missed</span><span class="stat-value">4</span></div><div class="card stat"><span class="stat-label">Busiest hour</span><span class="stat-value">5 pm</span></div></div><div class="card"><div class="bars">${bars.map(([day, count]) => `<div><span>${count}</span><i style="height:${count * 5}px"></i><span class="muted">${day}</span></div>`).join('')}</div></div></div>`,
}
export const ARTIFACT_THREAD = {
  title: 'Weekly numbers',
  message: 'Show me this week’s bookings at a glance.',
  steps: [
    { ramu: 'artifact_show', arguments: { title: ARTIFACT.title, icon: ARTIFACT.icon, html: ARTIFACT.html } },
    {
      say: 'Saturday was the busiest day with 28 bookings, and only 4 people missed their appointment. Ask me to change anything on the page.',
    },
  ],
}

/**
 * What the pictures of the site's features add to the same shop (see features.mjs): the plan of the agent at work runs out
 * and another carries on, one agent saves a note and another follows it, and one sentence becomes a site that is live.
 */
const limitAt = THREADS.reminders.steps.findIndex((step) => step.say?.startsWith('The reminder job is in'))
export const HANDOVER = {
  before: [...THREADS.reminders.steps.slice(0, limitAt), { until: 'plan:limit' }, { limit: true }],
  after: [
    { say: 'The reminder job is written and not tested yet. Running the tests, then I’ll open the pull request.' },
    ...THREADS.reminders.steps.slice(limitAt + 1),
  ],
}
export const SITE_REPOSITORY = {
  name: 'barbershop-site',
  files: { 'README.md': '# barbershop-site\n\nThe shop’s own page.\n' },
}
const NOTE = {
  title: 'When writing to customers: under 160 characters, signed “Sari’s”',
  content: 'Messages to customers stay under 160 characters and end with “Sari’s”.',
}
export const NOTES = [
  [
    'feedback',
    'When a job is done: say what changed in plain words first',
    'Start with what changed for the shop, then the details.',
  ],
  ['user', 'Prices: show them in dollars, without cents', 'Round prices and leave out the cents.'],
  ['feedback', 'Before opening a pull request: run the tests', 'Run the tests and say how many passed.'],
]
export const FEATURE_THREADS = {
  remember: {
    title: 'Reminder wording',
    message: 'From now on, keep messages to customers under 160 characters and sign them “Sari’s”.',
    steps: [
      { until: 'remember:finish' },
      { ramu: 'memory_save', arguments: { kind: 'feedback', scope: 'global', ...NOTE } },
      { say: 'Saved. Every agent writes to your customers that way from now on.' },
    ],
  },
  recall: {
    title: 'Moved booking message',
    provider: 'codex',
    message: 'Write the message for a booking we had to move.',
    steps: [
      { until: 'recall:finish' },
      { recall: NOTE.title },
      {
        say: 'Here it is, 89 characters with your signature:\n\n> Hi Dina, we moved your booking to Friday at 3 pm. Reply if another time suits you. Sari’s',
      },
    ],
  },
  live: {
    title: 'Put the shop’s site live',
    repository: SITE_REPOSITORY.name,
    message: 'Make a one-page site for the barbershop with prices and opening hours, and put it live.',
    steps: [
      { say: 'I’ll build one page with the prices, the opening hours and a button to book.' },
      {
        write: 'index.html',
        content: readFileSync(new URL('barbershop.html', import.meta.url), 'utf8'),
      },
      { commit: 'The shop’s page' },
      { until: 'live:ask' },
      { say: 'The page is ready. Putting it live needs your yes.' },
      { ask: 'npx vercel deploy --prod', output: 'Production: https://barbershop.example.com' },
      {
        say: 'Your site is live: [barbershop.example.com](https://barbershop.example.com)\n\nIt runs on your own Vercel account, and the code is in your repository.',
      },
    ],
  },
}
/** Tools and skills set up once for every agent. */
export const SERVERS = {
  Figma: ['get_design', 'get_image'],
  Linear: ['find_issues', 'read_issue', 'update_issue'],
  Notion: ['search_pages', 'read_page'],
  Sentry: ['find_errors', 'read_error'],
}
export const SKILLS = [
  ['release-notes', 'Use when writing what changed for the shop’s customers.'],
  ['price-change', 'Use when a price changes: update the page, the till and the sign.'],
  ['receipt-check', 'Use after changing receipts: print one and read it to the last line.'],
]
