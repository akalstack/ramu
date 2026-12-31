/* global document */
// Makes the store pages' pictures from phone and tablet pictures, each screen under a short caption, in English and
// Indonesian. The pictures are those of device.mjs for the App Store and of capture.mjs for Google Play:
//
//   node scripts/showcase/store.mjs [folder]
//
// Apple takes the 6.9-inch iPhone and the 13-inch iPad and scales them for the rest; Google Play takes 9:16 and a
// feature graphic without a device in it. They are written to a folder for each language in the folder's store folder,
// named as the stores name the language, and nothing is uploaded.
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright-core'

const from = resolve(process.argv[2] ?? 'output/showcase')
const SCREENS = ['project', 'answer', 'pull-request', 'artifact', 'started', 'done']
/** What each language says over the screens, in their order, and on the feature graphic. */
const WORDS = {
  'en-US': {
    captions: [
      'One message,<br />many threads',
      'Answer<br />with a tap',
      'Review<br />and merge',
      'Open what your<br />agents made',
      'Follow the work<br />as it happens',
      'Come back<br />to finished work',
    ],
    graphic: 'Tell Ramu.<br />Your agents<br />take it from there.',
  },
  id: {
    captions: [
      'Satu pesan,<br />banyak thread',
      'Jawab dengan<br />satu ketukan',
      'Tinjau<br />dan merge',
      'Buka hasil<br />kerja agenmu',
      'Pantau kerja<br />secara langsung',
      'Kembali saat<br />sudah selesai',
    ],
    graphic: 'Bilang ke Ramu.<br />Agenmu yang<br />mengerjakannya.',
  },
}
/** Each set: its size, the pictures it is made from, and the device's width and corner in the same pixels. */
const SETS = [
  { name: 'app-store-iphone', width: 1320, height: 2868, source: 'phone', device: 1090, corner: 150, text: 146 },
  { name: 'app-store-ipad', width: 2064, height: 2752, source: 'tablet', device: 1640, corner: 76, text: 168 },
  { name: 'google-play-phone', width: 1080, height: 1920, source: 'phone', device: 800, corner: 104, text: 104 },
]
const font = readFileSync(
  join(
    import.meta.dirname,
    '../../node_modules/@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2',
  ),
).toString('base64')
const BASE = `<style>
  @font-face { font-family: Jakarta; src: url(data:font/woff2;base64,${font}); font-weight: 200 800 }
  * { margin: 0; box-sizing: border-box }
  body { position: relative; height: 100vh; overflow: hidden; background: #16132a; color: #fff; font-family: Jakarta }
  h1 { font-weight: 750; letter-spacing: -0.03em; word-spacing: 0.06em; line-height: 1.04; text-align: center }
</style>`

const browser = await chromium.launch()
try {
  const draw = async (file, width, height, html) => {
    const page = await browser.newPage({ viewport: { width, height } })
    await page.setContent(BASE + html)
    await page.evaluate(() =>
      Promise.all([document.fonts.ready, ...Array.from(document.images, (image) => image.decode())]),
    )
    mkdirSync(join(from, 'store', file, '..'), { recursive: true })
    await page.screenshot({ path: join(from, 'store', file) })
    await page.close()
    console.log(`${file} ${width} × ${height}`)
  }
  for (const [language, { captions, graphic }] of Object.entries(WORDS)) {
    for (const { name, width, height, source, device, corner, text } of SETS)
      for (const [index, screen] of SCREENS.entries()) {
        const picture = join(from, `${source}-${screen}-dark.png`)
        if (!existsSync(picture)) {
          console.log(`${name}: no ${source}-${screen} yet`)
          continue
        }
        await draw(
          `${language}/${name}/${index + 1}-${screen}.png`,
          width,
          height,
          `<h1 style="padding-top: ${Math.round(text * 0.95)}px; font-size: ${text}px">${captions[index]}</h1>
        <img style="display: block; width: ${device}px; margin: ${Math.round(text * 0.8)}px auto 0;
          border: ${Math.round(device / 38)}px solid #34343c; border-radius: ${corner}px"
          src="data:image/png;base64,${readFileSync(picture).toString('base64')}" />`,
        )
      }
    await draw(
      `${language}/google-play-feature-graphic.png`,
      1024,
      500,
      `<svg viewBox="0 0 650 900" style="position: absolute; top: 60px; right: 70px; width: 330px">
      <g fill="none" stroke="#5b48d0" stroke-width="96" stroke-linecap="round">
        <path d="M70 1500V420C70 190 220 70 440 70" /><path d="M214 1500V452C214 304 300 214 440 214" />
        <path d="M358 1500V470C358 402 388 358 440 358" />
      </g>
      <circle cx="576" cy="70" r="54" fill="#62e394" /><circle cx="576" cy="214" r="54" fill="#62e394" />
      <circle cx="576" cy="358" r="54" fill="#cbc4ff" />
    </svg>
    <h1 style="position: absolute; top: 150px; left: 70px; font-size: 62px; text-align: left">${graphic}</h1>`,
    )
  }
} finally {
  await browser.close()
}
