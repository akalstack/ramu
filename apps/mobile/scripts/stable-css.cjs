// Loaded into every process of the browser build. Lightning CSS lists a stylesheet's class names in a different order
// each time, which would change the built files and their hashes from one build of the same commit to the next.
const { dirname } = require('node:path')

const expo = dirname(require.resolve('expo/package.json'))
const metroConfig = dirname(require.resolve('@expo/metro-config/package.json', { paths: [expo] }))
const css = require(require.resolve('lightningcss', { paths: [metroConfig] }))
const { transform } = css
css.transform = (options) => {
  const result = transform(options)
  const names = result.exports && Object.entries(result.exports).sort(([a], [b]) => (a < b ? -1 : 1))
  return names ? { ...result, exports: Object.fromEntries(names) } : result
}
