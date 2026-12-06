#!/usr/bin/env node
// `ramu` (also `ramu-server`). The commands live in ./cli, one file each; the desktop app bundles this same entry.
// Help is colored only on a terminal. The command library reads NO_COLOR once, when it loads, so it is set only for that
// moment: terminals and agents the server starts inherit this environment.
import process from 'node:process'

const plain = !process.stdout.isTTY && process.env.NO_COLOR === undefined
if (plain) process.env.NO_COLOR = '1'
const { main } = await import('./cli/main')
if (plain) delete process.env.NO_COLOR
await main(process.argv.slice(2))
