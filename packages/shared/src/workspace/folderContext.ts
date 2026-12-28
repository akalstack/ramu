const PREFIX = 'folder:'

/** 53 bits of a path, enough to tell apart the few folders one project holds. Case counts, as it does on Linux. */
function pathHash(path: string): string {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < path.length; i++) {
    const code = path.charCodeAt(i)
    a = Math.imul(a ^ code, 2654435761)
    b = Math.imul(b ^ code, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

/**
 * What file views and terminals call a plain folder in a project's Context, as `project:<id>` names a repository. It
 * names the project too: the host opens it only while that project's Context holds the folder.
 */
export const folderCtx = (chatId: string, path: string) => `${PREFIX}${chatId}:${pathHash(path)}`
export const isFolderCtx = (ctx: string) => ctx.startsWith(PREFIX)
/** The project a folder's context belongs to. */
export const folderCtxChat = (ctx: string) => ctx.slice(PREFIX.length, ctx.lastIndexOf(':'))
