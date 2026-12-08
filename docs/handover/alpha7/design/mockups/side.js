// The one desktop sidebar: places (line icons) → topics (emoji) → threads Ramu looks after (status glyphs).
function sidebar(active, activeItem) {
  const place = (id, ic, label, right = '') =>
    `<div class="row ${active === id ? 'sel' : ''}"><span class="lead">${icon(ic)}</span><span class="title">${label}</span>${right}</div>`
  const topic = (emoji, label, meta, sel) =>
    `<div class="row ${sel ? 'sel' : ''}"><span class="lead">${emoji}</span><span class="title">${label}</span><span class="meta">${meta}</span></div>`
  const thread = (st, label, meta, sel) =>
    `<div class="row ${sel ? 'sel' : ''}"><span class="lead"><span class="st ${st}"></span></span><span class="title">${label}</span><span class="meta">${meta}</span></div>`
  return `
  <div class="traffic"><i></i><i></i><i></i><span class="sp"></span><button class="btn icon">${icon('panel')}</button></div>
  <div style="display:flex;gap:6px;margin-bottom:8px">
    <div class="search" style="flex:1;margin:0">${icon('search', 'sm')}<span>Search</span><span class="kbd">⌘K</span></div>
    <button class="btn icon" style="box-shadow:inset 0 0 0 1px var(--line);border-radius:8px;width:30px;height:30px" title="New thread">${icon('compose')}</button>
  </div>
  <div class="scroll">
    ${place('ramu', 'mark', 'Ramu', '')}
    ${place('work', 'work', 'Work', '<span class="meta">3 running</span>')}
    ${place('needs', 'inbox', 'Needs you', '<span class="count">3</span>')}
    ${place('prs', 'pr', 'Pull requests', '<span class="count plain">5</span>')}
    ${place('issues', 'issue', 'Issues')}
    ${place('routines', 'routine', 'Routines')}
    ${place('artifacts', 'doc', 'Artifacts')}
    <div class="hosts" role="radiogroup" title="⌃1–9">
      <span class="hchip on"><span class="g"></span>MacBook</span>
      <span class="hchip"><span class="g"></span>ramu-cloud<span class="st need" style="width:10px"></span></span>
      <span class="hchip off"><span class="g"></span>mac-mini</span>
    </div>
    <div class="sec">Topics<span style="margin-left:auto">${icon('plus')}</span></div>
    ${topic('🚀', 'Release notes', '4m', activeItem === 'release')}
    ${topic('📱', 'Phone release', '40m')}
    ${topic('🧭', 'Orchestration', '1h')}
    <div class="row"><span class="lead">${icon('folder', 'sm')}</span><span class="title t2">Clients</span><span class="meta">${icon('down', 'sm')}</span></div>
    <div style="padding-left:14px">${topic('🚚', 'Northwind Freight', '12m', activeItem === 'northwind')}</div>
    <div class="sec">Threads it looks after</div>
    ${thread('need', 'Orchestration and autonomy', 'now', activeItem === 'orch')}
    ${thread('need', 'Landing: one lander per repo', '3m')}
    ${thread('run', 'Channels: People and group profiles', '12m', activeItem === 'channels')}
    ${thread('run', 'Mobile: approval sheet', '26m')}
    ${thread('run', 'Usage: per-host budget', '41m')}
    <div class="row"><span class="lead"><span class="st ok"></span></span><span class="title t3">Finished</span><span class="meta">8 ${icon('right', 'sm')}</span></div>
  </div>
  <div class="foot">
    <div class="hostpill"><span class="g"></span><span class="ell">2 hosts</span><span class="t3" style="font-size:12px">online</span></div>
    <button class="btn icon">${icon('usage')}</button>
    <button class="btn icon">${icon('phone')}</button>
    <button class="btn icon">${icon('settings')}</button>
  </div>`
}
