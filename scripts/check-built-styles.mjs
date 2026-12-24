// The CSS minifier can fold `animation-timeline` into the `animation` shorthand, which Chromium rejects as a whole: the
// animation, and every fade that follows a scroll, is then silently missing from the built app while the source and the
// dev server look right. This reads the built styles and fails on that. Run after `pnpm build`.
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const STYLES = 'apps/desktop/out/renderer/assets'
/** The utilities the app's scrollers use; each must keep a timeline of its own. */
const FADES = ['scroll-fade-x', 'scroll-fade-y', 'scroll-fade-b']
const KEYFRAMES = ['t', 'b', 's', 'e'].map((side) => `scroll-fade-reveal-${side}`)

/** `animation` shorthands that carry a scroll, view or named timeline. */
export function foldedTimelines(css) {
  return [...css.matchAll(/(?<![\w-])(?:-webkit-)?animation\s*:([^;}]*)/g)]
    .filter(([, value]) => /(?:^|[\s,])(?:(?:scroll|view)\(|--[\w-])/.test(value.replace(/var\([^)]*\)/g, '')))
    .map(([declaration]) => declaration.trim())
}

/** The fades among `names` whose rule no longer names a scroll timeline by itself. */
export function fadesWithoutTimeline(css, names) {
  return names.filter(
    (name) =>
      ![...css.matchAll(new RegExp(String.raw`\.${name}\s*\{([^{}]*)\}`, 'g'))].some(([, body]) =>
        /(?:^|;)\s*animation-timeline\s*:\s*scroll\(/.test(body),
      ),
  )
}

/** The keyframes among `names` whose last definition, the one that applies, is not the app's own long run (motion.css). */
export function replacedKeyframes(css, names) {
  return names.filter((name) => {
    const last = css.lastIndexOf(`@keyframes ${name}{`)
    return last < 0 || !/(?<!\d)(?:0?\.012|99\.988)%/.test(css.slice(last, css.indexOf('}}', last)))
  })
}

function main() {
  const folder = join(root, STYLES)
  const files = readdirSync(folder).filter((name) => name.endsWith('.css'))
  if (!files.length) throw new Error(`Nothing to check in ${STYLES}. Run pnpm build first.`)
  const sheets = files.map((name) => [join(folder, name), readFileSync(join(folder, name), 'utf8')])
  const problems = sheets.flatMap(([path, css]) =>
    foldedTimelines(css).map((declaration) => `${relative(root, path)}: ${declaration.slice(0, 160)}`),
  )
  const all = sheets.map(([, css]) => css).join('\n')
  const lost = fadesWithoutTimeline(all, FADES)
  problems.push(...lost.map((name) => `.${name} has no animation-timeline in the built styles`))
  problems.push(...replacedKeyframes(all, KEYFRAMES).map((name) => `@keyframes ${name} is not the one in motion.css`))
  if (problems.length) {
    console.error(problems.join('\n'))
    console.error(
      'Scroll fades will not show in the built app; see cssTarget in apps/desktop/electron.vite.config.ts and apps/web/src/motion.css.',
    )
    process.exitCode = 1
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
