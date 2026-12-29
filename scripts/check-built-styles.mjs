// The CSS minifier can fold `animation-timeline` into the `animation` shorthand, which Chromium rejects as a whole: the
// animation, and every fade that follows a scroll, is then silently missing from the built app while the source and the
// dev server look right. This reads the built styles and fails on that, and on `:has()` rules that make every added
// element restyle the whole window. Run after `pnpm build`.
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

/** An attribute, or a tag a window has hundreds of; a rule for a rare one, such as an `h3`, costs nothing worth a check. */
const UNNAMED = /^(?:\*|\[|:(?:is|where)\(\[|(?:a|button|div|p|path|span|svg)(?![\w.-]))/

/** `text` cut at each top-level character `at` accepts, outside brackets, strings and escapes. */
function cut(text, at) {
  const parts = ['']
  let depth = 0
  let quote = ''
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]
    if (char === '\\') {
      parts[parts.length - 1] += char + (text[++i] ?? '')
      continue
    }
    if (quote) quote = char === quote ? '' : quote
    else if (char === '"' || char === "'") quote = char
    else if ('(['.includes(char)) depth += 1
    else if (')]'.includes(char)) depth -= 1
    else if (!depth && at(char)) {
      parts.push('')
      continue
    }
    parts[parts.length - 1] += char
  }
  return parts.map((part) => part.trim()).filter(Boolean)
}

/**
 * Selectors that go on past a compound with `:has()` into a part named only by an attribute or a common tag, such as
 * `.row:has(:focus-visible) > button`. Chromium looks for the parts of all such rules together, from the page's root
 * down, whenever any element is added or removed: with 4,000 elements each took 11 ms. Named by a class of its own the
 * part costs nothing, and so does a variable that the compound sets and the part reads.
 */
export function hasReachingWide(css) {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const wide = new Set()
  for (const [, list] of plain.matchAll(/([^{}]+)\{/g)) {
    if (!list.includes(':has(') || list.trim().startsWith('@')) continue
    for (const selector of cut(list.slice(list.lastIndexOf(';') + 1), (char) => char === ',')) {
      const compounds = cut(selector, (char) => /[\s>+~]/.test(char))
      const from = compounds.findIndex((compound) => compound.replace(/\\./g, '').includes(':has('))
      if (from < 0 || from === compounds.length - 1) continue
      const part = compounds.at(-1).replace(/\\./g, '_')
      // A neighbour is found without looking inside anything.
      const beside = /[+~]\s*$/.test(selector.slice(0, selector.lastIndexOf(compounds.at(-1))))
      if (!beside && UNNAMED.test(part)) wide.add(selector)
    }
  }
  return [...wide]
}

/** A class, an id, an attribute, or a tag a window has few of. */
const NAMED = /[.#[]|^(?!(?:a|button|div|p|path|span|svg)(?![\w-]))[a-z]/

/**
 * Selectors that ask `:has()` of an element before saying which one, such as `.turn > :has(+ p)` or `div:has(> a)`.
 * Chromium reads each compound from its left, so it asks every element it tries, up to the page's root, and from then
 * on restyles those with every element added inside them. With the name first (`:is(.turn > *):has(+ p)`) it asks only
 * the ones that are meant.
 */
export function hasAskedOfAnything(css) {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const found = new Set()
  for (const [, list] of plain.matchAll(/([^{}]+)\{/g)) {
    if (!list.includes(':has(') || list.trim().startsWith('@')) continue
    for (const selector of cut(list.slice(list.lastIndexOf(';') + 1), (char) => char === ',')) {
      const text = selector.replace(/\\./g, '_')
      for (const { index } of text.matchAll(/:has\(/g)) if (!NAMED.test(namedBefore(text, index))) found.add(selector)
    }
  }
  return [...found]
}

/** What names the element `:has()` is asked of at `end`: its own compound, out through a `:not(` or `:is(` around it. */
function namedBefore(text, end) {
  let depth = 0
  let named = ''
  // The other choices of a list, as in `:not(.a, :has(p))`, name nothing.
  let choice = false
  for (let at = end - 1; at >= 0; at -= 1) {
    const char = text[at]
    if (')]'.includes(char)) depth += 1
    else if ('(['.includes(char)) {
      // Inside another `:has()` the elements asked are those of that one, which was looked at by itself.
      if (!depth && text.slice(0, at).endsWith(':has')) return '.'
      if (!depth) choice = false
      depth = Math.max(0, depth - 1)
    } else if (!depth && char === ',') choice = true
    else if (!depth && !choice && /[\s>+~]/.test(char)) break
    if (!choice) named = char + named
  }
  return named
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
  const wide = hasReachingWide(all)
  if (wide.length) {
    console.error(wide.join('\n'))
    console.error(
      'These rules make Chromium restyle the whole window whenever an element is added. Have the element with :has() set a variable that the part reads, or give the part a class; see the toast in apps/web/src/styles.css.',
    )
    process.exitCode = 1
  }
  const anything = hasAskedOfAnything(all)
  if (anything.length) {
    console.error(anything.join('\n'))
    console.error(
      'These rules ask :has() of every element before naming one, so each element added restyles all around it. Put the class or attribute first; see `.message-actions` in apps/web/src/chat.css.',
    )
    process.exitCode = 1
  }
  if (problems.length) {
    console.error(problems.join('\n'))
    console.error(
      'Scroll fades will not show in the built app; see cssTarget in apps/desktop/electron.vite.config.ts and apps/web/src/motion.css.',
    )
    process.exitCode = 1
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
