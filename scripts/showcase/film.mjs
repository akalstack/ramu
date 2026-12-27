/* global seek */
// Makes the film of the desktop and the phone from the real apps' own screens (film-shots.mjs, film-story.mjs):
//
//   node scripts/showcase/film.mjs [folder] [--shapes wide,tall] [--fps 60] [--keep-shots] [--stills 2,13.4]
//
// Needs the same builds as capture.mjs, and ffmpeg with x264 and SVT-AV1. See docs/contributing/pictures.md.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { extname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright-core'
import { LENGTH, LOOP, POSTERS, SHAPES } from './film-story.mjs'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    shapes: { type: 'string', default: 'wide,tall' },
    fps: { type: 'string', default: '60' },
    stills: { type: 'string' },
    'keep-shots': { type: 'boolean', default: false },
  },
})
const root = resolve(import.meta.dirname, '../..')
const out = resolve(positionals[0] ?? 'output/showcase/film')
const shots = join(out, 'shots')
const fps = Number(values.fps)
mkdirSync(out, { recursive: true })

if (!values['keep-shots'] || !existsSync(join(shots, 'film.json'))) {
  const { takeShots } = await import('./film-shots.mjs')
  await takeShots(shots)
}

const TYPES = { '.html': 'text/html', '.mjs': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg' }
const server = createServer((request, response) => {
  const { pathname } = new URL(request.url, 'http://localhost')
  const file = pathname.startsWith('/shots/')
    ? join(shots, pathname.slice(7))
    : pathname.startsWith('/node_modules/')
      ? join(root, pathname)
      : join(import.meta.dirname, pathname)
  if (!statSync(file, { throwIfNoEntry: false })?.isFile()) return response.writeHead(404).end()
  response.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'font/woff2' }).end(readFileSync(file))
}).listen(0, '127.0.0.1')
await once(server, 'listening')

const ffmpeg = (args) => {
  const child = spawn('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: ['pipe', 'inherit', 'inherit'] })
  const ended = once(child, 'exit').then(([code]) => {
    if (code) throw new Error(`ffmpeg ended with ${code}`)
  })
  return { input: child.stdin, ended }
}
const browser = await chromium.launch()
try {
  for (const name of values.shapes.split(',')) {
    const { width, height, scale } = SHAPES[name]
    const open = async () => {
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale })
      page.on('pageerror', (error) => console.error(error))
      await page.goto(`http://127.0.0.1:${server.address().port}/film.html?shape=${name}`)
      await page.waitForFunction(() => globalThis.ready, null, { timeout: 60_000 })
      return page
    }
    const page = await open()

    for (const time of (values.stills ?? String(POSTERS[name])).split(',')) {
      await page.evaluate((at) => seek(at), Number(time))
      writeFileSync(join(out, values.stills ? `${name}-${time}.png` : `${name}-poster.png`), await page.screenshot())
    }
    if (!values.stills) {
      const master = join(out, `ramu-${name}-master.mp4`)
      const color = ['-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709']
      const total = Math.round(LENGTH * fps)
      // Each page draws its own stretch of the film; more of them would mostly wait for memory.
      const parts = [0, 1].map((part) => ({
        file: join(out, `part-${name}-${part}.mp4`),
        from: Math.round((total * part) / 2),
        until: Math.round((total * (part + 1)) / 2),
      }))
      const record = async (page, { file, from, until }) => {
        const { input, ended } = ffmpeg([
          ...['-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(fps), '-i', '-'],
          ...['-vf', 'scale=out_color_matrix=bt709:out_range=tv', '-c:v', 'libx264', '-preset', 'medium', '-crf', '14'],
          ...[...color, file],
        ])
        let last = ''
        let frame
        for (let index = from; index < until; index++) {
          const key = await page.evaluate((at) => seek(at), index / fps)
          if (key !== last) frame = await page.screenshot({ type: 'jpeg', quality: 96 })
          last = key
          if (!input.write(frame)) await once(input, 'drain')
          if (index % (fps * 5) === 0) console.log(`${name} at ${index / fps} s`)
        }
        input.end()
        await ended
      }
      const second = await open()
      await Promise.all([record(page, parts[0]), record(second, parts[1])])
      await second.close()
      const joined = join(out, `parts-${name}.txt`)
      writeFileSync(joined, parts.map(({ file }) => `file '${file}'\n`).join(''))
      await ffmpeg(['-f', 'concat', '-safe', '0', '-i', joined, '-c', 'copy', '-movflags', '+faststart', master]).ended
      for (const file of [joined, ...parts.map((part) => part.file)]) rmSync(file)
      // The site's own files: half the frames and a size that stays sharp on its page.
      const small = ['-an', '-vf', `scale=${name === 'wide' ? 1920 : 1080}:-2:flags=lanczos,fps=30`]
      const file = join(out, name === 'wide' ? 'film' : `film-${name}`)
      const h264 = ['-c:v', 'libx264', '-preset', 'slow', '-crf', '24', ...color, '-movflags', '+faststart']
      const av1 = ['-c:v', 'libsvtav1', '-preset', '5', '-crf', '38', ...color, '-movflags', '+faststart']
      await ffmpeg(['-i', master, ...small, ...h264, `${file}.mp4`]).ended
      await ffmpeg(['-i', master, ...small, ...av1, `${file}.av1.mp4`]).ended
      // The question and its answer, which a README plays by itself.
      if (name === 'wide') {
        const palette = 'fps=12,scale=1000:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p]'
        const colors = `${palette};[b][p]paletteuse=dither=none:diff_mode=rectangle`
        await ffmpeg([
          '-ss',
          String(LOOP.from),
          '-t',
          String(LOOP.length),
          '-i',
          master,
          '-vf',
          colors,
          join(out, 'ramu-loop.gif'),
        ]).ended
      }
    }
    await page.close()
  }
} finally {
  await browser.close()
  server.close()
}
for (const file of readdirSync(out).filter((each) => /\.(mp4|png|gif)$/.test(each)))
  console.log(`${file} ${(statSync(join(out, file)).size / 1e6).toFixed(2)} MB`)
