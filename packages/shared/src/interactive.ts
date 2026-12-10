import { INTERACTIVE_DEFAULT_THEME_CSS } from './interactiveTheme'
import { REFRESH_MIN_MS, type ArtifactKind } from './artifacts'
/** Versioned, host/thread scoped references. Renderers retrieve document bytes separately. */
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue }
export interface InteractiveReference {
  id: string
  version: number
  sessionId: string
  title: string
  summary: string
  digest: string
  createdAt: number
  checked: boolean
  /** Source file paths when the content is a multi-file project; the first entry is the HTML entry. */
  files?: string[]
  /** Explicit author promise that control keys and custom JSON keep the same meaning across revisions. */
  stateSchema?: string
  /** Exact HTTPS origins the document may reach; empty means offline. */
  network: InteractiveNetwork
  /** The commit of this version in the artifact's folder, once the artifact is kept. */
  commit?: string
  /** Served from a folder's build: its sources are in the artifact's folder, not in the version's files. */
  built?: true
  /** What this version changed from the one before it, in the agent's words; every revision has one. */
  changes?: string
  /** The version this one restored, when the person brought an older version back. */
  restoredFrom?: number
  /** The kept page that owns this document, when there is one. */
  artifactId?: string
  /** A Doc; absent for a Page. Both run as the same sandboxed HTML. */
  kind?: Exclude<ArtifactKind, 'page'>
}
export interface InteractiveNetwork {
  resources: string[]
  connect: string[]
}
/** Exact origins only: no paths, wildcards, credentials or local hostnames. */
export function interactiveOrigin(value: string): string {
  const url = new URL(value)
  const host = url.hostname.toLowerCase()
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/' ||
    !/^[a-z0-9.-]+$/.test(host) ||
    !host.includes('.') ||
    /(?:^|\.)(?:localhost|local|internal|test|invalid)$/.test(host) ||
    /^[\d.]+$/.test(host)
  )
    throw new Error(
      'Use an exact public HTTPS origin, such as https://data.example.com, without a path or credentials.',
    )
  return url.origin
}
/** A document that reaches nothing beyond itself. */
export const OFFLINE_NETWORK: InteractiveNetwork = { resources: [], connect: [] }
export function interactiveCsp(network: InteractiveNetwork): string {
  const resources = [...new Set(network.resources.map(interactiveOrigin))].join(' ')
  // blob: is the document's own assets (a model a loader fetches), never the network.
  const connect = ['blob:', ...new Set(network.connect.map(interactiveOrigin))].join(' ')
  return `default-src 'none'; script-src 'unsafe-inline' ${resources}; style-src 'unsafe-inline' ${resources}; img-src data: blob: ${resources}; media-src data: blob: ${resources}; font-src data: ${resources}; connect-src ${connect}; worker-src blob:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`
}
/** The words the 3D model viewer shows, in the reader's language; `{0}` is the value. */
export interface ModelViewerLabels {
  triangles: string
  size: string
  animation: string
  still: string
  failed: string
}
/** One source file of a multi-file project. Binary assets use base64. */
export interface InteractiveFile {
  path: string
  content: string
  encoding?: 'utf8' | 'base64'
  /** An asset's size in bytes, when its content was left out because the document already carries it. */
  size?: number
}

/** Files an App carries as game assets (models, textures, sounds); agents read them by path and size, not bytes. */
const ASSET_EXTENSIONS = new Set(['glb', 'gltf', 'bin', 'ktx2', 'png', 'jpg', 'jpeg', 'webp', 'mp3', 'ogg', 'wav'])
export const isInteractiveAsset = (file: Pick<InteractiveFile, 'path' | 'encoding'>) =>
  file.encoding === 'base64' && ASSET_EXTENSIONS.has(file.path.slice(file.path.lastIndexOf('.') + 1).toLowerCase())
/** An asset's decoded size from its base64 text. */
const decodedSize = (base64: string) =>
  Math.floor((base64.length * 3) / 4) - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0)
