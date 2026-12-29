import { tmpdir } from 'node:os'
import { expect, it } from 'vitest'
import { runApart } from '../src/runApart'

const node = (code: string, options?: Parameters<typeof runApart>[2]) =>
  runApart(process.execPath, ['-e', code], options)

it('gives a command’s output, in its folder and with its environment', async () => {
  const done = await node(
    'process.stdout.write(process.env.WORD + process.cwd().length); process.stderr.write("note")',
    {
      cwd: tmpdir(),
      env: { ...process.env, WORD: 'é' },
    },
  )
  expect(done.stdout).toMatch(/^é\d+$/)
  expect(done.stderr).toBe('note')
})

it('fails as execFile does: exit status, output so far, a missing program, a limit', async () => {
  await expect(node('console.log("a"); console.error("b"); process.exit(3)')).rejects.toMatchObject({
    code: 3,
    stdout: 'a\n',
    stderr: 'b\n',
    killed: false,
  })
  await expect(runApart('/nowhere/program', [])).rejects.toMatchObject({ code: 'ENOENT' })
  await expect(node('setInterval(() => {}, 1000)', { timeout: 200 })).rejects.toMatchObject({ killed: true })
  await expect(node('process.stdout.write("x".repeat(5000))', { maxBuffer: 1000 })).rejects.toMatchObject({
    code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER',
  })
})
