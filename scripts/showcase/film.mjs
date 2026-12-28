/* global seek */
// Makes the film of the desktop and the phone from the real apps' own screens (film-shots.mjs, film-story.mjs):
//
//   node scripts/showcase/film.mjs [folder] [--shapes wide,tall] [--fps 60] [--keep-shots] [--keep-picture] [--stills 2,13.4]
//
// Needs the same builds as capture.mjs, and ffmpeg with x264 and SVT-AV1. See docs/contributing/pictures.md.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { extname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright-core'
import { makeSound, SONG_NAMES } from './film-sound.mjs'
import { LENGTH, LOOP, MUSIC, POSTERS, SHAPES } from './film-story.mjs'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    shapes: { type: 'string', default: 'wide,tall' },
    fps: { type: 'string', default: '60' },
    stills: { type: 'string' },
    'keep-shots': { type: 'boolean', default: false },
    'keep-picture': { type: 'boolean', default: false },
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

/** Each song with the effects, at the loudness phones, browsers and social media expect: -16 LUFS and no peak over -1 dB. */
const sounds = {}
if (!values.stills)
  for (const song of SONG_NAMES) {
    const raw = join(out, `raw-${song}.wav`)
    makeSound(song, raw)
    const heard = spawnSync('ffmpeg', ['-nostats', '-i', raw, '-af', 'ebur128', '-f', 'null', '-'], {
      encoding: 'utf8',
    })
    const loudness = Number(/I:\s+(-[\d.]+) LUFS\s+Threshold/.exec(heard.stderr)[1])
    // Peaks between two samples count too, so the limiter works at four times the rate.
    const level = `volume=${(-16 - loudness).toFixed(2)}dB,aresample=192000,alimiter=limit=0.84:level=false`
    sounds[song] = join(out, `ramu-sound-${song}.wav`)
    await ffmpeg(['-i', raw, '-af', `${level},aresample=48000`, '-c:a', 'pcm_s24le', sounds[song]]).ended
    rmSync(raw)
  }
const withSound = (song, rate) => ['-i', sounds[song], '-map', '0:v', '-map', '1:a', '-c:a', 'aac', '-b:a', rate]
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
      const picture = join(out, `picture-${name}.mp4`)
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
      if (!values['keep-picture'] || !existsSync(picture)) {
        const second = await open()
        await Promise.all([record(page, parts[0]), record(second, parts[1])])
        await second.close()
        const joined = join(out, `parts-${name}.txt`)
        writeFileSync(joined, parts.map(({ file }) => `file '${file}'\n`).join(''))
        await ffmpeg(['-f', 'concat', '-safe', '0', '-i', joined, '-c', 'copy', '-movflags', '+faststart', picture])
          .ended
        for (const file of [joined, ...parts.map((part) => part.file)]) rmSync(file)
      }
      for (const song of SONG_NAMES)
        await ffmpeg([
          ...['-i', picture, ...withSound(song, '256k'), '-c:v', 'copy', '-movflags', '+faststart'],
          join(out, `ramu-${name}-${song}.mp4`),
        ]).ended
      // The site's own files: a size that stays sharp on its page. The tall one is for phones, where fewer and smaller
      // frames and an even bitrate leave the video chip room; film.ts there names the same sizes and codecs.
      const phone = name === 'tall'
      const size = phone ? 'fps=30,scale=720:-2:flags=lanczos' : 'scale=1920:-2:flags=lanczos'
      const small = ['-i', picture, ...withSound(MUSIC, '128k'), '-vf', size]
      const end = [...color, '-movflags', '+faststart']
      const h264 = phone
        ? ['-preset', 'slower', '-crf', '22', '-maxrate', '2000k', '-bufsize', '2000k', '-level', '3.1', '-g', '60']
        : ['-preset', 'slow', '-crf', '24', '-level', '4.2', '-refs', '4']
      const av1 = phone ? ['-preset', '5', '-crf', '34'] : ['-preset', '6', '-crf', '40']
      const file = join(out, phone ? 'film-tall' : 'film')
      await Promise.all([
        ffmpeg([...small, '-c:v', 'libx264', ...h264, ...end, `${file}.mp4`]).ended,
        ffmpeg([...small, '-c:v', 'libsvtav1', ...av1, ...end, `${file}.av1.mp4`]).ended,
      ])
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
          picture,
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
for (const file of readdirSync(out).filter((each) => /\.(mp4|png|gif|wav)$/.test(each)))
  console.log(`${file} ${(statSync(join(out, file)).size / 1e6).toFixed(2)} MB`)