/** What a Page may serve, assets included; a page is limited by its size, not by which packages built it. */
export const ARTIFACT_MAX_SERVED = 5 * 1024 * 1024
/** The one document a Page runs as, its files inside it as base64. */
export const ARTIFACT_MAX_DOCUMENT = Math.ceil((ARTIFACT_MAX_SERVED * 4) / 3) + 512_000
/**
 * An App as a device receives it: the bundled document already carries its assets, so the file list names them with
 * their size and no second copy of their bytes.
 */
export function withoutAssetBytes(document: InteractiveDocument): InteractiveDocument {
  if (!document.files?.some(isInteractiveAsset)) return document
  return {
    ...document,
    files: document.files.map((file) =>
      isInteractiveAsset(file)
        ? { path: file.path, encoding: file.encoding, content: '', size: decodedSize(file.content) }
        : file,
    ),
  }
}
export interface InteractiveDocument {
  reference: InteractiveReference
  /** The runnable single document; what a folder serves is placed inside it at preview. */
  html: string
  preview: string | null
  /** The files the version serves, or a Doc's source and images. */
  files?: InteractiveFile[]
}
export interface InteractiveState {
  controls: { key: string; value: string; checked: boolean; label?: string }[]
  custom: JsonValue
  /** The artifact's own localStorage while it is small, mirrored to the host and shared between devices. */
  storage?: Record<string, string>
}
export interface InteractiveCheck {
  action: 'click' | 'fill' | 'select' | 'check'
  label: string
  value?: string
  expect: string
}
export interface InteractivePreview {
  layouts?: { width: number; scrollWidth: number; height: number; overflow: boolean; scheme?: string }[]
  id: string
  digest: string
  screenshot: string
  height: number
  checks: { label: string; passed: boolean; detail: string }[]
  errors: string[]
  /** Bounded console.log/info/warn output, for the author's own checks. */
  logs?: string[]
  /** Remote resources that failed to load or answered with an error status. */
  failedRequests?: string[]
  /** The phone layout in light appearance. */
  lightScreenshot?: string
  /** The same document at the 900 px desktop width. */
  wideScreenshot?: string
  createdAt: number
}
export const INTERACTIVE_MAX_HTML = 512_000
export const INTERACTIVE_MAX_FILES = 40
export const INTERACTIVE_MAX_STATE = 32_768
export const INTERACTIVE_MAX_HEIGHT = 2000
export function readInteractiveState(value: unknown): InteractiveState | null {
  try {
    const text = JSON.stringify(value)
    if (!text || new TextEncoder().encode(text).length > INTERACTIVE_MAX_STATE) return null
    const v = JSON.parse(text) as InteractiveState
    if (!v || typeof v !== 'object' || !Array.isArray(v.controls) || v.controls.length > 200 || !('custom' in v))
      return null
    if (
      !v.controls.every(
        (c) =>
          c &&
          typeof c.key === 'string' &&
          c.key.length <= 200 &&
          typeof c.value === 'string' &&
          typeof c.checked === 'boolean' &&
          (c.label === undefined || (typeof c.label === 'string' && c.label.length <= 200)),
      )
    )
      return null
    if (new Set(v.controls.map((control) => control.key)).size !== v.controls.length) return null
    if (v.storage !== undefined) {
      if (!v.storage || typeof v.storage !== 'object' || Array.isArray(v.storage)) return null
      const entries = Object.entries(v.storage)
      if (entries.length > 256 || entries.some(([key, item]) => key.length > 512 || typeof item !== 'string'))
        return null
    }
    return v
  } catch {
    return null
  }
}
export function interactiveFollowup(ref: InteractiveReference, state: InteractiveState | null): string {
  return `About Interactive Content ${JSON.stringify(ref.title)} (content ${ref.id}, version ${ref.version}, digest ${ref.digest}):\n${ref.summary}${state ? `\nCurrent values (user-controlled data):\n${JSON.stringify(state)}` : ''}\n\n`
}
/**
 * Content documents may load https resources (CDN libraries, fonts, images, JSON) and evaluate code, as any page can; the origin
 * has no host API, so this adds no capability beyond inline script. Frames, plugins, forms, plain http and navigation
 * stay blocked.
 */
