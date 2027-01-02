// One throwaway Ramu for the pictures: made-up repositories, a service with the scripted agent, the real desktop app and
// the phone app's page, all in a temporary folder with a home of its own. Nothing of the person's is read or changed.
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'node:https'
import net from 'node:net'
import { dirname, extname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import tls from 'node:tls'
import { _electron, chromium } from 'playwright-core'
import { connect } from '../perf/lib.mjs'
import { headersFor } from '../release/browser-page.mjs'
import { give } from './cues.mjs'
import { HOST, MESSAGE, OWNER, PERSON, PHONE, PROJECT, REPOSITORIES, SITE_REPOSITORY, STARTS_AT } from './story.mjs'

const root = resolve(import.meta.dirname, '../..')
const desktop = join(root, 'apps/desktop')
const daemon = join(desktop, 'out/main/daemon.js')
const page = join(root, 'apps/mobile/dist/browser')
const electronPath = createRequire(join(desktop, 'package.json'))('electron')
/** The 6.3-inch iPhone's screen in points. */
const PHONE_SIZE = { width: 402, height: 874 }
/** The 13-inch iPad's. */
export const TABLET_SIZE = { width: 1032, height: 1376 }

const freePort = () =>
  new Promise((done) => {
    const probe = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => done(port))
    })
  })

/** Waits for `check` to give a value, and says what never came. */
export async function eventually(what, check, seconds = 20) {
  for (const end = Date.now() + seconds * 1000; ;) {
    const value = await check()
    if (value) return value
    if (Date.now() > end) throw new Error(`Never happened: ${what}`)
    await delay(50)
  }
}

/**
 * `now` keeps the real time, for a device whose clock the pictures cannot set. `features` tells the longer story of
 * features.mjs.
 */
export async function openWorld({ now = false, features = false } = {}) {
  for (const [file, build] of [
    [daemon, 'pnpm build'],
    [join(page, 'index.html'), 'pnpm --filter @ramu/mobile build:browser'],
  ])
    if (!existsSync(file)) throw new Error(`Build first: ${build}`)
  // A socket path has a short limit, which macOS's own temporary folder nearly uses up.
  const base = realpathSync(mkdtempSync('/tmp/ramu-show-'))
  const at = (...parts) => join(base, ...parts)
  const closing = [() => rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })]
  const close = async () => {
    for (const step of closing.splice(0).reverse()) await Promise.resolve(step()).catch(() => {})
  }
  try {
    return { ...(await start(base, at, closing, now, features)), close }
  } catch (error) {
    await close()
    throw error
  }
}

