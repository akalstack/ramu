const { readdirSync, rmSync } = require('node:fs')
const { join } = require('node:path')

// What node-gyp writes beside the programs it builds. Nothing reads it afterwards, and it names the build computer's folders.
const folders = new Set(['.deps', 'obj', 'obj.target'])
const files =
  /^(Makefile|config\.gypi|gyp-mac-tool)$|\.(Makefile|mk|vcxproj|filters|sln|pdb|iobj|ipdb|lib|exp|tlog|stamp|o|d)$/

/** Removes the build tool's own files from a packaged native module, keeping the programs, sources and licenses. */
function removeBuildLeftovers(root) {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const path = join(root, entry.name)
    if (entry.isDirectory()) {
      if (folders.has(entry.name)) rmSync(path, { recursive: true, force: true })
      else {
        removeBuildLeftovers(path)
        if (!readdirSync(path).length) rmSync(path, { recursive: true })
      }
    } else if (files.test(entry.name)) rmSync(path)
  }
}

module.exports = { removeBuildLeftovers }