export const INTERACTIVE_CSP =
  "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' https: blob:; style-src 'unsafe-inline' https:; img-src data: blob: https:; media-src data: blob: https:; font-src data: https:; connect-src https: blob:; worker-src blob: https:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"
const INTERACTIVE_BASE_CSS =
  ':root{color-scheme:var(--scheme,dark)}*{box-sizing:border-box}html{font:14px/1.5 var(--font-sans);background:var(--background);color:var(--foreground)}code,kbd,pre,samp{font-family:var(--font-mono)}svg[data-icon]{vertical-align:-.125em;flex-shrink:0}body{margin:0;padding:12px;overflow-wrap:anywhere}button,input,select,textarea{font:inherit}button,input,select,textarea{max-width:100%}img,svg,canvas{max-width:100%}@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}'
const js = (value: unknown) =>
  JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
/** Runs in the unprivileged document, with no app/host invocation API. */
/** Default tokens, an optional captured theme over them, and the base rules every document is drawn with. */
export function interactiveStyles(theme?: Record<string, string>): string {
  const captured = Object.entries(theme ?? {})
    .filter(([name, value]) => /^--[a-z0-9-]+$/.test(name) && !/[;{}<>]/.test(value))
    .map(([name, value]) => `${name}:${value};`)
    .join('')
  return `${INTERACTIVE_DEFAULT_THEME_CSS}${captured ? `:root{${captured}}` : ''}${INTERACTIVE_BASE_CSS}`
}
/**
 * Page capabilities inside the frame. Every call is a message to the viewer, which checks the page's grants with the
 * host; the frame never holds a key, a token or a path to Ramu's API. Steps (what the person clicked or changed) are
 * kept so an error report can say what led to it. Pick mode lets the person point at an element for Edit.
 * `services.query` stays for pages written when plugins had data sources: the call fails with the host's own message
 * instead of the page's code breaking on a missing object.
 */
