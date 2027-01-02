// Takes the pictures of what Ramu does beyond starting threads, for the site, the launch film and Product Hunt:
//
//   pnpm build && pnpm --filter @ramu/mobile build:browser
//   node scripts/showcase/features.mjs [folder] [opening,shared,handover]
//
// The same shop as capture.mjs, a little further on: a plan runs out and another agent carries on, a note saved with one
// agent is followed by another, every agent shares one list of tools, and one sentence becomes a site that is live.
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { CLEAN, seen, still } from './pages.mjs'
import { FEATURE_THREADS, NOTES, PROJECT, SERVERS, SKILLS, THREADS } from './story.mjs'
import { eventually, openWorld } from './world.mjs'

const out = resolve(process.argv[2] ?? 'output/showcase/features')
mkdirSync(out, { recursive: true })

/** One walk through the app in a world of its own; both run side by side. */
async function walk(story, features) {
  const world = await openWorld({ features })
  try {
    await story(world, await devices(world))
  } catch (error) {
    console.error(world.log().slice(-4000))
    throw error
  } finally {
    await world.close()
  }
}

async function devices(world) {
  const { owner } = world
  const [{ window: desktop }, phone] = await Promise.all([world.openDesktop(), world.openPhone()])
  for (const page of [desktop, phone]) page.setDefaultTimeout(8000)

  const picture = async (name, page) => {
    await delay(900)
    if (page === desktop) await page.mouse.move(700, 895)
    for (const colorScheme of ['dark', 'light']) {
      await page.emulateMedia({ colorScheme })
      await delay(400)
      await still(page)
      await page.screenshot({ path: join(out, `${name}-${colorScheme}.png`), caret: 'hide', style: CLEAN })
    }
    await page.emulateMedia({ colorScheme: 'dark' })
    console.log(name)
  }
  const both = (name) => Promise.all([picture(`desktop-${name}`, desktop), picture(`phone-${name}`, phone)])
  const open = async (title) => {
    await phone.goto(world.pageUrl)
    await Promise.all([desktop, phone].map((page) => seen(page, title).first().click()))
  }
  const place = (name) => desktop.locator(`[data-place="${name}"]`).filter({ visible: true }).first().click()
  /** A thread of its own: in the repository it names, else in none. */
  const start = async ({ title, message, repository, provider = 'claude-code' }) => {
    const projects = await owner.invoke('projects.list')
    const projectId = repository ? projects.find(({ name }) => name === repository).id : 'no-project'
    const { id } = await owner.invoke('tasks.create', { projectId, title, mode: 'current' })
    const settings = { provider, model: '', effort: null, access: 'auto', autoFallback: true }
    await owner.invoke('agent.start', id, message, settings)
    await owner.invoke('tasks.rename', id, title)
    return id
  }
  /** Half a minute of work goes by, then the thread does the rest. */
  const work = async (cue) => {
    await delay(300)
    await world.skip(34)
    await delay(200)
    world.cue(cue)
  }
  const reaches = (id, wanted) =>
    eventually(`${id} is ${wanted}`, async () => {
      const task = (await owner.invoke('tasks.list')).find((each) => each.id === id)
      return (task?.lifecycle?.waiting?.on === 'person' ? 'asking' : task?.status) === wanted
    })

  return { desktop, phone, picture, both, open, place, start, work, reaches }
}

