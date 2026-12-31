/** A list that plays one clip after another goes quiet between two of them; shorter gaps than this are one sound. */
const GAP_MS = 3000

/**
 * How long a card may sound while its thread is open but the card is scrolled out of view: long enough to read on
 * beside it, short enough that nobody has to look for what is playing.
 */
export const AWAY_SOUND_MS = 60_000

/**
 * Runs in an artifact's page on the phone once it has loaded, so before its first tap. It says when the page starts and
 * stops sounding (`sound`), and on `quiet` stops every sound until the page is in front again. An `Audio` a script
 * makes is not in the document, so elements are met where they start playing. Sounds made with Web Audio only
 * follow `quiet`: whether one can be heard is not something the page can tell.
 */
export const frameSoundScript = (instance: string): string => `(()=>{if(!window.HTMLMediaElement)return;
const instance=${JSON.stringify(instance)},playing=new Set(),contexts=new Set(),held=new Set();let quiet=false,told=false,timer;
const heard=()=>{let any=false;for(const e of playing){if(e.paused||e.ended)playing.delete(e);else if(!e.muted&&e.volume>0)any=true}return any};
const tell=value=>{if(value===told)return;told=value;window.ReactNativeWebView.postMessage(JSON.stringify({ramuInteractive:1,instance,type:'sound',value}))};
const look=()=>{clearTimeout(timer);if(heard())tell(true);else timer=setTimeout(()=>tell(false),${GAP_MS})};
const follow=e=>{playing.add(e);for(const name of ['play','pause','ended','volumechange'])e.addEventListener(name,look)};
const play=HTMLMediaElement.prototype.play;
HTMLMediaElement.prototype.play=function(){if(quiet)return Promise.resolve();const started=play.call(this);follow(this);look();return started};
document.addEventListener('play',event=>{const e=event.target;if(quiet)e.pause();else{follow(e);look()}},true);
const source=window.AudioScheduledSourceNode?.prototype;
for(const kind of [source,window.AudioBufferSourceNode?.prototype])if(kind&&Object.hasOwn(kind,'start')){const start=kind.start;kind.start=function(...at){contexts.add(this.context);if(quiet)hold(this.context);return start.apply(this,at)}}
const hold=c=>{if(c.state==='running'&&c.suspend){held.add(c);c.suspend().catch(()=>{})}};
addEventListener('message',event=>{const m=event.data;if(m?.ramuInteractive!==1||m.instance!==instance||m.type!=='quiet')return;quiet=!!m.value;
if(quiet){for(const e of [...playing])e.pause();contexts.forEach(hold)}else{for(const c of held)c.resume().catch(()=>{});held.clear()}});
})();`