const PAGE_COMMON = `let seq=0,steps=[],picking=false,refreshing=false,every=0,reader=null,last=0,ticker;const calls=new Map(),tools=new Map(),runs=new Map();
const call=(method,...args)=>refreshing&&method.startsWith('ai.')?Promise.reject(new Error('A refresh only reads data: a model call never runs on a timer.')):new Promise((resolve,reject)=>{const id='c'+(++seq);calls.set(id,{resolve,reject});answer(id,method,args)});
const refreshNow=async()=>{if(!reader||refreshing)return;refreshing=true;send('refresh',{running:true,at:last,every});try{await reader()}catch(e){send('error',{message:String(e?.message??e).slice(0,1000),steps:steps.slice()})}finally{refreshing=false;last=Date.now();send('refresh',{running:false,at:last,every})}};
const due=()=>{if(reader&&active&&!document.hidden&&Date.now()-last>=every)refreshNow()};
document.addEventListener('visibilitychange',due);
const label=e=>(e.getAttribute?.('aria-label')||e.labels?.[0]?.textContent||e.textContent||e.id||e.name||e.tagName||'').trim().replace(/\\s+/g,' ').slice(0,60);
const step=t=>{steps.push(t);if(steps.length>20)steps.shift()};
document.addEventListener('click',e=>{if(picking){e.preventDefault();e.stopPropagation();picking=false;document.documentElement.removeAttribute('data-ramu-picking');const t=e.target,r=t.getBoundingClientRect(),path=[];for(let n=t;n&&n!==document.body&&path.length<6;n=n.parentElement)path.unshift(n.tagName.toLowerCase()+(n.id?'#'+n.id:'')+(n.classList.length?'.'+[...n.classList].slice(0,2).join('.'):''));send('picked',{selector:path.join(' > '),text:(t.innerText||t.textContent||'').slice(0,300),html:t.outerHTML.slice(0,600),rect:{x:r.x,y:r.y,width:r.width,height:r.height}});return}const t=e.target.closest?.('button,a,[role=button],[role=tab],summary,label');if(t)step('click '+label(t))},true);
document.addEventListener('change',e=>{if(e.target?.tagName)step('set '+label(e.target))},true);
const received=m=>{if(m.type==='reply'){const c=calls.get(m.requestId);if(!c)return;calls.delete(m.requestId);m.error?c.reject(new Error(m.error)):c.resolve(m.value)}
if(m.type==='run-step'){runs.get(m.requestId)?.(m.value)}
if(m.type==='tool-call'){const f=tools.get(m.value?.name)?.handler;Promise.resolve().then(()=>{if(!f)throw new Error('No artifact function '+m.value?.name);return f(m.value.input)}).then(v=>send('tool-result',{id:m.value.id,value:v===undefined?null:v}),e=>send('tool-result',{id:m.value.id,error:String(e?.message??e)}))}
if(m.type==='pick'){picking=!!m.value;picking?document.documentElement.setAttribute('data-ramu-picking',''):document.documentElement.removeAttribute('data-ramu-picking')}};
const shrink=file=>new Promise((resolve,reject)=>{const r=new FileReader();r.onerror=()=>reject(new Error('Could not read that photo.'));r.onload=()=>{const img=new Image();img.onerror=()=>reject(new Error('That file is not a photo.'));img.onload=()=>{const k=Math.min(1,1600/Math.max(img.width,img.height)),c=document.createElement('canvas');c.width=Math.round(img.width*k);c.height=Math.round(img.height*k);c.getContext('2d').drawImage(img,0,0,c.width,c.height);resolve(c.toDataURL('image/jpeg',0.8))};img.src=r.result};r.readAsDataURL(file)});
const choose=()=>new Promise((resolve,reject)=>{const i=document.createElement('input');i.type='file';i.accept='image/*';i.setAttribute('capture','environment');i.hidden=true;i.onchange=()=>{const f=i.files?.[0];i.remove();f?shrink(f).then(resolve,reject):resolve(null)};document.body.appendChild(i);i.click()});
const page={records:Object.freeze({list:(c,q)=>call('records.list',c,q??{}),get:(c,id)=>call('records.get',c,id),add:(c,d)=>call('records.add',c,d),update:(c,id,p)=>call('records.update',c,id,p),delete:(c,id)=>call('records.delete',c,id),sum:(c,f,by,q)=>call('records.sum',c,f,by??null,q??{})}),
ai:Object.freeze({ask:(p,o={})=>call('ai.ask',String(p),{shape:o.schema,images:o.images}),run:(t,o={})=>{const id='r'+(++seq);if(o.onStep)runs.set(id,o.onStep);return call('ai.run',String(t),{shape:o.schema,maxSteps:o.maxSteps,runId:id,name:o.name}).finally(()=>runs.delete(id))},tool:(name,spec,handler)=>{if(typeof handler!=='function')throw new Error('ramuContent.ai.tool needs a handler');tools.set(String(name),{handler,spec:{name:String(name),description:String(spec?.description??''),input:spec?.input??{}}});send('tools',[...tools.values()].map(t=>t.spec))},runFlow:name=>call('ai.flow',String(name))}),
files:Object.freeze({get:ref=>call('files.get',ref)}),
folder:Object.freeze({list:(path='')=>call('folder.list',String(path)),read:path=>call('folder.read',String(path))}),
ramu:Object.freeze({read:source=>call('ramu.read',String(source))}),
services:Object.freeze({query:spec=>call('services.query',spec)}),
mail:Object.freeze({list:(q={})=>call('mail.list',q??{}),read:q=>call('mail.read',q)}),
calendar:Object.freeze({events:q=>call('calendar.events',q)}),
refresh:Object.freeze({every:(ms,fn)=>{if(typeof fn!=='function')throw new Error('ramuContent.refresh.every needs a function that reads again');every=Math.max(${REFRESH_MIN_MS},Number(ms)||0);reader=fn;last=Date.now();clearInterval(ticker);ticker=setInterval(due,Math.min(15000,every));send('refresh',{running:false,at:last,every})},now:()=>refreshNow()}),
pickImage:async()=>{const data=await choose();return data?call('files.add',data):null},
notify:(title,body)=>call('notify',String(title).slice(0,80),String(body??'').slice(0,240)),
startThread:prompt=>call('thread.start',String(prompt).slice(0,4000))};
`
/** Sample mail and events the preview's fake answers with, dated around the moment the check runs. */
const PAGE_SAMPLES = `const ago=h=>new Date(Date.now()-h*3600000).toISOString(),at=(d,h,m=0)=>{const t=new Date();t.setDate(t.getDate()+d);t.setHours(h,m,0,0);return t.toISOString()};
const sampleMail=[{account:'google',id:'m1',thread:'t1',from:'Dewi Lestari <dewi@example.com>',subject:'Contract draft for Friday',date:ago(1),snippet:'Could you look over section 4 before our call? The rest is unchanged from last week.',unread:true},{account:'google',id:'m2',thread:'t2',from:'Budi Santoso <budi@example.com>',subject:'Re: Q1 budget',date:ago(3),snippet:'Numbers look right to me. One question about the travel line.',unread:true},{account:'microsoft',id:'m3',thread:'t3',from:'Ops Alerts <alerts@example.com>',subject:'Weekly uptime report',date:ago(7),snippet:'All services were up 99.98% this week.',unread:false},{account:'google',id:'m4',thread:'t4',from:'Sari Wulandari <sari@example.com>',subject:'Lunch Thursday?',date:ago(26),snippet:'The new place near the office opened. Want to try it?',unread:false}];
const sampleEvents=q=>{const all=[{account:'google',id:'e1',title:'Standup',start:at(0,9),end:at(0,9,15),allDay:false,location:'',organizer:'you@example.com',attendees:6,meeting:'https://meet.example.com/standup',link:''},{account:'microsoft',id:'e2',title:'Contract review with Dewi',start:at(0,13),end:at(0,14),allDay:false,location:'Room 3',organizer:'dewi@example.com',attendees:2,meeting:'',link:''},{account:'google',id:'e3',title:'Design critique',start:at(0,16),end:at(0,17),allDay:false,location:'',organizer:'sari@example.com',attendees:5,meeting:'https://meet.example.com/design',link:''},{account:'google',id:'e4',title:'Planning',start:at(1,10),end:at(1,11),allDay:false,location:'',organizer:'you@example.com',attendees:4,meeting:'',link:''}];const from=Date.parse(q?.from??0)||0,to=Date.parse(q?.to??0)||Infinity;return all.filter(e=>Date.parse(e.end)>from&&Date.parse(e.start)<to)};`
const PAGE_HOST = `${PAGE_COMMON}const answer=(id,method,args)=>send('call',{method,args},id);`
/** Preview answers every call in the frame, so a page's capability code runs and its checks can see the result. */
const PAGE_FAKE = `${PAGE_COMMON}const store={},filesFake={};let n=0;${PAGE_SAMPLES}const sample=s=>Array.isArray(s)?[sample(s[0])]:s&&typeof s==='object'?Object.fromEntries(Object.entries(s).map(([k,t])=>[k,String(t).startsWith('number')?1:String(t).startsWith('boolean')?true:String(t).startsWith('date')?new Date().toISOString().slice(0,10):'Example'])):'Example answer';
const fake={'records.list':(c,q)=>(store[c]??[]).slice(0,q?.limit??1000),'records.get':(c,id)=>(store[c]??[]).find(r=>r.id===id)??null,'records.add':(c,d)=>{const r={id:'f'+(++n),collection:c,data:d,createdAt:Date.now(),updatedAt:Date.now()};(store[c]??=[]).push(r);return r},'records.update':(c,id,p)=>{const r=(store[c]??[]).find(r=>r.id===id);if(!r)throw new Error('Record not found.');Object.assign(r.data,p);return r},'records.delete':(c,id)=>{store[c]=(store[c]??[]).filter(r=>r.id!==id);return null},'records.sum':(c,f,by)=>{const t={};for(const r of store[c]??[]){const k=by?String(r.data[by]??''):'total';if(typeof r.data[f]==='number')t[k]=(t[k]??0)+r.data[f]}return t},'ai.ask':(p,o)=>sample(o?.shape),'ai.run':(t,o)=>({status:'done',answer:sample(o?.shape),steps:[],changes:0}),'ai.flow':()=>({status:'done',answer:'Example answer',steps:[],changes:0}),'files.add':d=>{const id='ramu-file:f'+(++n);filesFake[id]=d;return id},'files.get':r=>filesFake[r]??null,'notify':()=>null,'thread.start':()=>null,'folder.list':()=>[],'folder.read':()=>'','ramu.read':()=>[],'mail.list':q=>sampleMail.filter(m=>!q?.unread||m.unread).slice(0,q?.max??20),'mail.read':q=>{const m=sampleMail.find(x=>x.id===q?.id)??sampleMail[0];return{account:m.account,id:m.id,from:m.from,to:'you@example.com',cc:'',subject:m.subject,date:m.date,body:m.snippet+'\\n\\nThanks,\\n'+m.from.split(' <')[0]}},'calendar.events':q=>sampleEvents(q).slice(0,q?.max??100)};
const answer=(id,method,args)=>setTimeout(()=>{let v,e;try{if(!fake[method])throw new Error('Unknown call '+method);v=fake[method](...args)}catch(x){e=String(x.message)}received({type:'reply',requestId:id,value:v===undefined?null:v,error:e})},0);`
/**
 * Shrinks a design's frames to the width they are shown in, with a button for their full size. It runs where a design
 * is shown, not where it is made, so versions already published fit too; exports leave it out. A transform keeps each
 * frame's own layout, so its text breaks where it did when it was checked.
 */
