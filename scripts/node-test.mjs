// Runs a `node --test …` command with as many test files at once as the host has room for now, at most `max`
// (`--max=4`, the default). The command follows as it would be typed: `node scripts/node-test.mjs node --test a.test.mjs`.
import { spawn } from 'node:child_process'
import { testWorkers } from './test-workers.mjs'

let args = process.argv.slice(2)
let max = 4
const limit = /^--max=(\d+)$/.exec(args[0] ?? '')
if (limit) {
  max = Number(limit[1])
  args = args.slice(1)
}
if (args[0] === 'node') args = args.slice(1)
const at = args.indexOf('--test')
if (at < 0) {
  console.error('Usage: node scripts/node-test.mjs [--max=N] node --test [flags] files…')
  process.exit(2)
}
const concurrency = `--test-concurrency=${Math.min(max, testWorkers())}`
const child = spawn(process.execPath, [...args.slice(0, at + 1), concurrency, ...args.slice(at + 1)], {
  stdio: 'inherit',
})
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
child.on('exit', (code, signal) => (signal ? process.kill(process.pid, signal) : process.exit(code ?? 1)))
