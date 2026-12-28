/* global document, Image, OffscreenCanvas */
// Puts the pictures of capture.mjs, the scroll scene's screens and the film where the site, link previews, the README and Flathub
// show them:
//
//   node scripts/showcase/publish.mjs [folder]
//
// The folder is the one capture.mjs wrote to, with the screens of scene-shots.mjs in its scene folder and the film of
// film.mjs in its film folder.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { format } from 'prettier'

const root = resolve(import.meta.dirname, '../..')
const from = resolve(process.argv[2] ?? 'output/showcase')
const MEDIA = 'apps/site/public/media'
const media = join(root, MEDIA)
mkdirSync(join(media, 'scene'), { recursive: true })

const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  const inline = (file) => `data:image/png;base64,${readFileSync(join(from, file)).toString('base64')}`
  /** A picture as WebP. `cut` is a part of it: left, top, width and height as shares of the whole. */
  const webp = async (picture, to, width, cut = [0, 0, 1, 1]) => {
    const data = await page.evaluate(
      async ({ picture, width, cut: [left, top, wide, high] }) => {
        const image = new Image()
        image.src = picture
        await image.decode()
        const [w, h] = [image.naturalWidth, image.naturalHeight]
        const canvas = new OffscreenCanvas(width, Math.round(((h * high) / (w * wide)) * width))
        const context = canvas.getContext('2d')
        context.imageSmoothingQuality = 'high'
        context.drawImage(image, w * left, h * top, w * wide, h * high, 0, 0, canvas.width, canvas.height)
        const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.86 })
        return btoa(Array.from(new Uint8Array(await blob.arrayBuffer()), (byte) => String.fromCharCode(byte)).join(''))
      },
      { picture, width, cut },
    )
    writeFileSync(join(root, to), Buffer.from(data, 'base64'))
  }
  for (const name of ['phone-answer', 'phone-project', 'phone-pull-request', 'phone-artifact'])
    for (const look of ['dark', 'light'])
      await webp(inline(`${name}-${look}.png`), `${MEDIA}/${name}-${look}.webp`, 804)
  // The scroll scene: whole screens, and the pieces of them that move by themselves.
  const { size, pieces } = JSON.parse(readFileSync(join(from, 'scene/pieces.json'), 'utf8'))
  const SCREENS = {
    desktop: ['message', 'started', 'asks', 'done'],
    phone: ['message', 'started', 'asks', 'question', 'chosen', 'done', 'pull'],
  }
  for (const look of ['dark', 'light'])
    for (const kind of ['desktop', 'phone']) {
      const [width, height] = size[kind]
      for (const name of SCREENS[kind]) {
        const picture = inline(`scene/${kind}-${name}-${look}.png`)
        await webp(picture, `${MEDIA}/scene/${kind}-${name}-${look}.webp`, kind === 'phone' ? 804 : 1740)
        for (const [index, [x, y, w, h]] of pieces[kind][name].entries()) {
          const cut = [x / width, y / height, w / width, h / height]
          await webp(
            picture,
            `${MEDIA}/scene/${kind}-${name}-${index + 1}-${look}.webp`,
            Math.round(w * (kind === 'phone' ? 3 : 2)),
            cut,
          )
        }
      }
    }
  writeFileSync(
    join(root, 'apps/site/src/lib/scene.json'),
    await format(JSON.stringify({ size, pieces }), { parser: 'json', printWidth: 120 }),
  )
  await webp(inline('film/wide-poster.png'), `${MEDIA}/film.webp`, 1920)
  await webp(inline('film/tall-poster.png'), `${MEDIA}/film-tall.webp`, 1080)

  /** A page of its own, drawn to a PNG with a clear background. */
  const draw = async (width, height, scale, open) => {
    const sheet = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale })
    await open(sheet)
    await sheet.evaluate(() =>
      Promise.all([document.fonts.ready, ...Array.from(document.images, (image) => image.decode())]),
    )
    const picture = await sheet.screenshot({ omitBackground: true })
    await sheet.close()
    return picture
  }
  const link = join(root, 'apps/site/scripts/og.html')
  writeFileSync(
    join(root, 'apps/site/public/og.png'),
    await draw(1200, 630, 1, (sheet) => sheet.goto(pathToFileURL(link).href)),
  )
  for (const look of ['dark', 'light']) {
    const ring = look === 'dark' ? '#3a3a42' : '#cfccd8'
    const both = await draw(1200, 716, 2, (sheet) =>
      sheet.setContent(`<style>
        * { margin: 0; box-sizing: border-box } img { position: absolute; display: block }
        .desktop { top: 8px; left: 8px; width: 1050px; border-radius: 10px; box-shadow: 0 0 0 1px ${ring} }
        .phone { right: 8px; bottom: 8px; width: 282px; border: 7px solid ${ring}; border-radius: 42px }
      </style><img class="desktop" src="${inline(`desktop-project-${look}.png`)}" />
      <img class="phone" src="${inline(`phone-project-${look}.png`)}" />`),
    )
    await webp(`data:image/png;base64,${both.toString('base64')}`, `assets/readme-${look}.webp`, 2400)
  }
  // Flathub's picture of the app.
  writeFileSync(
    join(root, 'packaging/flatpak/screenshots/main.png'),
    await draw(1600, 1000, 1, (sheet) =>
      sheet.setContent(
        `<style>* { margin: 0 } img { display: block; width: 100% }</style><img src="${inline('desktop-project-dark.png')}" />`,
      ),
    ),
  )
} finally {
  await browser.close()
}
const lock = join(root, 'apps/site/film.json')
const film = JSON.parse(readFileSync(lock, 'utf8'))
for (const name of Object.keys(film.files)) {
  const file = readFileSync(join(from, 'film', name))
  writeFileSync(join(media, name), file)
  film.files[name] = createHash('sha256').update(file).digest('hex')
}
writeFileSync(lock, `${JSON.stringify(film, null, 2)}\n`)