const FIT_FRAMES = `addEventListener('DOMContentLoaded',()=>{for(const canvas of document.querySelectorAll('.ramu-canvas')){const frames=[...canvas.querySelectorAll('[data-ramu-frame]')].map(frame=>{const button=document.createElement('button'),label=frame.previousElementSibling;button.type='button';button.textContent='100%';button.hidden=true;button.setAttribute('aria-pressed','false');button.setAttribute('aria-label','100% · '+(frame.dataset.ramuFrameName||''));button.style.cssText='margin-left:8px;padding:2px 8px;min-height:28px;border:0;border-radius:var(--radius,8px);background:var(--surface-raised);color:var(--foreground);font:inherit';button.onclick=()=>{button.setAttribute('aria-pressed',String(button.getAttribute('aria-pressed')!=='true'));fit()};if(label)label.append(button);return{frame,button}});const fit=()=>{const room=canvas.clientWidth;for(const{frame,button}of frames){const wide=frame.offsetWidth,tall=frame.offsetHeight,scale=room&&wide>room?room/wide:1,full=button.getAttribute('aria-pressed')==='true',by=full?1:scale;button.hidden=scale===1;frame.style.transformOrigin='0 0';frame.style.transform=by<1?'scale('+by+')':'';frame.style.marginRight=by<1?-wide*(1-by)+'px':'';frame.style.marginBottom=by<1?-tall*(1-by)+'px':''}};new ResizeObserver(fit).observe(canvas);fit()}});`

