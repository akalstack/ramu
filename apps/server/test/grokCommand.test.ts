import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, DEFAULT_APP_PREFERENCES, type AgentEvent } from '@ramu/shared/types'
import type { AgentRunner, NativeGoalReport } from '../src/agent/agentRunner'
import { ResumeUnavailable } from '../src/agent/agentRunner'
import { grokBuildModels } from '../src/agent/catalog'
import { providerAdapter } from '../src/providers/adapters'
import { ProviderService } from '../src/providers/providers'
import {
  configureProviderAccounts,
  configureProviderBinaries,
  grokCommandLogin,
  providerEnvironment,
  setGrokCommand,
} from '../src/providers/providerBinaries'
import { DEFAULT_RUNNERS } from '../src/providers/runners'

/** Replays what the unified `grok agent stdio` 2.0.25 sent on macOS on 2026-12-24, signed in to a free account. */
const GROK = `#!/usr/bin/env node
const fs=require('node:fs');
if(process.argv[2]==='--version'){console.log('grok 2.0.25 [unified]');process.exit()}
const send=m=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...m})+'\\n');
const update=u=>send({method:'session/update',params:{sessionId:'s1',update:u}});
const goal=(status,extra)=>send({method:'_x.ai/session_notification',params:{sessionId:'s1',update:{sessionUpdate:'goal_updated',objective:'Ship it',status,tokens_used:162,elapsed_ms:1913,...extra}}});
const session={sessionId:'s1',modes:{currentModeId:'default',availableModes:[{id:'default',name:'Agent'},{id:'plan',name:'Plan'},{id:'ask',name:'Ask'}]},models:{currentModelId:'grok-4.7',availableModels:[{modelId:'grok-4.7',name:'Grok 4.7',_meta:{totalContextTokens:256000}}]},configOptions:[{id:'model',category:'model',type:'select',currentValue:'grok-4.7',options:[{value:'grok-4.7',name:'Grok 4.7'}]}]};
const tool=(name,rawInput,extra)=>({toolCallId:'t1',kind:'other',title:name,rawInput,_meta:{'x.ai/tool':{name,namespace:'grok_build'}},...extra});
let prompt;
const done=(stopReason='end_turn')=>send({id:prompt,result:{stopReason,_meta:{modelId:'grok-4.7',totalTokens:17001,usage:{inputTokens:33879,outputTokens:89,cachedReadTokens:5120,cacheCreationTokens:0}}}});
fs.appendFileSync(process.env.GROK_LOG,JSON.stringify({args:process.argv.slice(2),home:process.env.GROK_HOME})+'\\n');
require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
 fs.appendFileSync(process.env.GROK_LOG,line+'\\n');const m=JSON.parse(line);
 if(m.method==='initialize')send({id:m.id,result:{protocolVersion:1,agentCapabilities:{loadSession:true,promptCapabilities:{image:true},mcpCapabilities:{http:true,sse:true},sessionCapabilities:{list:{},resume:{},close:{}}},authMethods:[{id:'cached_token'},{id:'grok.com'}]}});
 else if(m.method==='session/resume'&&m.params.sessionId!=='s1')send({id:m.id,error:{code:-32603,message:'Path not found.',data:{code:'FS_NOT_FOUND'}}});
 else if(m.method==='session/new'||m.method==='session/resume')send({id:m.id,result:session});
 else if(m.method==='session/cancel')done('cancelled');
 else if(m.method==='session/prompt'){
  prompt=m.id;const text=m.params.prompt[0].text;
  if(text==='tool'){update({sessionUpdate:'tool_call',...tool('use_tool',{tool_name:'ramu__list_threads',tool_input:{limit:1}})});send({id:900,method:'session/request_permission',params:{sessionId:'s1',toolCall:tool('use_tool',{variant:'MCPTool',tool_name:'ramu__list_threads',tool_input:{limit:1}}),options:[{optionId:'allow-once',kind:'allow_once'},{optionId:'reject-once',kind:'reject_once'}]}});}
  else if(text==='shell')send({id:900,method:'session/request_permission',params:{sessionId:'s1',toolCall:tool('run_terminal_command',{variant:'Bash',command:'echo hi'},{kind:'execute'}),options:[{optionId:'allow-once',kind:'allow_once'},{optionId:'reject-once',kind:'reject_once'}]}});
  else if(text.startsWith('/goal Ship')){goal('active');goal(text.includes('stalls')?'no_progress_paused':'complete');done();}
  else if(text==='/goal long')goal('active',{objective:'long'});
  else done();
 }
 else if(m.method)send({id:m.id,result:{}});
 else if(m.id===900){update({sessionUpdate:'tool_call_update',...tool('use_tool',{tool_name:'ramu__list_threads',tool_input:{limit:1}}),status:'completed',rawOutput:{type:'MCP',output:{OkayOutput:'one thread'}}});done();}
});
`