async function shared(world, { desktop, phone, picture, both, open, place, start, work, reaches }) {
  const { owner } = world
  // One agent is told, another knows.
  for (const [kind, title, content] of NOTES)
    await owner.invoke('memory.save', { projectId: null, kind, title, content })
  const providers = ['claude-code', 'codex', 'opencode', 'cursor']
  for (const [name, tools] of Object.entries(SERVERS)) {
    const server = await owner.invoke('mcpConnectors.save', {
      name,
      serviceAccountId: 'default',
      enabled: true,
      scope: { projectIds: [], hostWide: true },
      providers,
      transport: {
        type: 'stdio',
        command: process.execPath,
        args: [join(import.meta.dirname, 'tools-server.mjs'), ...tools],
        cwd: world.base,
        envSecretRefs: {},
      },
    })
    await owner.invoke(
      'mcpConnectors.turnOn',
      server.id,
      providers.map((provider) => ({ provider, accountId: 'default' })),
    )
  }
  for (const [name, description] of SKILLS)
    await owner.invoke('skills.create', {
      name,
      description,
      content: `# ${name}\n\n${description}\n`,
      projectId: null,
    })
  const { remember, recall, live } = FEATURE_THREADS
  const told = await start(remember)
  await work('remember:finish')
  await reaches(told, 'ready-for-review')
  await open(remember.title)
  await both('remember')
  const asked = await start(recall)
  await work('recall:finish')
  await reaches(asked, 'ready-for-review')
  await open(recall.title)
  await both('recall')
  await place('customize')
  await delay(600)
  const section = (name) => desktop.getByRole('button', { name }).filter({ visible: true }).first().click()
  await section(/^Memory/)
  await picture('desktop-memory', desktop)
  await section(/^MCP servers/)
  await picture('desktop-tools', desktop)
  await section(/^Skills/)
  await picture('desktop-skills', desktop)

  // From one sentence to a live site.
  const id = await start(live)
  await work('live:ask')
  await reaches(id, 'asking')
  await open(live.title)
  await both('deploy-asks')
  await phone.getByRole('button', { name: 'Allow once' }).last().click()
  await reaches(id, 'ready-for-review')
  await both('live')
}

async function handover(world, { desktop, phone, both, open }) {
  const { owner } = world
  // One plan runs out, another carries on.
  await world.send()
  await world.started()
  await open(PROJECT)
  await world.skip(60)
  world.cue('plan:limit')
  await eventually('another agent carries on', async () => {
    const thread = (await owner.invoke('tasks.list')).find(({ title }) => title === THREADS.reminders.title)
    return (await owner.invoke('agent.list', thread.id)).some(({ provider }) => provider === 'codex')
  })
  await both('moved')
  await desktop.locator('[data-summary-button]').first().click()
  await seen(desktop, THREADS.reminders.title, { exact: true }).first().click()
  await seen(phone, THREADS.reminders.title, { exact: true }).last().click()
  await both('moved-thread')
}

/** The whole story from the first message to the report, with nothing beside the conversation. */
async function opening(world, { desktop, phone, both, open }) {
  const { reminders, receipts, pricing } = THREADS
  await world.send({ hold: true })
  await open(PROJECT)
  await both('opening-1-sent')
  world.cue('project:start')
  await world.started()
  await seen(desktop, 'I’ll tell you when').first().waitFor()
  await desktop
    .locator('[data-summary-button][aria-pressed="true"]')
    .first()
    .click({ timeout: 2000 })
    .catch(() => {})
  await both('opening-2-started')
  await world.skip(60)
  for (const cue of ['receipts:finish', `checks:${receipts.pull.number}`, 'pricing:ask']) world.cue(cue)
  await Promise.all([world.state(receipts.title, 'delivered'), world.state(pricing.title, 'asking')])
  await world.pulls()
  await Promise.all(
    [desktop, phone].map((page) =>
      seen(page, /is open$/)
        .first()
        .waitFor(),
    ),
  )
  await phone.getByRole('button', { name: 'Move to activity' }).filter({ visible: true }).first().click()
  await both('opening-3-asks')
  await seen(phone, 'Answer', { exact: true }).last().click()
  await seen(phone, 'Two months free').last().click()
  await seen(phone, 'Submit', { exact: true }).last().click()
  await seen(phone, 'What should people get').first().waitFor({ state: 'hidden' })
  await both('opening-4-answered')
  await world.skip(45)
  for (const { number } of [reminders.pull, pricing.pull]) world.cue(`checks:${number}`)
  for (const cue of ['reminders:finish', 'pricing:finish']) world.cue(cue)
  await Promise.all([reminders, pricing].map((thread) => world.state(thread.title, 'delivered')))
  await world.pulls()
  await Promise.all([desktop, phone].map((page) => seen(page, 'All three are done').first().waitFor()))
  await both('opening-5-done')
}

const WALKS = { opening, shared, handover }
const wanted = process.argv[3]?.split(',') ?? Object.keys(WALKS)
await Promise.all(wanted.map((name) => walk(WALKS[name], name !== 'opening')))
