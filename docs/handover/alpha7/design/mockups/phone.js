// Shared phone chrome: status bar and the bottom tab bar.
function statusBar() {
  return `<div class="sbar"><span>9:41</span><span class="r"><span class="sig"><i style="height:4px"></i><i style="height:6px"></i><i style="height:8px"></i><i style="height:11px"></i></span><span class="bat"><i></i></span></span></div>`
}
function tabBar(on) {
  const t = (id, ic, label, badge = '') =>
    `<div class="ptab ${on === id ? 'on' : ''}">${icon(ic)}${badge ? `<span class="badge">${badge}</span>` : ''}<span>${label}</span></div>`
  return `<nav class="ptabs">${t('chat', 'chat', 'Chat')}${t('work', 'work', 'Work')}${t('needs', 'inbox', 'Needs you', '3')}${t('more', 'more', 'More')}</nav>`
}