let dir: string
let bin: string
let events: AgentEvent[]
let runner: AgentRunner | undefined
const until = async (condition: () => boolean) => {
  const started = Date.now()
  while (!condition()) {
    if (Date.now() - started > 5000) throw new Error('Timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}
const wire = () =>
  readFileSync(join(dir, 'wire'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
const signIn = (id: string) => {
  const home = join(dir, 'accounts', 'cursor', id, 'grok')
  mkdirSync(home, { recursive: true })
  writeFileSync(
    join(home, 'auth.json'),
    JSON.stringify({ 'cursor::session': { key: 'k', user_id: 'u1', email: null } }),
  )
}
const start = async (prompt: string, access: 'edits' | 'full' = 'full', resume: string | null = null) => {
  events = []
  runner = DEFAULT_RUNNERS.cursor!(
    { cwd: dir, additionalDirs: [], covers: [dir] },
    { ...DEFAULT_AGENT_SETTINGS, provider: 'cursor', model: 'grok-4.7', access, accountId: 'free' },
    (event) => events.push(event),
  )
  await runner.start(prompt, resume)
  return runner
}
const result = () => events.find((event) => event.kind === 'result')

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ramu-grok-'))
  bin = join(dir, 'grok')
  writeFileSync(bin, GROK)
  chmodSync(bin, 0o755)
  vi.stubEnv('RAMU_CURSOR_BIN', bin)
  vi.stubEnv('GROK_LOG', join(dir, 'wire'))
  configureProviderAccounts(join(dir, 'accounts'))
  configureProviderBinaries({ cursor: { binary: '', accounts: [{ id: 'free', name: 'Free' }] } })
  signIn('free')
  setGrokCommand('free', true)
})
afterEach(async () => {
  await runner?.stop()
  runner = undefined
  configureProviderBinaries({})
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, force: true })
})

it('connects a login through the command only when it was chosen and is signed in', async () => {
  expect(grokCommandLogin('free')).toBe(true)
  expect(grokCommandLogin('default')).toBe(false)
  const env = providerEnvironment('cursor', undefined, 'free')
  expect(await providerAdapter('cursor').signInState(bin, env)).toMatchObject({
    signedIn: true,
    method: 'grok-command',
    accountKey: 'u1',
  })
  // A sign-in that never finished, or a `grok logout`, leaves the login on the SDK.
  // `grok logout` leaves an empty file behind.
  writeFileSync(join(dir, 'accounts', 'cursor', 'free', 'grok', 'auth.json'), '{}')
  expect(grokCommandLogin('free')).toBe(false)
  signIn('free')
  setGrokCommand('free', false)
  expect(grokCommandLogin('free')).toBe(false)
})

it('signs in with the unified grok in the login’s own folder, and says when it is missing', () => {
  const service = new ProviderService(
    () => ({
      ...DEFAULT_APP_PREFERENCES,
      providerBinaries: { cursor: { binary: '', accountId: 'free', accounts: [{ id: 'free', name: 'Free' }] } },
    }),
    (_key, fallback) => fallback,
    () => {},
    () => {},
  )
  setGrokCommand('free', false)
  expect(service.loginCommand('cursor')).toBeNull()
  const command = service.loginCommand('cursor', undefined, true, 'grok-command')
  expect(command).toContain(`GROK_HOME='${join(dir, 'accounts', 'cursor', 'free', 'grok')}'`)
  expect(command).toMatch(/grok' login --device-auth$/)
  expect(grokCommandLogin('free')).toBe(true)

  writeFileSync(bin, '#!/bin/sh\necho "grok 1.0.116"\n')
  vi.stubEnv('PATH', '/usr/bin:/bin')
  vi.stubEnv('HOME', dir)
  expect(() => service.loginCommand('cursor', undefined, false, 'grok-command')).toThrow(
    'grok command is not installed',
  )
})

it('lists the command’s models for that login', async () => {
  expect(await grokBuildModels('free')).toMatchObject([{ provider: 'cursor', id: 'grok-4.7', isDefault: true }])
})

it('runs a thread on the login’s own sign-in and records its tokens and context', async () => {
  await start('hello')
  await until(() => !!result())
  expect(wire()[0]).toEqual({
    args: ['agent', '--no-leader', 'stdio'],
    home: join(dir, 'accounts', 'cursor', 'free', 'grok'),
  })
  expect(wire().some((m) => m.method === 'authenticate')).toBe(false)
  expect(wire().find((m) => m.method === 'session/new').params._meta).toEqual({ yoloMode: false })
  expect(result()).toMatchObject({
    isError: false,
    tokens: { input: 33879, output: 89, cacheRead: 5120, cacheWrite: 0 },
  })
  expect(events).toContainEqual({ kind: 'context', used: 17001, max: 256000 })
})

it('asks before a command, and shows which of Ramu’s tools a call is for', async () => {
  const asked = await start('shell', 'edits')
  await until(() => events.some((event) => event.kind === 'permission-request'))
  expect(events.find((event) => event.kind === 'permission-request')).toMatchObject({ approvalCommand: 'echo hi' })
  asked.replyPermission('900', false)
  await until(() => !!result())
  expect(wire().at(-1).result.outcome).toEqual({ outcome: 'selected', optionId: 'reject-once' })
  await asked.stop()

  await start('tool')
  await until(() => !!result())
  const call = events.find((event) => event.kind === 'tool-use')
  expect(call).toMatchObject({ name: 'mcp__ramu__list_threads' })
  expect(JSON.stringify(events.filter((event) => event.kind === 'tool-result').at(-1))).toContain('one thread')
})

it('resumes its own session, and hands over a session the SDK made', async () => {
  await start('hello', 'full', 's1')
  await until(() => !!result())
  expect(wire().some((m) => m.method === 'session/resume')).toBe(true)
  await runner!.stop()
  await expect(start('hello', 'full', 'agent-from-the-sdk')).rejects.toBeInstanceOf(ResumeUnavailable)
})

it('runs /goal in the command and reports what it said', async () => {
  const thread = await start('hello')
  await until(() => !!result())
  const reports: (NativeGoalReport | null)[] = []
  thread.goal!.onReport((report) => reports.push(report))
  await thread.goal!.set({ objective: 'Ship\nit', active: true, tokenBudget: 5000 })
  await until(() => reports.at(-1)?.status === 'complete')
  expect(wire().at(-1).params.prompt[0].text).toBe('/goal Ship it --budget 5000')
  expect(reports.at(-1)).toEqual({ objective: 'Ship it', status: 'complete', tokens: 162, seconds: 2 })

  await until(() => events.filter((event) => event.kind === 'result').length === 2)
  await thread.goal!.set({ objective: 'Ship what stalls', active: true, tokenBudget: null })
  await until(() => reports.at(-1)?.status === 'paused')

  // Clearing stops the turn, and tells the command too: it keeps a goal between turns.
  await until(() => events.filter((event) => event.kind === 'result').length === 3)
  await thread.goal!.set({ objective: 'long', active: true, tokenBudget: null })
  await thread.goal!.clear()
  expect(reports.at(-1)).toBeNull()
  expect(wire().at(-1).params.prompt[0].text).toBe('/goal clear')
})