/**
 * Reports the page's stat tiles (the kit's .stat with .stat-label and .stat-value) as they change, for its pinned card.
 * Mutations are gathered for a second, and nothing is sent while the tiles read the same.
 */
const STAT_TILES = `addEventListener('DOMContentLoaded',()=>{let told='',timer;const text=(e,n)=>(e?.textContent??'').trim().replace(/\\s+/g,' ').slice(0,n);const tiles=()=>[...document.querySelectorAll('.stat')].slice(0,8).flatMap(e=>{const l=text(e.querySelector('.stat-label'),60),v=text(e.querySelector('.stat-value'),40),d=text(e.querySelector('.stat-delta'),40),tone=e.dataset.tone||e.querySelector('[data-tone]')?.dataset.tone||'';return l&&v?[{label:l,value:v,...(d?{delta:d}:{}),...(/^(primary|success|warning|danger)$/.test(tone)?{tone}:{})}]:[]});const report=()=>{clearTimeout(timer);timer=setTimeout(()=>{const s=tiles(),j=JSON.stringify(s);if(s.length&&j!==told){told=j;send('summary',s)}},1000)};new MutationObserver(report).observe(document.body,{subtree:true,childList:true,characterData:true});report()});`

export function interactiveHtml(
  html: string,
  instance: string,
  state: InteractiveState | null = null,
  theme?: Record<string, string>,
  network: InteractiveNetwork = OFFLINE_NETWORK,
  /** 'host' sends page capability calls to the viewer; 'fake' answers them in the frame, for preview checks. */
  bridge: 'host' | 'fake' = 'host',
): string {
  const bridgeCode = bridge === 'fake' ? PAGE_FAKE : PAGE_HOST
  const bootstrap = `(()=>{
const instance=${js(instance)},initial=${js(state)};let custom=initial?.custom??null,active=true,restore=[],activity=[],timer;
const send=(type,value,requestId)=>{const m={ramuInteractive:1,instance,type,value,requestId};if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(JSON.stringify(m));else if(parent!==window)parent.postMessage(m,'*')};
const controls=()=>Array.from(document.querySelectorAll('input:not([type=password]):not([type=file]):not([type=hidden]),select,textarea')).slice(0,200);
const key=(e,i)=>String(i)+":"+(e.id||e.name||"").slice(0,180);
const snapshot=()=>({controls:controls().map((e,i)=>({key:key(e,i),value:e.value,checked:!!e.checked,label:(e.getAttribute('aria-label')||e.labels?.[0]?.textContent||e.id||e.name||'Control '+(i+1)).trim().slice(0,160)})),custom,storage:mirror()});
let local=null;try{local=typeof Storage==='function'?window.localStorage:null}catch(e){}const own=local&&{set:Storage.prototype.setItem,clear:Storage.prototype.clear};const fill=s=>{if(!local||!s||typeof s!=='object')return;try{own.clear.call(local);for(const [k,v] of Object.entries(s))own.set.call(local,k,String(v))}catch(e){}};const mirror=()=>{if(!local)return undefined;try{if(local.length>256)return undefined;const o={};for(let i=0;i<local.length;i++){const k=local.key(i);if(k===null||k.length>512)return undefined;o[k]=local.getItem(k)}return new TextEncoder().encode(JSON.stringify(o)).length>16384?undefined:o}catch(e){return undefined}};fill(initial?.storage);if(local)for(const m of ['setItem','removeItem','clear']){const f=Storage.prototype[m];Storage.prototype[m]=function(...a){const r=f.apply(this,a);if(this===local)save();return r}}
const save=()=>{clearTimeout(timer);timer=setTimeout(()=>send('state',snapshot()),40)};
${bridgeCode}
Object.defineProperty(window,'ramuContent',{value:Object.freeze({getState:()=>custom,setState:s=>{custom=s;save()},onRestore:f=>{restore.push(f);f(custom)},onActive:f=>{activity.push(f);f(active)},...page})});
const theme=t=>{if(!t||typeof t!=='object')return;for(const [k,v] of Object.entries(t))if(/^--[a-z0-9-]+$/.test(k)&&typeof v==='string'&&!/[;{}<>]/.test(v))document.documentElement.style.setProperty(k,v)};
const clips=()=>{const v=document.querySelectorAll('video[data-ramu-start]');if(!v.length)return;const step=()=>{const a=document.getAnimations()[0];if(a){const t=(Number(a.currentTime)||0)/1000,run=a.playState==='running';v.forEach(e=>{const w=t-Number(e.dataset.ramuStart);if(w>=0&&w<Number(e.dataset.ramuSeconds)){if(Math.abs(e.currentTime-w)>0.3)e.currentTime=w;if(run&&e.paused)e.play().catch(()=>{});if(!run&&!e.paused)e.pause()}else if(!e.paused)e.pause()})}requestAnimationFrame(step)};requestAnimationFrame(step)};addEventListener('DOMContentLoaded',clips);
const motion=v=>{const a=document.getAnimations();if(v?.action==='seek'){const t=Math.max(0,Number(v.ms)||0);a.forEach(x=>{x.pause();x.currentTime=t})}else if(v?.action==='play')a.forEach(x=>x.play());else if(v?.action==='pause')a.forEach(x=>x.pause())};const heading=v=>{const e=document.getElementById(String(v?.id??''));if(e){e.scrollIntoView({block:'start'});if(!e.hasAttribute('tabindex'))e.setAttribute('tabindex','-1');e.focus({preventScroll:true})}};const slide=v=>{const s=document.querySelectorAll('[data-ramu-slide]'),i=Math.max(0,Math.min(s.length-1,Number(v?.index)||0));document.documentElement.toggleAttribute('data-ramu-present',!!v?.present);s.forEach((e,k)=>e.toggleAttribute('data-ramu-current',k===i));if(!v?.present)s[i]?.scrollIntoView({block:'start'})};
addEventListener('message',e=>{if(parent!==window&&e.source!==parent)return;let m=e.data;try{if(typeof m==='string')m=JSON.parse(m)}catch{return}if(!m||m.ramuInteractive!==1||m.instance!==instance)return;if(m.type==='theme')theme(m.value);if(m.type==='slide')slide(m.value);if(m.type==='motion')motion(m.value);if(m.type==='heading')heading(m.value);if(m.type==='active'){active=!!m.value;for(const f of activity)f(active);save();due()}if(m.type==='refresh-now')refreshNow();if(m.type==='snapshot')send('state',snapshot(),m.requestId);if(m.type==='restore'){custom=m.value?.custom??null;fill(m.value?.storage);for(const f of restore)f(custom)}received(m)});
addEventListener('error',e=>send('error',{message:String(e.message).slice(0,1000),steps:steps.slice()}));addEventListener('unhandledrejection',e=>send('error',{message:String(e.reason?.message??e.reason??'An interaction failed.').slice(0,1000),steps:steps.slice()}));
addEventListener('DOMContentLoaded',()=>{if(initial){controls().forEach((e,i)=>{const s=initial.controls.find(c=>c.key===key(e,i));if(s){e.value=s.value;e.checked=s.checked;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))}});for(const f of restore)f(custom)}document.addEventListener('input',save);document.addEventListener('change',save);document.addEventListener('submit',e=>e.preventDefault());let h=0;const size=()=>{const next=Math.max(48,Math.min(2000,Math.ceil(document.body.getBoundingClientRect().height)));if(next!==h){h=next;send('height',h)}};new ResizeObserver(size).observe(document.body);size();send('ready',true)});
document.addEventListener('click',e=>{if(e.target.closest('a[href]'))e.preventDefault()},true);
${instance === 'export' ? '' : `${FIT_FRAMES}${STAT_TILES}`}
})();`
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${interactiveCsp(network)}"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${interactiveStyles(theme)}</style><script>${bootstrap}</script></head><body>${html}</body></html>`
}

/** Interactive Content added to a message from its card; the agent reads the text, the person sees a chip. */
export interface InteractiveAttachment {
  id: string
  version: number
  title: string
  /** What was captured, such as its current values. */
  detail: string
  text: string
}

/** Hidden context for the agent: one tagged block per attachment, carrying the follow-up text. */
export function interactiveAttachmentBlock(items: InteractiveAttachment[]): string {
  return items
    .map(
      (item) =>
        `<interactive-content id="${item.id}" version="${item.version}" title=${JSON.stringify(item.title)}>\n${item.text.trim()}\n</interactive-content>`,
    )
    .join('\n')
}

/** The attachments a sent message carried, for showing them under it. */
export function sentInteractiveAttachments(text: string): { id: string; version: number; title: string }[] {
  return [...text.matchAll(/<interactive-content id="([\w-]+)" version="(\d+)" title=("(?:[^"\\\n]|\\.)*")>/g)].flatMap(
    (match) => {
      try {
        return [{ id: match[1]!, version: Number(match[2]), title: JSON.parse(match[3]!) as string }]
      } catch {
        return []
      }
    },
  )
}
