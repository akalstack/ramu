// A tools server with the tools its arguments name, in place of the services the pictures list: they reach no network.
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const server = createRequire(join(resolve(import.meta.dirname, '../..'), 'apps/server/package.json'))
const load = (name) => import(pathToFileURL(server.resolve(name)).href)
const { McpServer } = await load('@modelcontextprotocol/sdk/server/mcp.js')
const { StdioServerTransport } = await load('@modelcontextprotocol/sdk/server/stdio.js')

const mcp = new McpServer({ name: 'showcase', version: '1' })
for (const name of process.argv.slice(2))
  mcp.registerTool(name, { description: name.replaceAll('_', ' '), annotations: { readOnlyHint: true } }, () => ({
    content: [],
  }))
await mcp.connect(new StdioServerTransport())