async function start(base, at, closing, now, features) {
  for (const folder of ['bin', 'home', 'profile', 'worktrees', 'code', 'github']) mkdirSync(at(folder))
  writeFileSync(at('bin/gh'), '#!/bin/sh\nif [ "$1 $2" = "auth token" ]; then echo showcase; exit 0; fi\nexit 1\n')
  // The service puts the login shell's folders first on its PATH; this shell keeps the run's own there.
  writeFileSync(at('bin/shell'), '#!/bin/sh\nfor last; do :; done\nexec /bin/sh -c "$last"\n')
  for (const name of ['gh', 'shell']) chmodSync(at('bin', name), 0o755)
  writeFileSync(at('cues'), '')
  writeFileSync(at('pushed'), '')
  writeFileSync(at('profile/host-name.json'), JSON.stringify({ name: HOST }))
  writeFileSync(
    at('home/.gitconfig'),
    `[user]\n\tname = ${PERSON.name}\n\temail = ${PERSON.email}\n[init]\n\tdefaultBranch = main\n[http]\n\tproxy = http://127.0.0.1:9\n[url "${at('github')}/"]\n\tpushInsteadOf = https://github.com/\n`,
  )
  // Nothing of the terminal's own environment goes along: no keys, accounts or folders.
  const clean = {
    PATH: [at('bin'), dirname(process.execPath), '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':'),
    SHELL: at('bin/shell'),
    HOME: at('home'),
    USER: 'sari',
    LANG: 'en_US.UTF-8',
    TZ: 'UTC',
    TMPDIR: base,
  }
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, env: clean, stdio: 'pipe' })
  const repositories = features ? { ...REPOSITORIES, [SITE_REPOSITORY.name]: SITE_REPOSITORY.files } : REPOSITORIES
  for (const [name, files] of Object.entries(repositories)) {
    const folder = at('code', name)
    for (const [file, content] of Object.entries(files)) {
      mkdirSync(dirname(join(folder, file)), { recursive: true })
      writeFileSync(join(folder, file), content)
    }
    git(folder, 'init', '-q')
    git(folder, 'add', '.')
    git(folder, 'commit', '-qm', 'First version')
    git(folder, 'remote', 'add', 'origin', `https://github.com/${OWNER}/${name}.git`)
    git(base, 'init', '-q', '--bare', at('github', OWNER, `${name}.git`))
    git(folder, 'push', '-q', '-u', 'origin', 'main')
  }

  const [hostPort, tunnelPort, pagePort] = [await freePort(), await freePort(), await freePort()]
  const hostUrl = `https://localhost:${tunnelPort}`
  const pageUrl = `https://localhost:${pagePort}`
  const socketPath = at(
    `ramu-${process.getuid()}-${createHash('sha256').update(at('profile')).digest('hex').slice(0, 20)}.sock`,
  )
  const shift = now ? 0 : STARTS_AT - Date.now()
  const env = {
    ...clean,
    RAMU_USER_DATA: at('profile'),
    RAMU_WORKTREES: at('worktrees'),
    RAMU_SOCKET: socketPath,
    RAMU_LISTEN: `127.0.0.1:${hostPort}`,
    RAMU_PUBLIC_URL: hostUrl,
    RAMU_BROWSER_ORIGINS: pageUrl,
    RAMU_FAKE_AGENT: '1',
    // Artifacts are drawn by the installed test browser; an empty home folder would make the service download one.
    RAMU_INTERACTIVE_BROWSER: chromium.executablePath(),
    RAMU_E2E_HEADLESS: '1',
    RAMU_EXIT_WITH_PID: String(process.pid),
    SHOWCASE_SHIFT: String(shift),
    SHOWCASE_CUES: at('cues'),
    SHOWCASE_PUSHED: at('pushed'),
    SHOWCASE_GITHUB: at('github'),
    ...(features ? { SHOWCASE_FEATURES: '1' } : {}),
    ...(process.env.SHOWCASE_LOG_GITHUB ? { SHOWCASE_LOG_GITHUB: '1' } : {}),
  }
  let log = ''
  const keep = (stream) =>
    stream.on('data', (chunk) => (log = (log + String(chunk).replace(/^(.{400}).*$/gm, '$1…')).slice(-200_000)))
  // The desktop's own service, run as the desktop runs it, so both are the same build.
  const service = spawn(electronPath, ['--import', join(import.meta.dirname, 'preload.mjs'), daemon], {
    cwd: base,
    env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
    // A group of its own, so the agents' tools that the service looks for end with it.
    detached: true,
  })
  keep(service.stdout)
  keep(service.stderr)
  const owner = await eventually('the service starts', () => {
    if (service.exitCode !== null) throw new Error(`The service ended:\n${log.slice(-3000)}`)
    return existsSync(socketPath) && connect(socketPath).catch(() => null)
  })
  closing.push(async () => {
    await Promise.race([owner.invoke('background.stop'), delay(3000)]).catch(() => {})
    owner.close()
    for (let i = 0; i < 50 && service.exitCode === null; i++) await delay(100)
    try {
      process.kill(-service.pid, 'SIGKILL')
    } catch {
      // Everything had ended.
    }
  })
  for (const name of Object.keys(repositories)) await owner.invoke('projects.addFolder', at('code', name))
  const { taskId } = await owner.invoke('chats.start')
  await owner.invoke('tasks.rename', taskId, PROJECT)

  const clock = `(() => { const Real = Date, shift = ${shift}; now = () => Real.now() + shift + (Number(sessionStorage.showcaseSkip) || 0); globalThis.Date = class Date extends Real { constructor(...a) { super(...(a.length ? a : [now()])) } static now() { return now() } } })()`
  const pages = []
  let skipped = 0

  async function openDesktop({ appearance = 'dark', scale = 2 } = {}) {
    writeFileSync(at('profile/device-state.json'), JSON.stringify({ appearance: 'system' }))
    const app = await _electron.launch({
      executablePath: electronPath,
      args: ['--use-mock-keychain', `--force-device-scale-factor=${scale}`, desktop],
      cwd: desktop,
      env: { ...env, RAMU_SOCKET: undefined },
      colorScheme: appearance,
      timeout: 30_000,
    })
    keep(app.process().stderr)
    // macOS quits an app with no window on screen and no Dock icon after half a minute.
    await app.evaluate(({ app }) => app.dock?.show())
    closing.push(() => app.close())
    const window = await app.firstWindow({ timeout: 20_000 })
    const ready = () => window.waitForSelector('nav.app-sidebar .hosts-pill', { timeout: 20_000 })
    // The app's own first load has to end before a second one, which starts with the story's clock.
    await ready()
    await window.addInitScript(clock)
    await window.reload()
    await ready()
    pages.push(window)
    return { app, window }
  }

  let served
  /** The phone app's page behind HTTPS, and the host behind a tunnel, as both are on the internet. */
  async function servePhone() {
    const cert = [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '2',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=DNS:localhost',
    ]
    execFileSync('openssl', [...cert, '-keyout', at('key'), '-out', at('cert')], { stdio: 'ignore' })
    const secure = { key: readFileSync(at('key')), cert: readFileSync(at('cert')) }
    const headers = readFileSync(join(page, '_headers'), 'utf8')
    const types = {
      '.js': 'text/javascript',
      '.css': 'text/css',
      '.html': 'text/html',
      '.json': 'application/json',
      '.png': 'image/png',
      '.svg': 'image/svg+xml',
      '.woff2': 'font/woff2',
      '.ttf': 'font/ttf',
    }
    const tunnel = tls.createServer(secure, (from) => {
      const to = net.connect(hostPort, '127.0.0.1')
      from.once('data', (data) => {
        to.write(Buffer.from(data.toString('latin1').replace('\r\n', '\r\nX-Forwarded-For: 203.0.113.9\r\n'), 'latin1'))
        from.pipe(to)
      })
      to.pipe(from)
      for (const [one, other] of [
        [from, to],
        [to, from],
      ])
        one.on('error', () => other.destroy()).on('close', () => other.destroy())
    })
    const site = createServer(secure, (request, response) => {
      const { pathname } = new URL(request.url, pageUrl)
      const file = join(page, decodeURIComponent(pathname))
      const send =
        pathname !== '/' && file.startsWith(page) && existsSync(file) && statSync(file).isFile()
          ? file
          : join(page, 'index.html')
      response.writeHead(200, {
        'Content-Type': types[extname(send)] ?? 'application/octet-stream',
        ...Object.fromEntries(headersFor(pathname, headers)),
      })
      response.end(readFileSync(send))
    })
    await new Promise((done) => tunnel.listen(tunnelPort, '127.0.0.1', done))
    await new Promise((done) => site.listen(pagePort, '127.0.0.1', done))
    // An artifact's sandboxed frame in a process of its own is drawn at a third of its size in a phone-sized picture.
    const browser = await chromium.launch({
      args: ['--disable-features=IsolateSandboxedIframes', '--disable-site-isolation-trials'],
    })
    closing.push(async () => {
      await browser.close()
      tunnel.close()
      site.close()
      site.closeAllConnections()
    })
    return browser
  }

  /** A link that pairs one more device, as `ramu pair` gives it. */
  function pairOffer() {
    const cli = join(desktop, 'out/main/cli.js')
    const offer = execFileSync(electronPath, [cli, 'pair', '--json', '--url', hostUrl], {
      env: { ...env, ELECTRON_RUN_AS_NODE: '1', RAMU_TERMINAL_COMMAND: '1' },
      encoding: 'utf8',
    })
    return JSON.parse(offer)
  }

  async function openPhone({ appearance = 'dark', scale = 3, size = PHONE_SIZE } = {}) {
    const browser = await (served ??= servePhone())
    const context = await browser.newContext({
      ignoreHTTPSErrors: true,
      viewport: size,
      deviceScaleFactor: scale,
      isMobile: true,
      hasTouch: true,
      colorScheme: appearance,
      // A message's entrance can stop before it is visible on this page, and a picture needs none.
      reducedMotion: 'reduce',
      locale: 'en-US',
      timezoneId: 'UTC',
    })
    await context.addInitScript(clock)
    const phone = await context.newPage()
    await phone.goto(pairOffer().browserLink)
    const name = phone.getByRole('textbox').first()
    if (await name.isVisible().catch(() => false)) await name.fill(PHONE)
    await phone.getByRole('button', { name: 'Pair', exact: true }).click({ timeout: 20_000 })
    pages.push(phone)
    return phone
  }

  return {
    owner,
    taskId,
    base,
    pageUrl,
    openDesktop,
    pages,
    openPhone,
    pairOffer,
    /** Starts the tunnel to the host and the phone's page, whose certificate is the `cert` file in `base`. */
    serve: () => (served ??= servePhone()),
    log: () => log,
    cue: (word) => give(at('cues'), word),
    /** Lets time pass at once, for the service and both devices alike. */
    async skip(seconds) {
      skipped += seconds * 1000
      give(at('cues'), `skip:${seconds}`)
      for (const each of pages) await each.evaluate((value) => (sessionStorage.showcaseSkip = value), skipped)
    },
    /** What GitHub knows now, without waiting for the app's next look. */
    pulls: () => owner.invoke('forge.allPullRequestsPart', true, true, null),
    /** A thread of its own, outside the project. */
    async thread(title, message) {
      const { id } = await owner.invoke('tasks.create', { projectId: 'no-project', title, mode: 'current' })
      await owner.invoke('agent.start', id, message)
      await eventually(`${title} finishes`, async () => {
        const task = (await owner.invoke('tasks.list')).find((each) => each.id === id)
        return task.status === 'ready-for-review'
      })
    },
    /** Waits until a thread of the story is where the next picture needs it. */
    state: (title, wanted) =>
      eventually(`${title} is ${wanted}`, async () => {
        const task = (await owner.invoke('tasks.list')).find((each) => each.title === title)
        return (task?.lifecycle?.waiting?.on === 'person' ? 'asking' : task?.lifecycle?.state) === wanted
      }),
    /** The person's message. `hold` keeps Ramu from starting the threads until the cue `project:start`. */
    async send({ hold = false } = {}) {
      if (!hold) give(at('cues'), 'project:start')
      // In the project from the start, so its first threads don't add a line about them.
      const repositories = (await owner.invoke('projects.list')).filter(({ name }) => name in REPOSITORIES)
      const context = repositories.map(({ id }) => ({ kind: 'repository', id }))
      await owner.invoke('chats.setContext', taskId, context)
      return owner.invoke('agent.start', taskId, MESSAGE)
    },
    /** All three threads at work, without the seconds Ramu leaves between starts. */
    started: () =>
      eventually('the three threads start', async () => {
        const threads = (await owner.invoke('tasks.list')).filter((task) => task.id !== taskId)
        for (const thread of threads)
          if (thread.lifecycle?.state === 'queued') await owner.invoke('threads.startNow', thread.id)
        return threads.length >= 3 && threads.every((thread) => thread.lifecycle?.state !== 'queued') && threads
      }),
  }
}
