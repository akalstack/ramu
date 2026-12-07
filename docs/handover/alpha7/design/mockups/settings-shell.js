// Settings as a floating window over the app (radius 12, shadow-float, no border), shared by desktop-9 and desktop-10.
// The section list is the real menu (packages/shared/src/settingsMenu.ts) with Usage moved to the hosts footer and
// Connectors, MCP servers, Plugins and Skills folded into one "Connectors and skills" section.
;(function () {
  const css = `
  .scrim { position: absolute; inset: 0; background: rgb(0 0 0 / 0.18); }
  [data-theme='dark'] .scrim { background: rgb(0 0 0 / 0.55); }
  .sw-win { position: absolute; left: 120px; top: 8px; width: 1200px; height: 884px; background: var(--surface); border-radius: var(--r-l); box-shadow: var(--shadow-float); display: flex; flex-direction: column; overflow: hidden; }
  .sw-head { height: 48px; flex: none; display: flex; align-items: center; gap: 8px; padding: 0 10px 0 16px; border-bottom: 1px solid var(--line); }
  .sw-head h1 { font-size: var(--t-lg); font-weight: 600; letter-spacing: -0.01em; width: 220px; }
  .sw-head .search { width: 300px; margin: 0; }
  .sw-body { flex: 1; display: flex; min-height: 0; }
  .sw-nav { width: 248px; flex: none; background: var(--window); padding: 0 8px 12px; display: flex; flex-direction: column; border-right: 1px solid var(--line); }
  .sw-nav .grp { height: 30px; display: flex; align-items: flex-end; padding: 0 8px 3px; color: var(--text-3); font-size: var(--t-micro); font-weight: 500; }
  .sw-nav .row { height: 28px; }
  .sw-nav .row .lead { color: var(--text-3); }
  .sw-nav .row.sel .lead { color: var(--text); }
  .sw-nav .row .title { color: var(--text-2); }
  .sw-nav .row.sel .title { color: var(--text); font-weight: 500; }
  .sw-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .sw-status { height: 32px; flex: none; display: flex; align-items: center; gap: 8px; padding: 0 40px; border-bottom: 1px solid var(--line); color: var(--text-3); font-size: var(--t-cap); }
  .sw-status .g { width: 6px; height: 6px; border-radius: 50%; background: var(--ok); }
  .sw-content { flex: 1; min-height: 0; overflow: hidden; padding: 14px 40px 0; }
  .sw-content > .inner { max-width: 840px; }
  .sw-content h2 { font-size: var(--t-h); font-weight: 600; letter-spacing: -0.01em; height: 32px; display: flex; align-items: center; gap: 10px; margin-bottom: 4px; }
  .sw-foot { height: 52px; flex: none; display: flex; align-items: center; gap: 8px; padding: 0 16px 0 40px; border-top: 1px solid var(--line); }
  .srow { min-height: 48px; display: flex; align-items: center; gap: 24px; border-top: 1px solid var(--line); padding: 6px 0; }
  .srow.one { min-height: 44px; }
  .srow:first-child { border-top: 0; }
  .srow .lbl { flex: 1; min-width: 0; }
  .srow .lbl b { display: block; font-weight: 500; }
  .srow .lbl span { display: block; color: var(--text-3); font-size: var(--t-cap); line-height: 1.4; }
  .select { height: 28px; display: inline-flex; align-items: center; gap: 8px; padding: 0 6px 0 10px; border-radius: var(--r-m); box-shadow: inset 0 0 0 1px var(--line-2); white-space: nowrap; flex: none; }
  .select svg { color: var(--text-3); }
  .tog { width: 30px; height: 18px; border-radius: 9px; background: var(--line-2); position: relative; flex: none; }
  .tog::after { content: ''; position: absolute; left: 2px; top: 2px; width: 14px; height: 14px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgb(0 0 0 / .2); }
  .tog.on { background: var(--text); }
  .tog.on::after { left: 14px; background: var(--surface); }
  .seg { display: inline-flex; padding: 2px; border-radius: var(--r-m); background: var(--hover); flex: none; }
  .seg > span { height: 24px; padding: 0 10px; display: inline-flex; align-items: center; gap: 6px; border-radius: var(--r-s); color: var(--text-2); font-weight: 500; white-space: nowrap; }
  .seg > span.on { background: var(--raised); color: var(--text); box-shadow: var(--shadow-1); }
  [data-theme='dark'] .seg > span.on { background: var(--selected); }
  .av { width: 22px; height: 22px; border-radius: 50%; background: var(--selected); color: var(--text-2); font-size: 10px; font-weight: 600; display: grid; place-items: center; flex: none; }
  `
  const MENU = [
    ['You', [['identities', 'users', 'Identities'], ['providers', 'cpu', 'Accounts and providers'], ['memory', 'brain', 'Memory and learning'], ['notifications', 'bell', 'Notifications']]],
    ['Work and tools', [['workflows', 'sparkle', 'What Ramu can do'], ['review', 'pr', 'Review before pull requests'], ['models', 'layers', 'Models'], ['connectors', 'blocks', 'Connectors and skills'], ['projects', 'folder', 'Projects'], ['threads', 'chat', 'Threads'], ['routines', 'routine', 'Routines'], ['browser', 'globe', 'Browser'], ['computer', 'monitor', 'Computer'], ['devices', 'phone', 'Test devices'], ['git', 'branch', 'Git'], ['agent-setup', 'shield', 'Rules and environment']]],
    ['Hosts and devices', [['remote', 'devices', 'Hosts and phones'], ['chat-apps', 'chats', 'Chat apps'], ['system', 'laptop', 'Keep working while away']]],
    ['App', [['appearance', 'palette', 'Appearance'], ['editor', 'code', 'Editor and terminal'], ['shortcuts', 'keyboard', 'Keyboard shortcuts'], ['about', 'info', 'About']]],
  ]
  window.settingsWindow = (active, title, body, opts = {}) => {
    const nav = MENU.map(([g, items]) => `<div class="grp">${g}</div>` + items.map(([id, ic, label]) => `<div class="row ${id === active ? 'sel' : ''}"><span class="lead">${icon(ic)}</span><span class="title">${label}</span></div>`).join('')).join('')
    return `<style>${css}</style>
    <div class="win" style="position:relative">
      <aside class="side">${sidebar('ramu')}</aside>
      <main class="pane"><div class="bar"><span class="crumb">${icon('mark')}</span><h1>Ramu</h1></div></main>
      <div class="scrim"></div>
      <section class="sw-win" role="dialog" aria-label="Settings">
        <div class="sw-head">
          <h1>Settings</h1>
          <div class="search">${icon('search', 'sm')}<span>Search settings</span></div>
          <span class="grow"></span>
          <div class="row" style="height:30px;gap:8px;padding:0 8px" title="Ramu account"><span class="av">DR</span><span>Dana Reyes</span><span class="t3" style="font-size:12px">dana@example.com</span></div>
          <span style="width:1px;height:18px;background:var(--line-2);margin:0 4px"></span>
          <button class="btn ghost sm">${opts.changes ? 'Discard changes and reload' : 'Reload settings'}</button>
          <button class="btn icon" title="Close settings (esc)">${icon('x')}</button>
        </div>
        <div class="sw-body">
          <nav class="sw-nav">${nav}</nav>
          <div class="sw-main">
            <div class="sw-status"><span class="g"></span><span>Changes apply to <b style="font-weight:500;color:var(--text-2)">MacBook</b>. To change another host, choose it in the sidebar.</span></div>
            <div class="sw-content"><div class="inner"><h2>${title}${opts.titleExtra || ''}</h2>${body}</div></div>
            <div class="sw-foot">
              <span class="t3" style="font-size:12px">${opts.changes ? `${opts.changes} change not saved yet` : ''}</span>
              <span class="grow"></span>
              <button class="btn quiet">Cancel</button>
              <button class="btn primary">Save changes</button>
            </div>
          </div>
        </div>
      </section>
    </div>`
  }
})()
