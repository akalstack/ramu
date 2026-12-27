/* global document, Image, OffscreenCanvas */
// Puts the pictures of capture.mjs, the demo's screens and the film where the site, link previews, the README and Flathub
// show them:
//
//   node scripts/showcase/publish.mjs [folder]
//
// The folder is the one capture.mjs wrote to, with the screens of demo-shots.mjs in its demo folder and the film of
// film.mjs in its film folder.
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'

const root = resolve(import.meta.dirname, '../..')
const from = resolve(process.argv[2] ?? 'output/showcase')
const MEDIA = 'apps/site/public/media'
const media = join(root, MEDIA)
mkdirSync(join(media, 'demo'), { recursive: true })

const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  const inline = (file) => `data:image/png;base64,${readFileSync(join(from, file)).toString('base64')}`
  const webp = async (picture, to, width) => {
    const data = await page.evaluate(
      async ({ picture, width }) => {
        const image = new Image()
        image.src = picture
        await image.decode()
        const canvas = new OffscreenCanvas(width, Math.round((image.naturalHeight / image.naturalWidth) * width))
        const context = canvas.getContext('2d')
        context.imageSmoothingQuality = 'high'
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.86 })
        return btoa(Array.from(new Uint8Array(await blob.arrayBuffer()), (byte) => String.fromCharCode(byte)).join(''))
      },
      { picture, width },
    )
    writeFileSync(join(root, to), Buffer.from(data, 'base64'))
  }
  for (const name of ['phone-answer', 'phone-project', 'phone-pull-request', 'phone-artifact'])
    for (const look of ['dark', 'light'])
      await webp(inline(`${name}-${look}.png`), `${MEDIA}/${name}-${look}.webp`, 804)
  for (const file of readdirSync(join(from, 'demo')).filter((name) => /^(desktop|phone)-.+\.png$/.test(name)))
    await webp(
      inline(`demo/${file}`),
      `${MEDIA}/demo/${file.replace('.png', '.webp')}`,
      file.startsWith('phone') ? 804 : 2320,
    )
  copyFileSync(join(from, 'demo/spots.json'), join(root, 'apps/site/src/lib/demo-spots.json'))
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
