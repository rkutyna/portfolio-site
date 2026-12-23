// Field-trip engine: the 3D marsh and everything interactive on the home page.
//
// Ported from the prototype (prototypes/field-trip/index.html, tested over four
// rounds of agent QA). FieldTrip.js server-renders the markup; start() wires it
// up, builds the scene and returns a stop() that tears everything down again
// (client-side navigation away from the home page, or React's dev double-mount).
import { noteItems, BOARD_PROJECTS, BOARD_POSTS, SHELF_BOOKS, seriesLabel } from "../notes";

// The seven species. Content is attached from the site's data in start().
const SPECIES = [
  {key:'rwbl',name:'Red-winged Blackbird',sci:'Agelaius phoeniceus',hint:'Close by, singing from the cattails on your left.'},
  {key:'baea',name:'Bald Eagle',sci:'Haliaeetus leucocephalus',hint:'Far out on the point, perched on the dead snag.'},
  {key:'hard',name:'Harlequin Duck',sci:'Histrionicus histrionicus',hint:'Out on the water by the rocks, bobbing in the surf.'},
  {key:'amro',name:'American Robin',sci:'Turdus migratorius',hint:'On the ground behind you, near a puddle on the left.'},
  {key:'nomo',name:'Northern Mockingbird',sci:'Mimus polyglottos',hint:'To your left, on the fence below the trees. It moves between posts.'},
  {key:'sosp',name:'Song Sparrow',sci:'Melospiza melodia',hint:'On the shrub to your right, near the shore.'},
  {key:'cago',name:'Canada Goose',sci:'Branta canadensis',hint:'Over the water, low in the sky. A flock crosses about once a minute.'},
];

let patchedToNonIndexed = false;

export function start(root, data, fonts) {
const listeners = [], timers = new Set();
let stopped = false, rafId = 0, renderer = null, canvas = null, lib = null;
const on = (t, type, fn, opts) => { t.addEventListener(type, fn, opts); listeners.push([t, type, fn, opts]) };
const setTimeout = (fn, ms) => { const id = window.setTimeout(() => { timers.delete(id); if(!stopped) fn() }, ms); timers.add(id); return id };
const clearTimeout = id => { window.clearTimeout(id); timers.delete(id) };
function stop(){
  stopped = true; cancelAnimationFrame(rafId);
  for(const [t,type,fn,opts] of listeners) t.removeEventListener(type, fn, opts);
  for(const id of timers) window.clearTimeout(id);
  try{ lib?.dispose() }catch{}
  if(renderer){ renderer.dispose(); renderer.forceContextLoss?.() }
  canvas?.remove(); try{ AC?.close() }catch{}
  if(window.ft?.root===root) delete window.ft;
}

// ---------- content ----------
const coarse = matchMedia('(pointer:coarse)').matches;
const ACT = coarse ? 'tap' : 'click';
const BINO_HOW = coarse ? 'tap Binoculars, or press and hold where you want to look' : 'right-click, scroll up, or press B';
const { site } = data;
const EMAIL = site.email;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const $ = s => root.querySelector(s);
const SITE_LINKS = [{l:'Résumé',h:'/resume'}, site.github && {l:'GitHub',h:site.github,ext:true}].filter(Boolean);
const POSTS = data.posts.slice(0, 4);
const BIRDS = SPECIES.map(s => {
  let c;
  if(s.key==='rwbl') c = {topic:'About', title:`Hi, I'm ${site.firstName}.`, body:data.about, marks:[], links:SITE_LINKS};
  else if(s.key==='sosp') c = {topic:'Contact', title:"Let's talk", body:data.contact, marks:[EMAIL], links:[{l:'Email '+EMAIL,h:'mailto:'+EMAIL}, SITE_LINKS[0]]};
  else if(s.key==='cago') c = {topic:'Writing', title:'Notes from the flock', body:["I write about what I'm building and what I'm learning along the way."], posts:true, marks:[], links:[{l:'All writing',h:'/cv#cv-writing'}]};
  else {
    const p = data.birdProjects.find(p=>p.bird===s.key);
    c = p ? {topic:'Project', title:p.title, body:[p.summary], marks:p.highlights, links:p.links, project:p}
          : {topic:'Field notes', title:s.name, body:['Nothing is pinned to this bird yet; it is here for the view.'], marks:[], links:[]};
  }
  return {...s, ...c, print:data.prints[s.key] || null};
});
const NOTE_ITEMS = noteItems(data);
const BOOKS = data.books;
const birdOfProject = id => BIRDS.find(b=>b.project?.id===id);

// ---------- state + storage ----------
const store = {get(k,d){try{const v=localStorage.getItem(k);return v==null?d:JSON.parse(v)}catch{return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch{}}};
let found = new Set(store.get('ft-life-v1', []).filter(k=>SPECIES.some(s=>s.key===k)));
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
let started = false, game = null, lastAct = performance.now();
let overlayAt = 0; const markOverlay = ()=>{ overlayAt = performance.now() };
const stage = $('#stage'), card = $('#card'), intro = $('#intro'), topbar = $('#topbar');
if(coarse) $('#howto').textContent = 'Drag to look, tap Binoculars (or press and hold) to zoom, tap a bird to photograph it.';

// ---------- journal ----------
function linkList(links){return links.map(k=>`<a href="${esc(k.h)}"${k.ext?' target="_blank" rel="noopener noreferrer"':''}>${esc(k.l)} →</a>`).join('')}
function postList(){return `<ul class="posts">${POSTS.map(p=>`<li><a href="/blogs/${p.id}">${esc(p.title)}</a> <span class="date">${esc(p.date)}</span></li>`).join('')}</ul>`}
function renderJournal(){
  $('#slots').innerHTML = BIRDS.map(b=>found.has(b.key)
    ? `<button class="slot found" data-open="${b.key}">${b.print?`<img src="${esc(b.print.thumb)}" alt="">`:'<div class="q" aria-hidden="true">✓</div>'}<b>${esc(b.name)}</b><small>${esc(b.topic)}: ${esc(b.title)}</small></button>`
    : `<div class="slot"><div class="q" aria-hidden="true">?</div><b>Not yet seen</b><small>${esc(b.hint)}</small></div>`).join('');
  $('#count').textContent = found.size; $('#listBtn').setAttribute('aria-label', `Life list, ${found.size} of ${BIRDS.length} found`);
  $('#finale').classList.toggle('show', found.size===BIRDS.length);
}
renderJournal();

// ---------- layers: one modal on top at a time; everything under it is inert ----------
const panels = {journal:$('#journal'), textv:$('#textv'), boardv:$('#boardv')}, openers = {};
const isOpen = id => panels[id].classList.contains('open');
const busy = () => card.classList.contains('open') || isOpen('journal') || isOpen('textv') || isOpen('boardv');
function topModal(){ return isOpen('textv') ? panels.textv : isOpen('journal') ? panels.journal : isOpen('boardv') ? panels.boardv : (intro.hidden ? null : intro) }
let onLayers = ()=>{}; // set by init3D: pauses the scene while a full-screen panel covers it
function syncInert(){
  const top = topModal();
  for(const el of root.children){
    if(el===topbar){ el.inert = !!top && top!==intro; continue } // the site menu works over the intro
    el.inert = el===card ? (!card.classList.contains('open') || !!top) : (!!top && el!==top);
  }
  onLayers();
}
function focusScene(){ if(started) stage.focus({preventScroll:true}); else document.activeElement?.blur?.() }
function openPanel(id){
  if(isOpen(id)) return;
  openers[id] = document.activeElement;
  panels[id].classList.add('open'); panels[id].scrollTop = 0; syncInert(); markOverlay();
  panels[id].querySelector('.panelclose').focus({preventScroll:true});
}
function closePanel(id){
  if(!isOpen(id)) return;
  panels[id].classList.remove('open'); syncInert(); markOverlay();
  const o = openers[id];
  if(o && o!==document.body && o.isConnected && !o.closest('[inert]') && o.getClientRects().length) o.focus({preventScroll:true}); else focusScene();
}
function openBooksSheet(){ openPanel('boardv'); const t=$('#booksTape'); if(t) panels.boardv.scrollTop = Math.max(0, t.offsetTop - 24) }
let downOn = null;
on(document, 'pointerdown', e=>{
  downOn = e.target;
  // the second press of a double-click must not move focus off the panel or card it just opened
  if(performance.now()-overlayAt<350 && (Object.values(panels).includes(e.target) || e.target.tagName==='CANVAS')) e.preventDefault();
}, true);
on(root, 'click', e=>{
  const c = e.target.closest('[data-close]'); if(c) closePanel(c.dataset.close);
  const o = e.target.closest('[data-open]'); if(o){ closePanel('journal'); openCard(BIRDS.find(b=>b.key===o.dataset.open), false) }
  const tv = e.target.closest('[data-textv]'); if(tv){ closeCard(false); closePanel('journal'); closePanel('boardv'); openPanel('textv') }
  const nt = e.target.closest('[data-note]'); if(nt){ pendingSheet = panels.boardv.scrollTop; closePanel('boardv'); openNote(NOTE_ITEMS[+nt.dataset.note]) }
  const bk = e.target.closest('[data-book]'); if(bk){ pendingSheet = panels.boardv.scrollTop; closePanel('boardv'); openBook(BOOKS[+bk.dataset.book]) }
  // a backdrop click closes its panel, but only a click that also started there, and not the
  // second half of the double-click that opened it
  for(const id of ['journal','textv','boardv']) if(e.target===panels[id] && downOn===panels[id] && performance.now()-overlayAt>350) closePanel(id);
});
$('#listBtn').onclick = ()=>{renderJournal(); openPanel('journal')};
$('#textBtn').onclick = $('#introText').onclick = ()=>openPanel('textv');
$('#boardBtn').onclick = ()=>openPanel('boardv');
// Reset asks once in the page (click again within 5 s) rather than with a blocking dialog.
let resetTimer;
$('#resetList').onclick = ()=>{
  const b = $('#resetList');
  if(!b.classList.contains('armed')){ b.classList.add('armed'); b.textContent='Click again to clear your life list'; clearTimeout(resetTimer); resetTimer=setTimeout(()=>{ b.classList.remove('armed'); b.textContent='Reset life list' },5000); return }
  clearTimeout(resetTimer); b.classList.remove('armed'); b.textContent='Reset life list';
  found.clear(); store.set('ft-life-v1',[]); renderJournal(); panels.journal.querySelector('.panelclose').focus();
};

// ---------- cards ----------
// A card opened from the board sheet goes back to the sheet, at the same place, when it is closed.
let pendingSheet = null, sheetReturn = null, completeTipPending = false;
function showCard(kicker, inner){
  sheetReturn = pendingSheet; pendingSheet = null;
  card.innerHTML = `<div class="cardbar"><span class="kicker">${esc(kicker)}</span><button class="close" aria-label="Close">×</button></div>${inner}`;
  card.classList.add('open'); root.classList.add('cardopen'); card.scrollTop = 0; syncInert(); markOverlay();
  card.querySelector('.close').onclick = ()=>closeCard();
  card.focus({preventScroll:true}); layoutHud();
}
function closeCard(restore=true, backToSheet=true){
  if(!card.classList.contains('open')) return;
  const had = card.contains(document.activeElement), back = sheetReturn;
  sheetReturn = null;
  card.classList.remove('open'); root.classList.remove('cardopen'); syncInert(); markOverlay();
  if(restore && backToSheet && back!=null){ openPanel('boardv'); panels.boardv.scrollTop = back }
  else if(had && restore) focusScene();
  layoutHud();
  if(completeTipPending){ completeTipPending = false; tip('Life list complete! Open the life list for the full field report.', 6000, 2) }
}
const moreBlock = links => `<div class="more">${linkList(links)}<button class="btn" data-textv>Everything in plain text</button></div>`;
const paras = list => list.map(x=>`<p>${esc(x)}</p>`).join('');
const marksList = (marks, label='Field marks') => marks.length?`<ul class="marks" aria-label="${label}">${marks.map(m=>`<li>${esc(m)}</li>`).join('')}</ul>`:'';
function openCard(b, lifer){
  const img = b.print
    ? `<img class="${reduced?'':'dev'}" src="${esc(b.print.display)}" alt="${esc(b.name)}, photographed by ${esc(site.firstName)}"><div class="cap">${esc(b.print.caption)}</div>`
    : `<div class="q" style="aspect-ratio:3/2;display:grid;place-items:center;background:#eee;color:#999;font:400 15px/1.4 var(--ft-mono),monospace">No print on file yet</div>`;
  showCard('Field notes', `<div class="print">${img}${lifer?'<div class="stamp show">LIFER<span class="sr"> (a new bird for your life list)</span></div>':''}</div>
  <div class="label"><h2 id="cardTitle">${esc(b.name)}</h2><div class="sci">${esc(b.sci)}</div></div>
  <div class="entry"><p class="topic">${esc(b.topic)}</p><h3>${esc(b.title)}</h3>${paras(b.body)}
  ${b.posts?postList():''}
  ${marksList(b.marks)}
  ${moreBlock(b.links)}</div>`);
}
function carrier(b){
  if(!b) return '';
  return found.has(b.key)
    ? `<div class="carrier">${b.print?`<img src="${esc(b.print.thumb)}" alt="">`:'<div class="q" aria-hidden="true">✓</div>'}<div>You photographed the <b>${esc(b.name)}</b> that carries this one.</div></div>`
    : `<div class="carrier"><div class="q" aria-hidden="true">?</div><div>A bird on the marsh carries this one too. ${esc(b.hint)}</div></div>`;
}
const bird = k => BIRDS.find(b=>b.key===k);
function openNote(n){
  if(!n) return;
  if(n.kind==='project'){ const p=n.p;
    showCard('Notice board · project', `<div class="pinned"><div class="k">Project</div><h2 id="cardTitle">${esc(p.title)}</h2></div>
    <div class="entry" style="margin-top:26px"><p>${esc(p.summary)}</p>${marksList(p.highlights,'Highlights')}${carrier(birdOfProject(p.id))}${moreBlock(p.links)}</div>`) }
  else if(n.kind==='post'){ const p=n.p;
    showCard('Notice board · writing', `<div class="pinned" style="--notec:#f6ecc4"><div class="k">${esc(p.date)}</div><h2 id="cardTitle">${esc(p.title)}</h2></div>
    <div class="entry" style="margin-top:26px"><p>${esc(p.excerpt)}</p>${carrier(bird('cago'))}${moreBlock([{l:'Read the post',h:'/blogs/'+p.id},{l:'All writing',h:'/cv#cv-writing'}])}</div>`) }
  else if(n.kind==='resume'){
    showCard('Notice board', `<div class="pinned" style="--notec:#dfe9f1"><div class="k">Résumé</div><h2 id="cardTitle">${esc(site.name)}</h2></div>
    <div class="entry" style="margin-top:26px"><p>${esc([site.role, ...site.details].join(' · '))}.</p><p>The résumé is a one-page PDF. The text version has every project and post in one place.</p>${carrier(bird('rwbl'))}${moreBlock([{l:'Open my résumé',h:'/resume'}, ...SITE_LINKS.slice(1)])}</div>`) }
  else { const b=bird('sosp');
    showCard('Notice board', `<div class="pinned" style="--notec:#e1ecd9"><div class="k">Contact</div><h2 id="cardTitle">Let's talk</h2></div>
    <div class="entry" style="margin-top:26px">${paras(b.body)}${carrier(b)}${moreBlock(b.links)}</div>`) }
}
function openBook(b){
  if(!b) return;
  const cover = b.cover_url ? `<img src="${esc(b.cover_url)}" alt="Cover of ${esc(b.title)}">`
    : `<span class="cov" aria-hidden="true" style="--sb:${esc(b.spine?.bg||'#888')};color:${esc(b.spine?.ink||'#fff')};display:grid;place-items:center;padding:12px;text-align:center;font:600 16px/1.2 var(--ft-serif),Georgia,serif">${esc(b.title)}</span>`;
  const facts = [
    ['Finished', b.finishedLabel],
    ['Series', seriesLabel(b)],
    ['Edition', [b.format && b.format[0].toUpperCase()+b.format.slice(1), b.pages && `${b.pages} pages`].filter(Boolean).join(', ')],
    ['Publisher', [b.publisher, b.year].filter(Boolean).join(', ')],
    ['Genre', (b.genres||[]).join(', ')],
  ].filter(f=>f[1]);
  const credit = b.cover_url && b.cover_credit?.url
    ? `<p class="credit">Cover image courtesy of <a href="${esc(b.cover_credit.url)}" target="_blank" rel="noopener noreferrer">${esc(b.cover_credit.label||'Open Library')}</a>.</p>` : '';
  showCard('Little free library', `<div class="bookhead">${cover}<div><div class="k">Recently read</div><h2 id="cardTitle">${esc(b.title)}</h2><div class="by">${esc(b.author)}</div></div></div>
  <div class="entry"><ul class="facts">${facts.map(f=>`<li><span>${esc(f[0])}</span><span>${esc(f[1])}</span></li>`).join('')}</ul>${credit}<div class="more"><button class="btn" data-textv>Everything in plain text</button></div></div>`);
}

// ---------- tips (a higher-priority tip is not replaced by a lower one while it shows) ----------
let tipTimer, tipPrio = -1;
function tip(t, ms=3600, prio=1){
  const el = $('#tip'); if(el.textContent && prio<tipPrio) return false;
  el.textContent = t; tipPrio = prio; clearTimeout(tipTimer);
  if(ms) tipTimer = setTimeout(()=>{ el.textContent=''; tipPrio=-1 }, ms);
  return true;
}
// keep the tip (and the hint arrow) above whatever sits along the bottom edge
let hudTop = innerHeight;
function layoutHud(){
  let top = innerHeight;
  for(const el of root.querySelectorAll('.hud')){ const r=el.getBoundingClientRect(); if(r.height && r.top>innerHeight*.5) top=Math.min(top, r.top) }
  hudTop = top; root.style.setProperty('--tipb', Math.max(16, innerHeight-top+12)+'px');
}
layoutHud(); on(window, 'resize', layoutHud);

// ---------- audio (synthesised; off by default) ----------
let AC=null, master=null, soundOn=false;
function initAudio(){
  if(AC) return; AC = new (window.AudioContext||window.webkitAudioContext)();
  master = AC.createGain(); master.gain.value = 0; master.connect(AC.destination);
  const len = AC.sampleRate*4, buf = AC.createBuffer(1,len,AC.sampleRate), d = buf.getChannelData(0); let last=0;
  for(let i=0;i<len;i++){const w=Math.random()*2-1; last=(last+0.02*w)/1.02; d[i]=last*3.2}
  const src = AC.createBufferSource(); src.buffer=buf; src.loop=true;
  const lp = AC.createBiquadFilter(); lp.type='lowpass'; lp.frequency.value=420;
  const g = AC.createGain(); g.gain.value=.35; const lfo=AC.createOscillator(); lfo.frequency.value=.09; const lg=AC.createGain(); lg.gain.value=.2; lfo.connect(lg).connect(g.gain); lfo.start();
  src.connect(lp).connect(g).connect(master); src.start();
}
function tone(t,dur,f0,f1,type='sine',vol=.12,pan=0,am=0){
  const o=AC.createOscillator(), g=AC.createGain(), p=AC.createStereoPanner(); o.type=type; o.frequency.setValueAtTime(f0,t); o.frequency.exponentialRampToValueAtTime(f1,t+dur);
  g.gain.setValueAtTime(0,t); g.gain.linearRampToValueAtTime(vol,t+.01); g.gain.exponentialRampToValueAtTime(.0005,t+dur); p.pan.value=Math.max(-1,Math.min(1,pan));
  if(am){const m=AC.createOscillator(),mg=AC.createGain(); m.frequency.value=am; mg.gain.value=vol*.8; m.connect(mg).connect(g.gain); m.start(t); m.stop(t+dur)}
  o.connect(g).connect(p).connect(master); o.start(t); o.stop(t+dur+.02);
}
const CALLS = {
  rwbl:(t,p)=>{tone(t,.09,1150,1400,'triangle',.1,p);tone(t+.11,.07,1700,1500,'triangle',.1,p);tone(t+.2,.7,3000,2700,'sine',.08,p,38)},
  sosp:(t,p)=>{for(let i=0;i<3;i++)tone(t+i*.13,.08,2600,2500,'sine',.09,p);tone(t+.42,.35,4200,3900,'sine',.06,p,60);for(let i=0;i<5;i++)tone(t+.82+i*.07,.06,3300-i*120,3000-i*120,'sine',.07,p)},
  amro:(t,p)=>{[[2300,2650],[2650,2200],[2400,2800],[2700,2300]].forEach((f,i)=>tone(t+i*.32,.24,f[0],f[1],'sine',.08,p))},
  nomo:(t,p)=>{for(let r=0;r<3;r++)for(let i=0;i<3;i++)tone(t+r*.5+i*.13,.1,1800+r*700,2400+r*500,'triangle',.07,p)},
  baea:(t,p)=>{for(let i=0;i<7;i++)tone(t+i*.09,.07,3400,3000,'sine',.06,p)},
  hard:(t,p)=>{for(let i=0;i<3;i++)tone(t+i*.16,.09,1900,1600,'square',.03,p)},
  cago:(t,p)=>{for(let i=0;i<2;i++)tone(t+i*.35,.26,300,340,'sawtooth',.05,p)},
};
function call(key,pan=0){if(!soundOn||!AC) return; CALLS[key]?.(AC.currentTime+.05,pan)}
function shutter(){if(!soundOn||!AC) return; const t=AC.currentTime; tone(t,.03,1800,600,'square',.08); tone(t+.07,.03,1600,500,'square',.07)}
$('#soundBtn').onclick = ()=>{
  try{initAudio(); AC.resume()}catch{tip('Sound is not available in this browser.');return}
  soundOn=!soundOn; master.gain.setTargetAtTime(soundOn?.9:0, AC.currentTime, .3);
  $('#soundBtn').setAttribute('aria-pressed',soundOn); $('#soundBtn').classList.toggle('on',soundOn);
  $('#soundWave').setAttribute('d', soundOn?'M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11':'M16 9l5 6M21 9l-5 6');
};

// ---------- keys: Escape and the panels work even if the 3D never loads ----------
on(window, 'keydown', e=>{
  if(e.key==='Escape'){
    if(isOpen('textv')) closePanel('textv'); else if(isOpen('journal')) closePanel('journal'); else if(isOpen('boardv')) closePanel('boardv');
    else if(card.classList.contains('open')) closeCard(); else game?.escape();
    return;
  }
  if(e.ctrlKey||e.metaKey||e.altKey||topModal()) return;
  game?.key(e);
});
on(window, 'keyup', e=>game?.keyup(e));
syncInert();

// When the marsh cannot load, say so plainly and make the text version the way in.
function fail3D(why){
  $('#goBtn').hidden = true;
  const t = $('#introText'); t.classList.add('primary'); t.textContent = 'Read the text version';
  $('#pitch').textContent = `${why} Everything is in the text version: my projects, writing, and how to reach me.`;
  $('#howto').textContent = 'Prototype';
  $('#pitch').setAttribute('role','alert');
  if(!busy()) t.focus({preventScroll:true});
}
const slowTimer = setTimeout(()=>{ const g=$('#goBtn'); if(g.disabled && !g.hidden) g.textContent='Still loading the marsh…' }, 12000);


// ---------- 3D ----------
async function init3D(){
let THREE;
try{ THREE = await import('./three'); } // named re-exports only, so the chunk tree-shakes
catch(e){ fail3D('The 3D marsh could not load.'); return; }
if(stopped) return;
canvas = document.createElement('canvas');
// The canvas only ever receives the full-screen post pass (alpha 1, no depth test), so it
// needs neither a depth buffer nor alpha blending in the compositor.
const gl2 = canvas.getContext('webgl2', {antialias:false, powerPreference:'high-performance', depth:false, stencil:false, alpha:false});
if(!gl2){ fail3D('This browser cannot draw the 3D marsh.'); return; }
$('#stage').appendChild(canvas);
if(!patchedToNonIndexed){ patchedToNonIndexed=true; const tni=THREE.BufferGeometry.prototype.toNonIndexed; THREE.BufferGeometry.prototype.toNonIndexed=function(){ return this.index? tni.call(this): this } }
renderer = new THREE.WebGLRenderer({canvas, context:gl2, antialias:false});
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 1, .15, 2600);
const CAM = new THREE.Vector3(0, 2.17, -7.8);
camera.position.copy(CAM); camera.rotation.order='YXZ';

// rng
let seed = 7; const rnd = ()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
const R = (a,b)=>a+(b-a)*rnd();
const ss = (a,b,x)=>{const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t)};
const C = h => new THREE.Color(h);

// palette + light
const SUN = new THREE.Vector3(-1, .3, .18).normalize();
const FOG = C('#e6c7a6');
scene.fog = new THREE.Fog(FOG, 60, 760);
scene.add(new THREE.HemisphereLight(C('#c4d6ee'), C('#6b5a3a'), 1.5));
const sun = new THREE.DirectionalLight(C('#ffd9ad'), 2.8); sun.position.copy(SUN).multiplyScalar(100); scene.add(sun);

// terrain
const shoreZ = x => -8 + 6*Math.sin(x*.045) + 3*Math.sin(x*.11+1);
function groundY(x,z){
  const d = z - shoreZ(x);
  let h = d>0 ? 1.5*Math.tanh(d*.06) : -3.2*Math.tanh(-d*.07);
  h += -.22 + .22*Math.sin(x*.31)*Math.cos(z*.27) + .12*Math.sin(x*.71+z*.53);
  h += ss(60,200,z)*(26+8*Math.sin(x*.04)) + ss(120,240,Math.abs(x))*(28+6*Math.sin(z*.05));
  return h;
}
const flatMat = new THREE.MeshLambertMaterial({vertexColors:true, flatShading:true});
const birdMat = new THREE.MeshLambertMaterial({vertexColors:true, flatShading:true, side:THREE.DoubleSide});
function faceColor(geo, fn){ // geo non-indexed; fn(centroid, faceIndex) -> hex/Color
  const p = geo.attributes.position, n = p.count, col = new Float32Array(n*3), c = new THREE.Vector3(), tmp = new THREE.Color();
  for(let i=0;i<n;i+=3){
    c.set((p.getX(i)+p.getX(i+1)+p.getX(i+2))/3,(p.getY(i)+p.getY(i+1)+p.getY(i+2))/3,(p.getZ(i)+p.getZ(i+1)+p.getZ(i+2))/3);
    const v = fn(c, i/3); tmp.set(v);
    for(let k=0;k<3;k++){col[(i+k)*3]=tmp.r;col[(i+k)*3+1]=tmp.g;col[(i+k)*3+2]=tmp.b}
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col,3)); return geo;
}
const hash = i => {const s=Math.sin(i*127.1+311.7)*43758.5453; return s-Math.floor(s)};
function merge(list){ // [[geo, colorHex], ...] -> one non-indexed geometry with vertex colors
  const parts = list.map(([g,h])=>{const n=g.index?g.toNonIndexed():g; return faceColor(n, typeof h==='function'?h:()=>h)});
  const total = parts.reduce((s,g)=>s+g.attributes.position.count,0), pos=new Float32Array(total*3), col=new Float32Array(total*3); let o=0;
  for(const g of parts){pos.set(g.attributes.position.array,o*3); col.set(g.attributes.color.array,o*3); o+=g.attributes.position.count}
  const m = new THREE.BufferGeometry(); m.setAttribute('position',new THREE.BufferAttribute(pos,3)); m.setAttribute('color',new THREE.BufferAttribute(col,3)); m.computeVertexNormals(); return m;
}
{
  const g = new THREE.PlaneGeometry(520, 330, 130, 82); g.rotateX(-Math.PI/2); g.translate(0,0,70);
  const p = g.attributes.position; for(let i=0;i<p.count;i++) p.setY(i, groundY(p.getX(i), p.getZ(i)));
  const t = g.toNonIndexed();
  const grass=['#a68f55','#b89f62','#9b8a50','#8a8046'], hill=['#5f6a3f','#56613a','#68703f'];
  faceColor(t,(c,i)=>{ const h=hash(i), y=c.y;
    if(y<-.35) return '#5d5440'; if(y<.12) return h<.5?'#8a7a58':'#7f7051';
    if(y>6) return hill[(h*3)|0];
    if(hash(i*7.3)>.95 && y<4) return '#e4e8ea';
    return grass[(h*4)|0]; });
  t.computeVertexNormals(); scene.add(new THREE.Mesh(t, flatMat));
}
// far point island + snag
const ISLAND = new THREE.Vector3(50,-1.8,-120);
{
  const g = new THREE.IcosahedronGeometry(1,2); g.scale(34,5,15);
  const p=g.attributes.position; for(let i=0;i<p.count;i++){p.setY(i,p.getY(i)+Math.sin(p.getX(i)*.3)*.4)}
  faceColor(g,(c,i)=>c.y<0?'#6d6650':(hash(i)<.3?'#8f8a7c':hash(i)<.7?'#a3925a':'#8e8350'));
  const m=new THREE.Mesh(g,flatMat); m.position.copy(ISLAND); scene.add(m);
}
const SNAG = new THREE.Vector3(46, 2.6, -118);
{
  const parts=[[new THREE.CylinderGeometry(.22,.42,9,6).translate(0,4.5,0),'#b9b2a6']];
  [[6.2,.9,.5],[7.6,-1.1,.6],[5,2.4,-.4]].forEach(([y,a,b])=>{const c=new THREE.CylinderGeometry(.06,.13,2.6,5); c.translate(0,1.3,0); c.rotateZ(a); c.rotateY(b); c.translate(0,y,0); parts.push([c,'#a9a194'])});
  const m=new THREE.Mesh(merge(parts),flatMat); m.position.copy(SNAG); scene.add(m);
}
// sky
const skyMat = new THREE.ShaderMaterial({side:THREE.BackSide, depthWrite:false, fog:false,
  uniforms:{sunDir:{value:SUN}, zen:{value:C('#5a83bf')}, hor:{value:C('#f4c08e')}, haze:{value:FOG}},
  vertexShader:`varying vec3 vD; void main(){ vD=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader:`uniform vec3 sunDir,zen,hor,haze; varying vec3 vD;
  void main(){ float h=vD.y; vec3 c=mix(hor,zen,pow(smoothstep(-.02,.55,h),.7)); c=mix(haze,c,smoothstep(-.06,.02,h));
  float s=max(dot(vD,sunDir),0.); c+=vec3(1.,.82,.55)*(pow(s,10.)*.35+pow(s,600.)*4.); gl_FragColor=vec4(c,1.); }`});
// Drawn last among the opaque objects (it is the farthest thing in the scene, and depth-tested),
// so only the pixels where sky actually shows run its shader.
const sky = new THREE.Mesh(new THREE.SphereGeometry(1800,32,16), skyMat); sky.frustumCulled=false; sky.renderOrder=1; scene.add(sky);
// clouds
{
  const cm = new THREE.MeshBasicMaterial({vertexColors:true, fog:false});
  for(let k=0;k<11;k++){
    const parts=[]; const n=3+(rnd()*3|0);
    for(let j=0;j<n;j++){const g=new THREE.IcosahedronGeometry(R(18,34),0); g.scale(1.6,.55,1); g.translate(j*R(22,30)-n*12,R(-4,6),R(-8,8)); parts.push([g,(c)=>c.y>2?'#fff3e6':'#f1d2bb'])}
    const m=new THREE.Mesh(merge(parts),cm); const a=R(-1.9,1.9), r=R(800,1000); m.position.set(Math.sin(a)*r, R(150,260), -Math.cos(a)*r); m.lookAt(0,m.position.y,0); scene.add(m);
  }
}
// distant hills + far treeline
{
  const g=new THREE.ConeGeometry(1,1,6).toNonIndexed(); faceColor(g,(c,i)=>hash(i)<.5?'#5d7a6b':'#4f6c5f'); g.translate(0,.5,0);
  const im=new THREE.InstancedMesh(g,flatMat,80), m=new THREE.Matrix4(), q=new THREE.Quaternion(), s=new THREE.Vector3(), p=new THREE.Vector3();
  for(let i=0;i<80;i++){const a=R(-1.95,1.95), r=R(430,640); p.set(Math.sin(a)*r,-4,-Math.cos(a)*r+(-7.8)); if(p.z>40){i--;continue} const w=R(55,130); s.set(w,R(22,70),w*R(.7,1.2)); q.setFromAxisAngle(new THREE.Vector3(0,1,0),R(0,6)); m.compose(p,q,s); im.setMatrixAt(i,m)}
  scene.add(im);
}
const treeGeo = merge([[new THREE.CylinderGeometry(.12,.18,1.2,5).translate(0,.6,0),'#5a4632'],[new THREE.ConeGeometry(1.4,2.6,6).translate(0,2.2,0),'#3f5c3d'],[new THREE.ConeGeometry(1.1,2.2,6).translate(0,3.4,0),'#466744'],[new THREE.ConeGeometry(.75,1.8,6).translate(0,4.5,0),'#4d6e48']]);
// Instances are split into a near patch and eight 45-degree wedges around the (fixed) viewpoint,
// so the wedges behind and beside the view are frustum-culled; one InstancedMesh spanning the
// whole marsh never could be. Same instances and the same random draws, so the same marsh.
function scatter(geo, mat, n, place){
  const m=new THREE.Matrix4(), q=new THREE.Quaternion(), s=new THREE.Vector3(), p=new THREE.Vector3(), up=new THREE.Vector3(0,1,0), col=new THREE.Color(), parts=new Map();
  let i=0, guard=0; while(i<n && guard++<n*60){ const r=place(p,s); if(!r) continue; q.setFromAxisAngle(up,R(0,6.28)); if(r.tilt) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),r.tilt)); m.compose(p,q,s);
    const dx=p.x-CAM.x, dz=p.z-CAM.z, k=Math.hypot(dx,dz)<12 ? 8 : Math.floor((Math.atan2(dz,dx)+Math.PI)/(Math.PI/4))%8;
    if(!parts.has(k)) parts.set(k,[]); parts.get(k).push(m.clone(), R(.82,1.1)); i++ }
  for(const list of parts.values()){
    const im=new THREE.InstancedMesh(geo,mat,list.length/2);
    for(let j=0;j<list.length;j+=2){ im.setMatrixAt(j/2,list[j]); im.setColorAt(j/2,col.setScalar(list[j+1])) }
    im.computeBoundingSphere(); im.boundingSphere.radius+=1; // room for the sway, which the shader adds
    scene.add(im);
  }
}
scatter(treeGeo, flatMat, 220, (p,s)=>{const x=R(-240,240), z=R(-60,220); const d=z-shoreZ(x); if(d<10||Math.hypot(x,z)<35) return null; p.set(x,groundY(x,z)-.2,z); const k=R(1.4,3.2); s.set(k,k*R(.9,1.3),k); return true});
scatter(treeGeo, flatMat, 260, (p,s)=>{const a=R(-1.7,1.7), r=R(360,410); p.set(Math.sin(a)*r,-.5,-Math.cos(a)*r); const k=R(3,5.5); s.set(k,k*R(1,1.4),k); return true});
// shrubs
const shrubGeo = merge([[new THREE.IcosahedronGeometry(.7,0).translate(0,.5,0),'#7a6a45'],[new THREE.IcosahedronGeometry(.5,0).translate(.45,.45,.2),'#6c6040'],[new THREE.IcosahedronGeometry(.45,0).translate(-.4,.35,-.2),'#857446']]);
scatter(shrubGeo, flatMat, 60, (p,s)=>{const x=R(-60,60), z=R(-4,60); const d=z-shoreZ(x); if(d<2||Math.abs(x)<3) return null; p.set(x,groundY(x,z)-.1,z); const k=R(.8,1.8); s.set(k,k*R(.7,1.1),k); return true});
const SHRUB = new THREE.Vector3(8, groundY(8,0)-.1, 0);
{ const m=new THREE.Mesh(shrubGeo,flatMat); m.position.copy(SHRUB); m.scale.setScalar(1.5); scene.add(m) }
// rocks
const rockGeo = new THREE.IcosahedronGeometry(1,0).toNonIndexed(); faceColor(rockGeo,(c,i)=>hash(i)<.5?'#8b8a84':'#75736c');
const ROCKS = new THREE.Vector3(-35,0,-56);
scatter(rockGeo, flatMat, 34, (p,s)=>{ const k=rnd(); if(k<.3){p.set(ROCKS.x+R(-6,6),R(-.6,.1),ROCKS.z+R(-4,4))} else if(k<.65){const a=R(0,6.28); p.set(ISLAND.x+Math.cos(a)*R(28,36),R(-.5,.2),ISLAND.z+Math.sin(a)*R(11,16))} else {const x=R(-50,50); const z=shoreZ(x)+R(-2,3); if(Math.abs(x)<4) return null; p.set(x,groundY(x,z)-.2,z)} s.set(R(.6,2.2),R(.4,1.3),R(.6,2)); return true});
// swaying vegetation
const uTime = {value:0};
function swayMat(){ const m=new THREE.MeshLambertMaterial({vertexColors:true, flatShading:true}); m.onBeforeCompile=sh=>{ sh.uniforms.uTime=uTime; sh.vertexShader='uniform float uTime;\n'+sh.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
  #ifdef USE_INSTANCING
  vec3 ip=instanceMatrix[3].xyz;
  #else
  vec3 ip=vec3(0.);
  #endif
  float sw=(sin(uTime*1.3+ip.x*.4+ip.z*.3)*.07+sin(uTime*2.9+ip.x*1.7)*.025)*position.y*position.y; transformed.x+=sw; transformed.z+=sw*.5;`)}; return m }
// Drop the bottom cap of an upright cylinder or cone: it faces straight down from below the
// eye (in the ground, or inside the cattail's head), so it is always back-facing or hidden.
// Thousands of instances, so that is ~14k fewer triangles a frame for nothing.
function noBase(g){
  const p=g.toNonIndexed().attributes.position, a=p.array, out=[]; let lo=Infinity;
  for(let i=0;i<p.count;i++) lo=Math.min(lo,p.getY(i));
  for(let i=0;i<p.count;i+=3) if(!(p.getY(i)-lo<1e-6 && p.getY(i+1)-lo<1e-6 && p.getY(i+2)-lo<1e-6)) out.push(...a.subarray(i*3,i*3+9));
  const n=new THREE.BufferGeometry(); n.setAttribute('position', new THREE.Float32BufferAttribute(out,3)); return n;
}
function cattailGeo(h){ return merge([[noBase(new THREE.CylinderGeometry(.016,.024,h,4).translate(0,h/2,0)),'#8d8a4a'],[new THREE.CylinderGeometry(.046,.046,.2,6).translate(0,h-.3,0),'#5a3b22'],[noBase(new THREE.CylinderGeometry(.004,.008,.16,3).translate(0,h-.12,0)),'#8d8a4a'],
  [new THREE.ConeGeometry(.05,h*.85,3).scale(1,1,.35).translate(0,h*.42,0).rotateZ(.16).translate(.04,0,0),'#a2955a'],[new THREE.ConeGeometry(.05,h*.7,3).scale(1,1,.35).translate(0,h*.35,0).rotateX(-.2),'#b3a464'],[new THREE.ConeGeometry(.045,h*.6,3).scale(.35,1,1).translate(0,h*.3,0).rotateZ(-.22).rotateY(1.3),'#978a4f']]) }
const cattailMat = swayMat();
const CLUMPS=[]; for(let i=0;i<80;i++){ const x=R(-95,95); const z=shoreZ(x)+R(-5,1.5); if((Math.abs(x)<3.2&&z>-12)||(x>-2.5&&x<5&&z<-9&&z>-40)) {i--;continue} CLUMPS.push([x,z,R(1.5,4)]) }
CLUMPS.push([-4.6,-11.8,2.2],[-6.5,-10,2.5]);
for(const h of [1.9,2.4,2.9]) scatter(cattailGeo(h), cattailMat, 340, (p,s)=>{const c=CLUMPS[(rnd()*CLUMPS.length)|0]; const a=R(0,6.28), r=Math.sqrt(rnd())*c[2]; const x=c[0]+Math.cos(a)*r, z=c[1]+Math.sin(a)*r; if(Math.abs(x)<2.4&&z>-11) return null; if(Math.hypot(x+4.2,z+11.5)<.35) return null; if(Math.hypot(x-2.45,z+9.55)<2.2) return null; /* the notice board, BOARD_POS */ const y=groundY(x,z); if(y>.5||y<-1.6) return null; p.set(x,y,z); const k=R(.85,1.1); s.set(k,1,k); return true});
const grassGeo = merge([[noBase(new THREE.ConeGeometry(.07,.9,3).translate(0,.45,0)),'#c2a663'],[new THREE.ConeGeometry(.06,.8,3).translate(0,.4,0).rotateZ(.35),'#b39352'],[new THREE.ConeGeometry(.06,.7,3).translate(0,.35,0).rotateZ(-.4).rotateY(1),'#a88a4c']]);
scatter(grassGeo, swayMat(), 2200, (p,s)=>{const x=R(-80,80), z=R(-8,70); const d=z-shoreZ(x); if(d<-.5||(Math.abs(x)<1.6&&z<18)) return null; p.set(x,groundY(x,z)-.05,z); const k=R(.6,1.25); s.set(k,k*R(.8,1.4),k); return true});
// hero cattail for the blackbird
const HERO = new THREE.Vector3(-4.2, groundY(-4.2,-11.5), -11.5);
const HERO_H = 2.15-HERO.y+.3; const heroCattail = new THREE.Mesh(cattailGeo(HERO_H), cattailMat); heroCattail.position.copy(HERO); heroCattail.scale.set(1.25,1,1.25); scene.add(heroCattail);
// boardwalk + fence + puddle
const FENCE_X = -24;
{
  const plank = new THREE.BoxGeometry(1,1,1).toNonIndexed(); faceColor(plank,()=>'#9c7a55');
  const parts=[]; const deckY=.55;
  for(let z=16; z>-6; z-=.34){ parts.push([new THREE.BoxGeometry(2.2,.07,.28).translate(0,deckY,z),hash(z*9)<.5?'#9c7a55':'#8c6c4a']) }
  for(let z=-6; z>-9.9; z-=.34){ parts.push([new THREE.BoxGeometry(4.6,.07,.28).translate(0,deckY,z),hash(z*9)<.5?'#9c7a55':'#8c6c4a']) }
  for(let z=16; z>-10; z-=2.2) for(const x of (z<-5.5?[-2.25,2.25]:[-1.05,1.05])) parts.push([new THREE.CylinderGeometry(.08,.09,2.6,5).translate(x,deckY-1.1,z),'#6e5640']);
  for(const x of [-2.25,2.25]){ parts.push([new THREE.BoxGeometry(.08,.08,4).translate(x,deckY+.95,-7.9),'#7d6249']); for(const z of [-6.1,-7.9,-9.7]) parts.push([new THREE.BoxGeometry(.1,1,.1).translate(x,deckY+.45,z),'#6e5640']) }
  for(let z=-9; z<10; z+=3){ const y=groundY(FENCE_X,z); parts.push([new THREE.CylinderGeometry(.07,.09,1.5,5).translate(FENCE_X,y+.65,z),'#7d6a52']); if(z<8){ parts.push([new THREE.BoxGeometry(.05,.07,3).translate(FENCE_X,y+1.05,z+1.5),'#8a755b']); parts.push([new THREE.BoxGeometry(.05,.07,3).translate(FENCE_X,y+.55,z+1.5),'#8a755b']) } }
  scene.add(new THREE.Mesh(merge(parts), flatMat));
  const pud = new THREE.Mesh(new THREE.CircleGeometry(1.6,9).rotateX(-Math.PI/2), new THREE.MeshLambertMaterial({color:'#a8bfcf', flatShading:true})); pud.position.set(-8.2, groundY(-8.2,6.2)+.06, 6.2); pud.scale.set(1,1,.7); scene.add(pud);
}
// water (polar grid, dense near the viewer)
{
  const rings=[0]; let r=1.2; while(r<1300){rings.push(r); r*=1.075} const seg=96, pos=[], idx=[];
  for(let i=0;i<rings.length;i++) for(let j=0;j<seg;j++){const a=j/seg*Math.PI*2+(i%2)*Math.PI/seg; pos.push(Math.cos(a)*rings[i],0,Math.sin(a)*rings[i])}
  for(let i=0;i<rings.length-1;i++) for(let j=0;j<seg;j++){const a=i*seg+j,b=i*seg+(j+1)%seg,c=(i+1)*seg+j,d=(i+1)*seg+(j+1)%seg; idx.push(a,c,b,b,c,d)}
  const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3)); g.setIndex(idx);
  const wm=new THREE.ShaderMaterial({side:THREE.DoubleSide, uniforms:{time:uTime,sunDir:{value:SUN},deep:{value:C('#2c566b')},shallow:{value:C('#4c7a86')},skyc:{value:C('#e9c9a4')},sunc:{value:C('#fff0d0')},fogC:{value:FOG},fogN:{value:60},fogF:{value:760}},
   vertexShader:`uniform float time; varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); w.y+=.09*sin(w.x*.21+time*1.1)+.07*sin(w.z*.27-time*.9)+.04*sin((w.x+w.z)*.6+time*1.7); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
   fragmentShader:`uniform vec3 sunDir,deep,shallow,skyc,sunc,fogC; uniform float fogN,fogF; varying vec3 vW;
   void main(){ vec3 n=normalize(cross(dFdx(vW),dFdy(vW))); if(n.y<0.) n=-n; vec3 v=normalize(cameraPosition-vW); float dist=length(vW-cameraPosition);
   float fr=pow(1.-max(dot(n,v),0.),4.); vec3 c=mix(shallow,deep,smoothstep(6.,90.,dist)); c=mix(c,skyc,clamp(fr*.9,0.,.75)); c*=.78+.32*max(dot(n,sunDir),0.);
   vec3 h=normalize(sunDir+v); c+=sunc*pow(max(dot(n,h),0.),90.)*1.6; c=mix(c,fogC,smoothstep(fogN,fogF,dist)); gl_FragColor=vec4(c,1.); }`});
  const water=new THREE.Mesh(g,wm); water.position.set(CAM.x,0,CAM.z); water.frustumCulled=false; scene.add(water);
}
const waveY=(x,z,t)=>.09*Math.sin(x*.21+t*1.1)+.07*Math.sin(z*.27-t*.9)+.04*Math.sin((x+z)*.6+t*1.7);

// ---------- birds ----------
const lathe = (()=>{ const pts=[[0,-.5],[.22,-.42],[.42,-.2],[.5,.02],[.44,.25],[.28,.43],[0,.5]].map(([x,y])=>new THREE.Vector2(x,y)); return ()=>{const g=new THREE.LatheGeometry(pts,7).toNonIndexed(); g.rotateX(Math.PI/2); return g} })();
const pick = (arr,i)=>arr[Math.floor(hash(i)*arr.length)];
const SPEC = {
 rwbl:{L:.17,W:.085,H:.09,scale:1.8,hs:.075,bill:['#2b2b2b',.02,.038],tail:['#121212',.06,.07],leg:['#3a3a3a',.035],wing:'#151515',
   body:(c)=>(Math.abs(c.x)>.28&&c.y>.02&&c.z>-.12&&c.z<.3)?(c.y>.13?'#d42d2d':'#e8c547'):'#161616', head:()=>'#151515'},
 sosp:{L:.13,W:.075,H:.075,scale:1.9,hs:.062,bill:['#7d7a74',.016,.026],tail:['#6b4c33',.05,.09],leg:['#c49a7a',.03],wing:'#7a5a3c',
   body:(c,i)=>c.y>.05?pick(['#7a5a3c','#a88563','#8c6a49'],i):(Math.abs(c.x)<.14&&c.z>.1&&c.y>-.3?'#4d3524':(hash(i*3)<.35?'#5b3f2a':'#ece4d3')),
   head:(c,i)=>c.y>.28?'#7a5236':(c.y>.05&&Math.abs(c.x)>.22?'#a7a59f':(c.y<-.05&&c.y>-.28&&Math.abs(c.x)>.2&&c.z>0?'#4d3524':(c.y<-.2?'#efe8da':'#8e7158')))},
 nomo:{L:.2,W:.075,H:.08,scale:1.9,hs:.07,bill:['#1d1d1d',.014,.045],tail:['#3e3f3d',.05,.17],leg:['#2b2b2b',.04],wing:(c)=>(c.x>.09&&c.x<.16)?'#f4f3ee':'#4e4f4c',
   body:(c)=>(Math.abs(c.x)>.36&&c.y>-.05&&c.z>-.25&&c.z<.02)?'#f4f3ee':(Math.abs(c.x)>.33&&c.y>-.05?'#4e4f4c':(c.y>.08?'#8d8f8c':'#e3e2db')), head:(c)=>c.y<-.15?'#e3e2db':'#8d8f8c'},
 amro:{L:.2,W:.1,H:.1,scale:1.9,hs:.08,bill:['#e9b62f',.02,.04],tail:['#2c2826',.06,.12],leg:['#8a6a52',.05],wing:'#4c463f',
   body:(c)=>(c.y<-.28&&c.z<-.25)?'#f1ede6':((c.y<.06&&c.z>-.32)?'#d0622b':'#59524a'),
   head:(c)=>(Math.abs(c.x)>.3&&c.y>.0&&c.y<.25&&c.z>-.1&&c.z<.25)?'#f4f1ea':(c.y<-.3&&c.z>.15?'#efe9df':'#24211f')},
 hard:{L:.32,W:.18,H:.14,scale:2.0,hs:.11,bill:['#4d5157',.03,.04],tail:['#1f2633',.06,.11],wing:'#2f3c52',duck:true,
   body:(c)=>(c.z>.22&&c.z<.32)?'#f4f4f0':((Math.abs(c.x)>.32&&c.y>.05&&c.z>-.12&&c.z<-.02)?'#f4f4f0':((Math.abs(c.x)>.28&&c.y<.12&&c.z<.2&&c.z>-.36)?'#a8552f':'#3d4f6b')),
   head:(c)=>(c.z>.3&&Math.abs(c.x)<.32&&c.y>-.12)?'#f4f4f0':((Math.abs(c.x)>.33&&c.y>.05&&c.z<.02&&c.z>-.22)?'#f4f4f0':((c.y>.3&&Math.abs(c.x)>.08)?'#a8552f':'#33445d'))},
 hardf:{L:.3,W:.17,H:.13,scale:2.0,hs:.1,bill:['#4d5157',.028,.036],tail:['#3b3027',.06,.1],wing:'#4a3d31',duck:true,
   body:(c,i)=>hash(i)<.5?'#5d4a3c':'#54433a', head:(c)=>((c.z>.3&&c.y<.1&&c.y>-.25)||(Math.abs(c.x)>.33&&c.y>.05&&c.z<0&&c.z>-.2))?'#ece6dc':'#4e3f34'},
 baea:{L:.72,W:.32,H:.3,scale:1.7,hs:.2,bill:['#e8b82a',.06,.1],tail:['#f2efe6',.18,.3],leg:['#e8b82a',.08],wing:'#3b2a1d',
   body:(c,i)=>hash(i)<.5?'#3b2a1d':'#33241a', head:()=>'#f2efe6'},
 cago:{L:.62,W:.3,H:.27,scale:1.5,hs:.12,bill:['#151515',.04,.07],tail:['#151515',.14,.14],wing:'#6d6253',neck:[.045,.38],
   body:(c,i)=>(c.z<-.33&&c.y<.05)?'#efeae0':((c.y<-.1&&c.z>.15)?'#cbc1b0':(hash(i)<.5?'#7a6d5f':'#6a5e52')),
   head:(c)=>((c.y<0&&Math.abs(c.x)>.25&&c.z<.25&&c.z>-.25)||c.y<-.32)?'#f2efe8':'#141414'},
};
function buildBird(sp){
  const S=SPEC[sp], root=new THREE.Group(), body=new THREE.Group(); root.add(body);
  const legH = S.duck?0:(S.leg?S.leg[1]:.03), bodyY = S.duck? S.H*.12 : legH + S.H*.45;
  const bg = faceColor(lathe(), S.body); bg.scale(S.W,S.H,S.L); bg.computeVertexNormals();
  const bm = new THREE.Mesh(bg,birdMat); bm.position.y=bodyY; body.add(bm);
  const headPivot = new THREE.Group();
  let headPos;
  if(S.neck){ const [nr,nl]=S.neck; const neckG=new THREE.Group(); neckG.position.set(0,bodyY+S.H*.15,S.L*.38); const ng=faceColor(new THREE.CylinderGeometry(nr,nr*1.2,nl,5).translate(0,nl/2,0).toNonIndexed(),()=>'#151515'); neckG.add(new THREE.Mesh(ng,birdMat)); neckG.rotation.x=.35; body.add(neckG); headPivot.position.set(0,nl,0); neckG.add(headPivot); root.userData.neck=neckG }
  else { headPivot.position.set(0, bodyY+S.H*.38, S.L*.42); body.add(headPivot) }
  const hg = faceColor(new THREE.IcosahedronGeometry(.5,1).toNonIndexed(), S.head); hg.scale(S.hs,S.hs*.95,S.hs*1.1); hg.computeVertexNormals();
  headPivot.add(new THREE.Mesh(hg,birdMat));
  const [bc,bw,bl]=S.bill; const big=faceColor(new THREE.ConeGeometry(.5,1,4).rotateX(Math.PI/2).toNonIndexed(),()=>bc); big.scale(bw,bw*.8,bl); big.computeVertexNormals();
  const bill=new THREE.Mesh(big,birdMat); bill.position.set(0,-S.hs*.05,S.hs*.55+bl*.45); headPivot.add(bill);
  const eg=faceColor(new THREE.IcosahedronGeometry(S.hs*.09,0).toNonIndexed(),()=>sp==='baea'?'#d9b13a':'#0b0b0b');
  for(const s of [-1,1]){const e=new THREE.Mesh(eg,birdMat); e.position.set(s*S.hs*.43,S.hs*.1,S.hs*.18); headPivot.add(e)}
  const [tc,tw,tl]=S.tail; const tailPivot=new THREE.Group(); tailPivot.position.set(0,bodyY+S.H*.08,-S.L*.4); body.add(tailPivot);
  const tg=faceColor(new THREE.ConeGeometry(.5,1,4).rotateX(Math.PI/2).translate(0,0,-.5).toNonIndexed(),()=>tc); tg.scale(tw,.035,tl); tg.computeVertexNormals(); tailPivot.add(new THREE.Mesh(tg,birdMat)); tailPivot.rotation.x=S.duck?-.35:.25;
  if(S.leg){ const lg=faceColor(new THREE.CylinderGeometry(.006,.006,legH,4).translate(0,legH/2,0).toNonIndexed(),()=>S.leg[0]); for(const s of [-1,1]){const l=new THREE.Mesh(lg,birdMat); l.position.set(s*S.W*.18,0,S.L*.05);  body.add(l)} }
  const wings=[]; const span=S.L*1.25, chord=S.L*.55;
  const shape=new THREE.Shape([new THREE.Vector2(0,0),new THREE.Vector2(1,.2),new THREE.Vector2(.9,.62),new THREE.Vector2(.45,.82),new THREE.Vector2(0,.9)]);
  const wg0=new THREE.ExtrudeGeometry(shape,{depth:.04,bevelEnabled:false}); wg0.rotateX(-Math.PI/2); wg0.translate(0,0,.35); wg0.scale(span,.4,chord);
  const wg=faceColor(wg0.toNonIndexed(), typeof S.wing==='function'?S.wing:()=>S.wing);
  for(const s of [-1,1]){const piv=new THREE.Group(); piv.position.set(s*S.W*.3,bodyY+S.H*.25,S.L*.08); const w=new THREE.Mesh(wg,birdMat); w.scale.x=s; piv.add(w); piv.visible=false; body.add(piv); wings.push(piv)}
  root.scale.setScalar(S.scale);
  Object.assign(root.userData,{sp,S,head:headPivot,tail:tailPivot,wings,body,bodyY,headT:0,next:R(.5,2),tailT:0});
  return root;
}
const birds=[]; // {key, obj, size, kind}
function addBird(key, sp, pos, yaw, extra={}){ const o=buildBird(sp); o.position.copy(pos); o.rotation.y=yaw; scene.add(o); const S=SPEC[sp]; const b={key,obj:o,size:S.L*1.5*S.scale,center:new THREE.Vector3(),...extra}; birds.push(b); return b }
addBird('rwbl','rwbl', new THREE.Vector3(HERO.x+.02, HERO.y+HERO_H-.24, HERO.z), 2.35, {display:true});
addBird('sosp','sosp', new THREE.Vector3(SHRUB.x, SHRUB.y+1.72, SHRUB.z), -0.85, {forager:true});
addBird('nomo','nomo', new THREE.Vector3(FENCE_X, groundY(FENCE_X,-3)+1.4, -3), 1.9, {display:true, perches:[-3,0,-6].map(z=>new THREE.Vector3(FENCE_X, groundY(FENCE_X,z)+1.4, z)), perchI:0, flitT:R(18,28), restYaw:1.9});
addBird('amro','amro', new THREE.Vector3(-9.4, groundY(-9.4,5.2)+.02, 5.2), 1.2, {forager:true});
addBird('hard','hard', new THREE.Vector3(-28,0,-48.5), 2.2, {duck:true, home:new THREE.Vector3(-28,0,-48.5), ph:0});
addBird('hard','hardf', new THREE.Vector3(-29.6,0,-49.6), 2.0, {duck:true, home:new THREE.Vector3(-29.6,0,-49.6), ph:1.7});
addBird('baea','baea', new THREE.Vector3(SNAG.x, SNAG.y+9, SNAG.z), -.25);
const geese=[]; const VEE=[[0,0],[-2.2,-2],[2.2,-2],[-4.4,-4],[4.4,-4],[-6.6,-6]];
for(const [x,z] of VEE){ const b=addBird('cago','cago',new THREE.Vector3(0,-50,0),0,{goose:true, off:new THREE.Vector3(x,R(-.4,.4),z), ph:R(0,6)}); b.obj.userData.wings.forEach(w=>w.visible=true); b.obj.userData.neck.rotation.x=1.35; b.obj.userData.head.rotation.x=-1.2; b.obj.userData.tail.rotation.x=0; b.obj.visible=false; geese.push(b) }
let geeseT = -30, geeseDir = 1, geeseAnnounced = false; const geeseHead = new THREE.Vector3();
const STEP = 40; // seconds between fly-bys

function animateBirds(t, dt){
  for(const b of birds){
    const u=b.obj.userData;
    if(b.goose) continue;
    if(b.perches){ if(binos){ const s=screenOf(b); if(s.front&&s.x>0&&s.x<innerWidth&&s.y>0&&s.y<innerHeight) b.flitT=Math.max(b.flitT,2.5) } b.flitT-=dt; if(b.flitT<=0 && !b.fly){ const to=(b.perchI+1+((rnd()*(b.perches.length-1))|0))%b.perches.length; b.fly={from:b.obj.position.clone(), to:b.perches[to], t:0}; b.perchI=to; u.wings.forEach(w=>{w.visible=true; w.scale.setScalar(.8)}) }
      if(b.fly){ b.fly.t+=dt/1.1; const k=Math.min(1,b.fly.t); b.obj.position.lerpVectors(b.fly.from,b.fly.to,k); b.obj.position.y+=Math.sin(k*Math.PI)*.9; b.obj.rotation.y=Math.atan2(b.fly.to.x-b.fly.from.x,b.fly.to.z-b.fly.from.z); u.wings.forEach((w,i)=>w.rotation.z=(i?-1:1)*Math.sin(t*28)*.8);
        if(k>=1){ b.fly=null; b.flitT=R(18,30); u.wings.forEach(w=>w.visible=false); b.obj.rotation.y=b.restYaw+R(-.5,.5) } continue } }
    if(b.duck){ const p=b.obj.position; p.x=b.home.x+Math.cos(t*.12+b.ph)*1.2; p.z=b.home.z+Math.sin(t*.12+b.ph)*1.2; p.y=waveY(p.x,p.z,t)-.01; b.obj.rotation.y=-(t*.12+b.ph)+Math.PI; b.obj.rotation.z=Math.sin(t*1.3+b.ph)*.06 }
    if(!reduced){
      u.next-=dt; if(u.next<0){ u.headT=R(-.9,.9); u.next=R(.6,2.6); if(rnd()<.35) u.tailT=1; if(b.display&&rnd()<.3) u.disp=1.6; if(b.forager&&rnd()<.4) u.hop=1 }
      u.head.rotation.y += (u.headT-u.head.rotation.y)*Math.min(1,dt*10);
      u.tailT=Math.max(0,u.tailT-dt*4); u.tail.rotation.x=(u.S.duck?-.35:.25)+Math.sin(u.tailT*Math.PI)*.5;
      if(u.disp>0){ u.disp-=dt; const k=Math.sin(Math.min(1,u.disp/1.6)*Math.PI); u.wings.forEach((w,i)=>{w.visible=k>.05; w.scale.setScalar(.25+.35*k); w.rotation.z=(i?-1:1)*(.5+Math.sin(t*30)*.12)*k}); u.body.rotation.x=-.25*k }
      if(u.hop>0){ u.hop-=dt*2.2; const h=Math.max(0,u.hop); u.body.position.y=Math.sin(h*Math.PI)*.06; u.body.rotation.x=.3*Math.sin(h*Math.PI); if(u.hop<=0){u.body.position.y=0; b.obj.rotation.y+=R(-.8,.8)} }
      else if(b.forager && rnd()<.01) u.body.rotation.x=.45; else if(b.forager) u.body.rotation.x*=.9;
    }
  }
  // geese fly-by
  geeseT += dt; const span=520, speed=10, dur=span/speed;
  if(geeseT>dur+STEP*.25){ geeseT=0; geeseDir*=-1; geeseAnnounced=false }
  const active = geeseT>=0 && geeseT<=dur;
  if(active && !geeseAnnounced){ geeseAnnounced=true; if(started) announceGeese() } // announce each pass as it begins
  const head = geeseHead.set(-geeseDir*span/2 + geeseDir*speed*geeseT, 17+Math.sin(geeseT*.2)*1.5, -48+geeseT*.15);
  for(const g of geese){ g.obj.visible=active; if(!active) continue;
    g.obj.position.set(head.x + geeseDir*g.off.z*1.6, head.y+g.off.y, head.z+g.off.x*1.6); g.obj.rotation.y = geeseDir>0?Math.PI/2:-Math.PI/2;
    const f=Math.sin(t*5.5+g.ph); g.obj.userData.wings.forEach((w,i)=>{w.rotation.z=(i?-1:1)*f*.75}); g.obj.userData.body.position.y=-f*.03 }
}

// ---------- post-processing styles ----------
const rt = new THREE.WebGLRenderTarget(2,2,{type:THREE.HalfFloatType, samples:4});
rt.depthTexture = new THREE.DepthTexture(2,2); rt.depthTexture.type = THREE.UnsignedIntType;
const post = new THREE.ShaderMaterial({ depthTest:false, depthWrite:false,
  uniforms:{tC:{value:rt.texture}, tD:{value:rt.depthTexture}, res:{value:new THREE.Vector2(2,2)}, mode:{value:0}, cn:{value:camera.near}, cf:{value:camera.far}},
  vertexShader:`varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`,
  fragmentShader:`uniform sampler2D tC,tD; uniform vec2 res; uniform float mode,cn,cf; varying vec2 vUv;
  vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
  vec3 tex(vec2 uv){ return pow(aces(texture2D(tC,uv).rgb*.95), vec3(1./2.2)); }
  float lin(vec2 uv){ float d=texture2D(tD,uv).x; return cn*cf/(cf-d*(cf-cn)); }
  float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
  float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
  float lum(vec3 c){ return dot(c,vec3(.299,.587,.114)); }
  void main(){
    vec2 px=1./res, uv=vUv; vec3 col;
    float vig = 1.-.22*pow(length(uv-.5)*1.25,2.2);
    if(mode<.5){ col=tex(uv)*vig; }
    else if(mode<1.5){
      vec2 wob=(vec2(vn(uv*res/38.),vn(uv*res/38.+17.))-.5)*3.*px; const int K=4; float st=2.3;
      vec3 m0=vec3(0),m1=vec3(0),m2=vec3(0),m3=vec3(0),s0=vec3(0),s1=vec3(0),s2=vec3(0),s3=vec3(0);
      for(int j=-K;j<=K;j++) for(int i=-K;i<=K;i++){ vec3 c=tex(uv+wob+vec2(i,j)*px*st); vec3 c2=c*c;
        if(i<=0&&j<=0){m0+=c;s0+=c2;} if(i>=0&&j<=0){m1+=c;s1+=c2;} if(i<=0&&j>=0){m2+=c;s2+=c2;} if(i>=0&&j>=0){m3+=c;s3+=c2;} }
      float n=float((K+1)*(K+1)); m0/=n;m1/=n;m2/=n;m3/=n; vec3 v0=s0/n-m0*m0,v1=s1/n-m1*m1,v2=s2/n-m2*m2,v3=s3/n-m3*m3;
      float a0=v0.r+v0.g+v0.b,a1=v1.r+v1.g+v1.b,a2=v2.r+v2.g+v2.b,a3=v3.r+v3.g+v3.b; col=m0; float mn=a0;
      if(a1<mn){mn=a1;col=m1;} if(a2<mn){mn=a2;col=m2;} if(a3<mn){mn=a3;col=m3;}
      float l=lum(col); col=mix(vec3(l),col,1.3); col=mix(col,col*vec3(1.05,1.,.9),.6); col=pow(col,vec3(1.08));
      float weave=sin(uv.x*res.x*1.1)*sin(uv.y*res.y*1.1); float grain=vn(uv*res*.45);
      col*= (.9+.1*grain+.04*weave)*vig;
    } else {
      vec2 w=(vec2(vn(uv*7.),vn(uv*7.+9.))-.5)*2.4*px; vec2 q=uv+w;
      float e=0., el=0.;
      float dC=log(lin(q)); float lc=lum(tex(q));
      for(int k=0;k<4;k++){ vec2 o=vec2(k==0?1.:k==1?-1.:0., k==2?1.:k==3?-1.:0.)*px*1.2;
        e=max(e,abs(log(lin(q+o))-dC)); el=max(el,abs(lum(tex(q+o))-lc)); }
      float sky=step(1400.,lin(q));
      float ink=max(smoothstep(.035,.09,e)*(1.-sky*.6), smoothstep(.16,.34,el)*.55);
      vec3 paper=vec3(.955,.94,.895)*(.94+.06*vn(uv*res*.33))*(.97+.03*vn(uv*res*.05));
      vec3 c=tex(uv+w*.5); float l=lum(c); c=mix(vec3(l),c,1.1);
      vec3 wash=mix(paper, c*1.06, .74*(.9+.2*vn(uv*res/90.))); wash*=.97+.03*vn(uv*res*.6);
      wash=mix(wash, paper*mix(vec3(.80,.87,.94),vec3(1.),smoothstep(.45,1.,uv.y)), sky*.85);
      float edgeDark=smoothstep(.05,.2,el)*.12; wash*=1.-edgeDark;
      float fade=smoothstep(.0,.06,uv.x)*smoothstep(1.,.94,uv.x)*smoothstep(.0,.06,uv.y)*smoothstep(1.,.94,uv.y);
      col=mix(paper, wash, .25+.75*fade); col=mix(col, vec3(.17,.15,.13), ink*.85*(.7+.3*fade));
    }
    gl_FragColor=vec4(col,1.);
  }`});
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2,2), post); quad.frustumCulled=false;
const postScene = new THREE.Scene(); postScene.add(quad); const postCam = new THREE.OrthographicCamera(-1,1,1,-1,0,1);
let style = 0; // low-poly, chosen 2026-12-08; the other two styles stay in the shader for now
// Only the ink style (2) reads the depth texture; otherwise the multisampled depth is not resolved
// into it each frame (and tiled GPUs can drop it instead of writing it out).
function setStyle(s){ style=s; post.uniforms.mode.value=s; rt.resolveDepthBuffer=s===2; store.set('ft-style',s); document.querySelectorAll('.seg button').forEach(b=>b.setAttribute('aria-pressed', String(+b.dataset.style===s))); resize() }
document.querySelectorAll('.seg button').forEach(b=>b.onclick=()=>setStyle(+b.dataset.style));

// ---------- adaptive quality ----------
// A machine that cannot hold ~40 fps gets a smaller render target (then no MSAA), one step at
// a time. Each step must pay for itself: if the next window is not clearly faster (the frame
// was CPU-bound, or the display just runs at 30 Hz), the step is undone, and after a second
// such miss at that level the governor stops going down. A level that has run fast for a
// while is tried one step up, once per level; falling back from that try ends the climbing,
// so it never oscillates. A machine that holds 60 fps never leaves level 0, the original look.
const LEVELS=[[1,4],[.85,4],[.72,4],[.72,0],[.6,0],[.5,0]]; // [scale of the pixel ratio, MSAA samples]
const SLOW=24, FAST=18; // ms per frame, as the mean of the quickest 80% of a ~0.75 s window (stalls left out)
const gov={level:0, floor:LEVELS.length-1, ceil:0, ft:[], t0:0, slow:0, fast:0, test:null, tried:new Set(), missed:new Set(), skipUntil:performance.now()+2000, forced:false};
// one-off main-thread work (building the library, warming views) must not read as a slow machine
const quiet=(ms=300)=>{ gov.ft=[]; gov.skipUntil=Math.max(gov.skipUntil, performance.now()+ms) };
function setLevel(l){
  gov.level=l; const m=LEVELS[l][1];
  if(rt.samples!==m){ rt.samples=m; rt.dispose(); if(viewsWarmed) warmViews() } // reallocated at the next render; new pipelines
  resize();
}
function govern(now, ms){
  if(gov.forced || now<gov.skipUntil) return;
  if(!gov.ft.length) gov.t0=now;
  gov.ft.push(ms); if(now-gov.t0<750 || gov.ft.length<6) return;
  const s=gov.ft.sort((a,b)=>a-b), n=Math.ceil(s.length*.8); let avg=0; for(let i=0;i<n;i++) avg+=s[i]/n; gov.ft=[];
  const down=()=>{ gov.test={down:true, before:avg}; setLevel(gov.level+1); gov.skipUntil=now+300 };
  if(gov.test){ const t=gov.test; gov.test=null;
    if(t.down && avg>t.before*.9){ const l=gov.level-1; if(gov.missed.has(l)) gov.floor=l; else { gov.missed.add(l); gov.slow=-12 } setLevel(l); gov.skipUntil=now+300 } // no real gain: undo (and wait ~10 s, or stop for good)
    else if(t.down){ if(avg>SLOW && gov.level<gov.floor) down() }                                      // it helped and is still slow: next step
    else if(avg>SLOW){ gov.ceil=gov.level+1; setLevel(gov.level+1); gov.skipUntil=now+300 }             // the step up was too much: back, stop climbing
    return }
  if(avg>SLOW){ gov.fast=0; if(++gov.slow>=2 && gov.level<gov.floor){ gov.slow=0; down() } return }
  gov.slow=0;
  if(avg<FAST && gov.level>gov.ceil && !gov.tried.has(gov.level-1) && ++gov.fast>=8){ gov.fast=0; gov.tried.add(gov.level-1); gov.test={down:false}; setLevel(gov.level-1); gov.skipUntil=now+300 }
}

// Device pixels are also capped at a 4K frame, which only touches 5K/6K-class displays.
const MAX_PX=3840*2160;
function resize(){
  const w=innerWidth, h=innerHeight, dpr=Math.min(devicePixelRatio, style===1?1:(w<700?1.5:2), Math.sqrt(MAX_PX/(w*h)))*LEVELS[gov.level][0];
  renderer.setPixelRatio(dpr); renderer.setSize(w,h,false); camera.aspect=w/h; camera.updateProjectionMatrix();
  rt.setSize(Math.floor(w*dpr), Math.floor(h*dpr)); post.uniforms.res.value.set(Math.floor(w*dpr), Math.floor(h*dpr));
  const svg=$('#binos'); svg.setAttribute('viewBox',`0 0 ${w} ${h}`); svg.setAttribute('width',w); svg.setAttribute('height',h);
  const r=w>h?Math.min(w*.29,h*.47):Math.min(w*.3,h*.3), cx=w/2, cy=h/2; document.querySelector('#bblur feGaussianBlur').setAttribute('stdDeviation', Math.max(6,r*.07));
  for(const id of ['bmr','bdark']){const e=$('#'+id); e.setAttribute('width',w); e.setAttribute('height',h)}
  [['bc1',-1],['bc2',1]].forEach(([id,s])=>{const c=$('#'+id); c.setAttribute('cx',cx+s*r*.6); c.setAttribute('cy',cy); c.setAttribute('r',r)});
}
on(window, 'resize', ()=>{ resize(); layoutHud(); if(!userMoved) setStartView() }); setStyle(style);


// ---------- notice board (one canvas texture; notes are hit-tested in canvas space) ----------
// front-right corner of the deck, just right of the start view and clear of the eagle's line
const BOARD_POS = new THREE.Vector3(2.45, 2.3, -9.55);
const BW = 2.6, BH = 1.5, TW = 2048, TH = Math.round(TW*BH/BW);
const boardGroup = new THREE.Group(); boardGroup.position.copy(BOARD_POS);
boardGroup.rotation.y = Math.atan2(CAM.x-BOARD_POS.x, CAM.z-BOARD_POS.z); scene.add(boardGroup);
const bcan = document.createElement('canvas'); bcan.width = TW; bcan.height = TH; const bx = bcan.getContext('2d');
const btex = new THREE.CanvasTexture(bcan); btex.colorSpace = THREE.SRGBColorSpace; btex.anisotropy = renderer.capabilities.getMaxAnisotropy();
const boardMesh = new THREE.Mesh(new THREE.PlaneGeometry(BW,BH), new THREE.MeshBasicMaterial({map:btex})); boardMesh.position.z = .03; boardGroup.add(boardMesh);
let boardFrame;
{
  const postH = BOARD_POS.y + 1.2 + BH/2 + .2, postY = BH/2 + .2 - postH/2;
  boardGroup.add(boardFrame = new THREE.Mesh(merge([
    [new THREE.BoxGeometry(BW+.16, BH+.16, .06).translate(0,0,-.01),'#6b4f36'],
    [new THREE.BoxGeometry(BW+.26,.1,.12).translate(0, BH/2+.05, .03),'#7d5d40'],
    [new THREE.BoxGeometry(BW+.26,.1,.12).translate(0,-BH/2-.05, .03),'#7d5d40'],
    [new THREE.BoxGeometry(.1,BH+.2,.12).translate( BW/2+.08,0,.03),'#76583d'],
    [new THREE.BoxGeometry(.1,BH+.2,.12).translate(-BW/2-.08,0,.03),'#76583d'],
    [new THREE.BoxGeometry(.13,postH,.13).translate( BW/2-.2, postY, -.1),'#5f4632'],
    [new THREE.BoxGeometry(.13,postH,.13).translate(-BW/2+.2, postY, -.1),'#5f4632'],
    [new THREE.BoxGeometry(BW+.55,.06,.62).rotateX(.32).translate(0, BH/2+.26, .1),'#5a4030'],
  ]), flatMat));
}
// Up to 4 project notes sit 2x2; 5 or 6 go 3x2 with smaller type. The board sheet lists everything.
const NOTES = (()=>{
  const projects=NOTE_ITEMS.filter(n=>n.kind==='project').slice(0,BOARD_PROJECTS), posts=NOTE_ITEMS.filter(n=>n.kind==='post').slice(0,BOARD_POSTS);
  const rots=[-1.2,.8,.6,-.9,1,-.5], out=[];
  const three=projects.length>4;
  projects.forEach((n,i)=>{ const c=i%(three?3:2), r=Math.floor(i/(three?3:2));
    out.push(Object.assign(n, three ? {x:44+c*318, y:205+r*445+(c%2)*10, w:300, h:420} : {x:[60,540][c]+r*10, y:[205,655][r]+(c?10:0)-r*6, w:450, h:420}, {rot:rots[i]*Math.PI/180})) });
  const PL=[[1062,198,430,268,.9],[1522,206,430,268,-1.1],[1070,486,430,268,-.6],[1516,478,430,268,1.2]];
  posts.forEach((n,i)=>{ const [x,y,w,h,r]=PL[i]; out.push(Object.assign(n,{x,y,w,h,rot:r*Math.PI/180})) });
  const resume=NOTE_ITEMS.find(n=>n.kind==='resume'), contact=NOTE_ITEMS.find(n=>n.kind==='contact');
  out.push(Object.assign(resume,{x:1062,y:826,w:430,h:322,rot:-.7*Math.PI/180}), Object.assign(contact,{x:1520,y:832,w:430,h:322,rot:.9*Math.PI/180}));
  return out;
})();
const cork = (()=>{ const c=document.createElement('canvas'); c.width=TW; c.height=TH; const g=c.getContext('2d');
  g.fillStyle='#b48659'; g.fillRect(0,0,TW,TH); let s=11; const r=()=>{s=(s*16807)%2147483647; return s/2147483647};
  for(let i=0;i<9000;i++){ g.fillStyle=r()<.5?`rgba(90,55,25,${.08+r()*.18})`:`rgba(235,200,150,${.06+r()*.14})`; g.fillRect(r()*TW, r()*TH, 2+r()*5, 2+r()*4) }
  const v=g.createRadialGradient(TW/2,TH/2,TH*.3,TW/2,TH/2,TW*.62); v.addColorStop(0,'rgba(0,0,0,0)'); v.addColorStop(1,'rgba(40,20,5,.35)'); g.fillStyle=v; g.fillRect(0,0,TW,TH); return c })();
function wrapText(g, text, maxW, maxLines){
  const words=String(text).split(/\s+/), lines=[]; let cur='';
  for(const w of words){ const t=cur?cur+' '+w:w; if(g.measureText(t).width<=maxW) cur=t; else { if(cur) lines.push(cur); cur=w } }
  if(cur) lines.push(cur);
  if(lines.length>maxLines){ lines.length=maxLines; let l=lines[maxLines-1]; while(g.measureText(l+'…').width>maxW && l.includes(' ')) l=l.slice(0,l.lastIndexOf(' ')); lines[maxLines-1]=l+'…' }
  return lines;
}
const SERIF=`${fonts.serif}, Georgia, serif`, SANS=`${fonts.sans}, system-ui, sans-serif`, MONO=`${fonts.mono}, monospace`;
let hoverNote = null;
function drawNote(g, n){
  const hov = n===hoverNote, pad=34;
  g.save(); g.translate(n.x+n.w/2, n.y+n.h/2); g.rotate(n.rot); if(hov) g.scale(1.03,1.03); g.translate(-n.w/2,-n.h/2);
  g.shadowColor='rgba(30,15,0,.45)'; g.shadowBlur=hov?34:16; g.shadowOffsetY=hov?14:7;
  g.fillStyle = n.kind==='post'?'#f6ecc4':n.kind==='resume'?'#dfe9f1':n.kind==='contact'?'#e1ecd9':'#fbfaf6';
  g.fillRect(0,0,n.w,n.h); g.shadowColor='transparent';
  if(n.kind==='post'){ g.strokeStyle='rgba(80,110,160,.18)'; g.lineWidth=2; for(let y=96;y<n.h-20;y+=44){ g.beginPath(); g.moveTo(16,y); g.lineTo(n.w-16,y); g.stroke() } }
  if(hov){ g.strokeStyle='#2f5a4c'; g.lineWidth=6; g.strokeRect(3,3,n.w-6,n.h-6) }
  g.textBaseline='alphabetic'; let y=pad+30;
  const kicker = t=>{ g.fillStyle='#c4303a'; g.font=`500 24px ${MONO}`; g.fillText(t.toUpperCase(), pad, y); y+=18 };
  const title = (t,size,max)=>{ g.fillStyle='#1c2626'; g.font=`600 ${size}px ${SERIF}`; for(const l of wrapText(g,t,n.w-pad*2,max)){ y+=size*1.12; g.fillText(l,pad,y) } y+=12 };
  const body = (t,max)=>{ g.fillStyle='#3c4744'; g.font=`400 25px ${SANS}`; for(const l of wrapText(g,t,n.w-pad*2,max)){ y+=35; g.fillText(l,pad,y) } };
  const foot = t=>{ g.fillStyle='#2f5a4c'; g.font=`600 26px ${SANS}`; g.fillText(t, pad, n.h-pad+4) };
  if(n.kind==='project'){ kicker('Project'); title(n.p.title,n.w<400?34:44,4); body(n.p.summary, Math.max(1, Math.floor((n.h-pad-56-y)/35))); foot('Read more →') }
  else if(n.kind==='post'){ kicker(n.p.date); title(n.p.title,32,3); foot('Read →') }
  else if(n.kind==='resume'){ kicker('Résumé'); title(site.name,52,1); body([site.role, ...site.details.slice(0,1)].join(' · '),3); foot('Open the résumé →') }
  else { kicker('Contact'); title("Let's talk",52,1); g.fillStyle='#1c2626'; g.font=`600 28px ${SANS}`; y+=36; g.fillText(EMAIL,pad,y); body('Happy to talk AI, ML, engineering, or birds.',2); foot('Email me →') }
  // pushpin
  const px=n.w/2, py=22, pg=g.createRadialGradient(px-5,py-5,2,px,py,15); pg.addColorStop(0,'#f59a9a'); pg.addColorStop(1,'#a8222b');
  g.shadowColor='rgba(0,0,0,.4)'; g.shadowBlur=6; g.shadowOffsetY=4; g.fillStyle=pg; g.beginPath(); g.arc(px,py,15,0,Math.PI*2); g.fill();
  g.restore();
}
function drawBoard(){
  const g=bx; g.drawImage(cork,0,0);
  // title label and section tapes
  g.save(); g.translate(TW/2,74); g.rotate(-.006); g.shadowColor='rgba(30,15,0,.4)'; g.shadowBlur=14; g.shadowOffsetY=6; g.fillStyle='#fbfaf6'; g.fillRect(-380,-52,760,104); g.shadowColor='transparent';
  g.fillStyle='#1c2626'; g.textAlign='center'; g.font=`600 54px ${SERIF}`; g.fillText('Projects & writing', 0, 6); g.font=`400 22px ${MONO}`; g.fillStyle='#5d6763'; g.fillText(`${coarse?'TAP':'CLICK'} A NOTE TO READ IT`, 0, 38); g.restore();
  const tape=(x,y,t,r)=>{ g.save(); g.translate(x,y); g.rotate(r); g.font=`500 26px ${MONO}`; g.fillStyle='rgba(240,228,190,.92)'; g.fillRect(0,0,g.measureText(t).width+44,50); g.fillStyle='#4a3a2a'; g.textAlign='left'; g.fillText(t,22,34); g.restore() };
  tape(64,138,'PROJECTS',-.02); tape(1066,138,'WRITING',.015); tape(1066,770,'RÉSUMÉ · CONTACT',-.01);
  g.textAlign='left';
  for(const n of NOTES) if(n!==hoverNote) drawNote(g,n);
  if(hoverNote) drawNote(g,hoverNote);
  btex.needsUpdate = true;
}
drawBoard();
document.fonts?.ready.then(()=>Promise.all([`600 44px ${SERIF}`,`400 25px ${SANS}`,`600 26px ${SANS}`,`500 24px ${MONO}`].map(f=>document.fonts.load(f)))).then(()=>{ if(!stopped) drawBoard() }).catch(()=>{});
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function boardHit(x,y){
  ndc.set(x/innerWidth*2-1, -(y/innerHeight)*2+1); ray.setFromCamera(ndc, camera);
  const h = ray.intersectObjects([boardMesh, boardFrame])[0]; if(!h) return null; if(h.object!==boardMesh) return {note:null};
  const px=h.uv.x*TW, py=(1-h.uv.y)*TH;
  for(let i=NOTES.length-1;i>=0;i--){ const n=NOTES[i], cx=n.x+n.w/2, cy=n.y+n.h/2, c=Math.cos(-n.rot), s=Math.sin(-n.rot), dx=px-cx, dy=py-cy;
    if(Math.abs(dx*c-dy*s)<=n.w/2 && Math.abs(dx*s+dy*c)<=n.h/2) return {note:n} }
  return {note:null};
}
let boardSeen = false, boardInView = false;
function faceBoard(){ trackBird=null; userMoved=true; setBinos(false); const c=BOARD_POS.clone(); c.y-=.1; lookAt(c); boardSeen=true }
// With the side card open, turn so the board (or, on narrower screens, the note that was
// clicked) sits in the space left of the card.
function centerBoardLeftOfCard(note){
  if(innerWidth<=760) return;
  let c=BOARD_POS.clone(); c.y-=.1;
  if(note && innerWidth<1100) c=boardMesh.localToWorld(new THREE.Vector3((note.x+note.w/2)/TW*BW-BW/2, BH/2-(note.y+note.h/2)/TH*BH, 0));
  centerLeftOfCard(c);
}
function centerLeftOfCard(c){
  if(innerWidth<=760) return; setBinos(false); lookAt(c);
  const cw=Math.min(430, innerWidth-24), hf=Math.atan(Math.tan(FOV_WIDE*Math.PI/360)*innerWidth/innerHeight);
  yawT-=Math.atan((cw+24)/innerWidth*Math.tan(hf));
}

// ---------- little free library (recently finished Kobo books; module in ./library) ----------
// on the deck by the right rail (deck top .585), right of the board as you turn
const LIB_POS = new THREE.Vector3(1.85, .585, -7.45);
function libHit(x,y){ if(!lib) return null; ndc.set(x/innerWidth*2-1, -(y/innerHeight)*2+1); ray.setFromCamera(ndc, camera); return lib.hitTest(ray) }
let hoverBook = null;
// Built once the first frames are on screen (it is behind you at the start). Its textures are
// uploaded and its shaders compiled before it joins the scene, so turning to it does not stall.
function loadLibrary(){
  import('./library').then(({createLibrary})=>createLibrary({THREE, books:BOOKS.slice(0,SHELF_BOOKS), coverUrl:b=>b.cover_url||null, showCovers:true, fonts:fonts.spine, renderer}))
    .then(async l=>{ if(!l) return; if(stopped){ l.dispose(); return }
      l.group.position.copy(LIB_POS); l.group.rotation.y=Math.atan2(CAM.x-LIB_POS.x, CAM.z-LIB_POS.z);
      await warm(l.group); if(stopped){ l.dispose(); return }
      l.group.updateMatrixWorld(); l.group.matrixAutoUpdate=false; // the books inside still move on hover
      lib=l; scene.add(l.group); quiet(); warmViews() })
    .catch(err=>{ console.error('library', err); warmViews() });
}

// ---------- controls ----------
let yaw=.35, pitch=-.06, yawT=yaw, pitchT=pitch, binos=false, fov=55, userMoved=false, trackBird=null, lastFar=null;
const FOV_WIDE=55, FOV_BINO=10;
const needPx = b => (b.goose?12:34)*Math.min(1, innerHeight/800); // photo size threshold scales with the window
function aimAngles(x,y){ const v=new THREE.Vector3(x/innerWidth*2-1, -(y/innerHeight)*2+1, .5).unproject(camera).sub(camera.position); let yy=Math.atan2(-v.x,-v.z), d=yy-yaw; return {y:yaw+Math.atan2(Math.sin(d),Math.cos(d)), p:Math.max(-.55,Math.min(.75,Math.atan2(v.y,Math.hypot(v.x,v.z))))} }
function aimAt(x,y){ const a=aimAngles(x,y); yawT=a.y; pitchT=a.p; trackBird=null }
const moving = b => b.goose||b.duck||!!b.perches;
// Raising the binoculars from the button (or B) aims for you: at the bird you last tapped
// as "too far", else at the bird nearest the middle of the view.
function aimAssist(){
  if(lastFar && performance.now()-lastFar.t<8000){ const b=lastFar.bird; lastFar=null; b.obj.getWorldPosition(b.center); lookAt(b.center); if(moving(b)) trackBird=b; return }
  let best=null, bd=Math.min(innerWidth,innerHeight)*.3;
  for(const b of birds){ if(!b.obj.visible) continue; const s=screenOf(b); if(!s.front) continue; const d=Math.hypot(s.x-innerWidth/2, s.y-innerHeight/2); if(d<bd){bd=d; best=b} }
  if(best){ best.obj.getWorldPosition(best.center); lookAt(best.center); if(moving(best)) trackBird=best }
}
function setBinos(on, assist){ if(on && !binos && assist) aimAssist(); if(on && $('#tip').textContent.startsWith('Too far')){ $('#tip').textContent=''; tipPrio=-1 } binos=on; $('#binos').classList.toggle('on',on); $('#binoBtn').setAttribute('aria-pressed',on); $('#binoBtn').classList.toggle('on',on); if(on) shownTips.add('bino') }
$('#binoBtn').onclick=()=>setBinos(!binos, true);
let drag=null, lpTimer=0, lastPtr='mouse', hoverAt=null;
function hoverTest({x,y}){
  const bh=boardHit(x,y), n=bh?.note||null, lh=n?null:libHit(x,y), lb=lh?.book||null;
  canvas.style.cursor=(n||lh||bh)?'pointer':''; if(n!==hoverNote){ hoverNote=n; drawBoard() } if(lb!==hoverBook){ hoverBook=lb; lib?.setHover(lb) }
}
canvas.addEventListener('pointerdown', e=>{
  if(e.button===2) return; lastPtr=e.pointerType;
  if(drag){ drag.multi=true; return } // a second finger: ignore it, and don't treat the gesture as a tap
  const now=performance.now();
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,sx:e.clientX,sy:e.clientY,t:now,guard:now-overlayAt<350};
  canvas.setPointerCapture(e.pointerId); lastAct=now;
  if(e.pointerType==='touch'){ clearTimeout(lpTimer); lpTimer=setTimeout(()=>{ if(drag && !drag.moved && !drag.multi){ drag.long=true; if(!binos) aimAt(drag.sx,drag.sy); setBinos(!binos) } }, 450) }
});
canvas.addEventListener('pointermove', e=>{
  if(!drag){ if(e.pointerType==='mouse' && started) hoverAt={x:e.clientX, y:e.clientY}; return } // raycast once per frame, in frame()
  if(e.pointerId!==drag.id) return;
  const k=(fov*Math.PI/180)/innerHeight; yawT+=(e.clientX-drag.x)*k; pitchT+=(e.clientY-drag.y)*k; pitchT=Math.max(-.55,Math.min(.75,pitchT)); drag.x=e.clientX; drag.y=e.clientY;
  const dist=Math.hypot(e.clientX-drag.sx,e.clientY-drag.sy);
  if(dist>4) clearTimeout(lpTimer); // any real movement means a look-around, not a press-and-hold
  if(dist>7){ drag.moved=true; userMoved=true; trackBird=null }
});
canvas.addEventListener('pointerup', e=>{
  if(!drag||e.pointerId!==drag.id) return; clearTimeout(lpTimer);
  const d=drag; drag=null; if(d.long||d.guard||d.multi) return;
  if(Math.hypot(e.clientX-d.sx,e.clientY-d.sy)<7 && performance.now()-d.t<600) snapAt(e.clientX,e.clientY);
});
canvas.addEventListener('pointercancel', ()=>{ drag=null; clearTimeout(lpTimer) });
canvas.addEventListener('pointerleave', ()=>{ hoverAt=null; if(hoverNote){ hoverNote=null; drawBoard() } if(hoverBook){ hoverBook=null; lib?.setHover(null) } });
// no emulated mouse events after a tap: they would pull focus back to the scene from a card that just opened
canvas.addEventListener('touchend', e=>{ if(e.cancelable) e.preventDefault() }, {passive:false});
canvas.addEventListener('contextmenu', e=>{ e.preventDefault(); if(lastPtr==='touch'||!started) return; if(!binos) aimAt(e.clientX,e.clientY); setBinos(!binos) });
canvas.addEventListener('wheel', e=>{ e.preventDefault(); if(!started) return; if(e.deltaY<0&&!binos){ aimAt(e.clientX,e.clientY); setBinos(true) } else if(e.deltaY>0&&binos) setBinos(false) }, {passive:false});
const keys={};
game = {
  escape(){ setBinos(false) },
  key(e){
    if(!started) return;
    const k=e.key.toLowerCase(), t=e.target;
    // Space, Enter and arrows keep their normal meaning on buttons, links and the card
    if(t.closest?.('button,a,input,textarea,select,#card') && (k===' '||k==='enter'||k.startsWith('arrow'))) return;
    if(k==='tab') return;
    if(k==='b'||k===' '){ e.preventDefault(); setBinos(!binos, true) }
    else if(k==='j'){ renderJournal(); openPanel('journal') }
    else if(k==='t') openPanel('textv');
    else if(k==='h') hint();
    else if(k==='p') openPanel('boardv');
    else if(k==='n'){ e.preventDefault(); focusNext(e.shiftKey?-1:1) }
    else if(k==='enter'){ e.preventDefault(); snapAt(innerWidth/2, innerHeight/2, true) }
    else if(k.startsWith('arrow')||(k.length===1&&'wasd'.includes(k))){ if(k.startsWith('arrow')) e.preventDefault(); keys[k]=true; trackBird=null; userMoved=true }
    lastAct=performance.now();
  },
  keyup(e){ keys[e.key.toLowerCase()]=false },
};
const lookD=new THREE.Vector3();
function lookAt(v, inst){ const d=lookD.copy(v).sub(CAM); const y=Math.atan2(-d.x,-d.z), p=Math.atan2(d.y,Math.hypot(d.x,d.z)); let dy=y-yawT; dy=Math.atan2(Math.sin(dy),Math.cos(dy)); yawT+=dy; pitchT=p; if(inst){yaw=yawT;pitch=pitchT} }
// Start with the blackbird a quarter of the way in from the left, whatever the window's shape.
function setStartView(){
  const b=birds.find(x=>x.key==='rwbl'); b.obj.getWorldPosition(b.center); const d=b.center.clone().sub(CAM);
  const hf=Math.atan(Math.tan(FOV_WIDE*Math.PI/360)*innerWidth/innerHeight);
  yaw=yawT=Math.atan2(-d.x,-d.z)-Math.atan(.5*Math.tan(hf)); pitch=pitchT=-.06;
}
let focusIdx=-1;
function focusNext(dir){
  focusScene(); const list=uniqueBirds(); focusIdx=(focusIdx+dir+list.length)%list.length; const b=list[focusIdx], info=BIRDS.find(x=>x.key===b.key);
  if(!b.obj.visible){ tip(info.hint, 5000, 2); return }
  b.obj.getWorldPosition(b.center); lookAt(b.center); setBinos(screenOf(b,FOV_WIDE).px<needPx(b)); trackBird=moving(b)?b:null; userMoved=true;
  tip(`Bird ${focusIdx+1} of ${list.length}: ${found.has(b.key)?info.name:'one you have not photographed yet'}. Press Enter to take the photo.`, 5000, 2);
}
function uniqueBirds(){ const seen=new Set(); return birds.filter(b=>!seen.has(b.key)&&seen.add(b.key)) } // always all 7; the geese answer with their hint when not flying

// ---------- snapping ----------
const v3=new THREE.Vector3(), sv=new THREE.Vector3(), sdir=new THREE.Vector3(); // scratch: screenOf runs every frame for the hint marker and the mockingbird
function screenOf(b, fovOverride){ b.obj.getWorldPosition(b.center); b.center.y+=b.size*.25; v3.copy(b.center).project(camera); const z=v3.z; const f=fovOverride||camera.fov; return {x:(v3.x+1)/2*innerWidth, y:(1-v3.y)/2*innerHeight, front:z<1&&sv.copy(b.center).sub(camera.position).dot(camera.getWorldDirection(sdir))>0, px:b.size/b.center.distanceTo(camera.position)/(2*Math.tan(f*Math.PI/360))*innerHeight} }
const flashEl=$('#flash');
function flash(){ if(reduced) return; flashEl.animate([{opacity:.95},{opacity:0}],{duration:420,easing:'ease-out'}) }
let pendingSnap=false;
function snapAt(x,y,fromKey){
  if(pendingSnap) return;
  const bh=boardHit(x,y), lh=bh?null:libHit(x,y);
  if(bh?.note){ openNote(bh.note); centerBoardLeftOfCard(bh.note); return } // a note always opens, even over another card
  if(lh?.book){ openBook(lh.book); if(lib) centerLeftOfCard(lib.group.localToWorld(lib.bounds.doorCenter.clone())); return }
  if(card.classList.contains('open')){ closeCard(true, false); return } // otherwise a click on the scene with a card open just puts the card away
  if(bh){ openPanel('boardv'); return }
  if(lh){ openBooksSheet(); return }
  let best=null, bd=1e9;
  for(const b of birds){ if(!b.obj.visible) continue; const s=screenOf(b); if(!s.front) continue; const d=Math.hypot(s.x-x,s.y-y); let r=b.goose?Math.max(s.px*1.6,56):Math.max(s.px*.9,22); if(fromKey&&binos) r=Math.max(r, Math.min(innerWidth,innerHeight)*.22); if(d<r&&d<bd){bd=d;best={b,s}} }
  if(!best){
    const nearGeese=!found.has('cago') && geese.some(g=>{ if(!g.obj.visible) return false; const s=screenOf(g); return s.front && Math.hypot(s.x-x,s.y-y)<170 });
    if(nearGeese){ tip(`Missed! The geese are moving: ${ACT} right on the flock.`); return }
    if(binos){ shutter(); flash(); tip('Nothing in frame. Scan slowly and watch for movement.') } else tip(`Nothing there. Distant birds need binoculars: ${BINO_HOW}.`); return }
  const sizeAtZoom = binos ? screenOf(best.b, FOV_BINO).px : best.s.px;
  if(sizeAtZoom<needPx(best.b)){
    if(!binos){ lastFar={bird:best.b, t:performance.now()}; tip(`Too far for a good shot. Raise your binoculars first${coarse?': tap Binoculars, or press and hold on the bird':''}.`) }
    else tip('Still too far. Try to get it centered and steady.');
    return }
  shutter(); flash();
  const info=BIRDS.find(k=>k.key===best.b.key); const lifer=!found.has(info.key);
  found.add(info.key); store.set('ft-life-v1',[...found]); renderJournal();
  if(hintBird && hintBird.key===info.key) hintT=0;
  trackBird=null; userMoved=true; pendingSnap=true;
  setTimeout(()=>{ pendingSnap=false; openCard(info, lifer) }, reduced?0:260);
  if(lifer && found.size===BIRDS.length){ if(innerWidth<=760) completeTipPending=true; else setTimeout(()=>tip('Life list complete! Open the life list for the full field report.',6000,2),1500) }
}

// ---------- hints ----------
let hintT=0, hintBird=null; const marker=$('#marker'), arrow=$('#arrow');
function hint(){
  const list=uniqueBirds().filter(b=>!found.has(b.key)&&b.obj.visible);
  const pool=list.length?list:birds.filter(b=>!found.has(b.key));
  if(!pool.length){ tip('You have found them all. Open the life list.', 4000, 2); return }
  const fwd=camera.getWorldDirection(new THREE.Vector3());
  // prefer birds near where you are looking, and ones you can photograph without binoculars
  const score=b=>{ b.obj.getWorldPosition(b.center); const dot=b.center.clone().sub(CAM).normalize().dot(fwd); return dot-(screenOf(b,FOV_WIDE).px<needPx(b)?.6:0) };
  pool.sort((a,b)=>score(b)-score(a));
  hintBird=pool[0]; hintT=15; const info=BIRDS.find(k=>k.key===hintBird.key); tip(info.hint, 6000, 2);
  const s=screenOf(hintBird); call(hintBird.key, Math.max(-1,Math.min(1,(s.x/innerWidth-.5)*2*(s.front?1:-1))));
}
$('#hintBtn').onclick=hint;
function updateHint(dt){
  hintT-=dt; if(hintT<=0||!hintBird||!hintBird.obj.visible){ marker.style.opacity=0; arrow.style.opacity=0; return }
  const s=screenOf(hintBird); const on=s.front&&s.x>0&&s.x<innerWidth&&s.y>0&&s.y<innerHeight;
  if(on){ marker.style.opacity=1; arrow.style.opacity=0; marker.style.left=s.x+'px'; marker.style.top=s.y+'px'; const r=Math.max(40,s.px*1.6); marker.style.width=marker.style.height=r+'px'; marker.style.margin=`${-r/2}px 0 0 ${-r/2}px` }
  else { // keep the arrow inside the band between the name label and the bottom controls
    marker.style.opacity=0; arrow.style.opacity=1; const top=90, bot=hudTop-80, cx=innerWidth/2, cy=(top+bot)/2;
    let dx=s.x-cx, dy=s.y-cy; if(!s.front){dx=-dx;dy=-dy} const a=Math.atan2(dy,dx); const rx=innerWidth/2-46, ry=Math.max(20,(bot-top)/2); const k=Math.min(Math.abs(rx/Math.cos(a)),Math.abs(ry/Math.sin(a)));
    arrow.style.left=(cx+Math.cos(a)*k)+'px'; arrow.style.top=(cy+Math.sin(a)*k)+'px'; arrow.style.transform=`rotate(${a+Math.PI/2}rad)` }
}

// ---------- tutorial tips (low priority; held back while a card or panel is open) ----------
const shownTips=new Set();
function tutorial(t){
  if(busy()||pendingSnap) return;
  const show=(id,text)=>{ if(tip(text,6000,0)) shownTips.add(id) };
  if(found.has('rwbl')) shownTips.add('look');
  if(!shownTips.has('look') && t>1.2) show('look', `Drag to look around. A Red-winged Blackbird is singing in the cattails on your left: ${ACT} it to take a photo.`);
  else if(!shownTips.has('board') && t>10 && !boardSeen) show('board', `My projects and posts are pinned to the notice board on your right${BOOKS.length?', beside a little library of what I have been reading':''}. The Notice board button opens them too.`);
  else if(boardInView) return; // don't talk over someone reading the board
  else if(!shownTips.has('bino') && t>18 && found.size>0) show('bino', `Distant birds need binoculars: ${BINO_HOW}.`);
  else if(!shownTips.has('idle') && found.size<BIRDS.length && performance.now()-lastAct>120000) show('idle', 'Stuck? Press Hint, or read the notice board or the text version.');
}
function announceGeese(){ if(busy()) return; tip(found.has('cago')?'Geese honking overhead.':`Canada Geese are flying over the water from the ${geeseDir>0?'left':'right'}. ${coarse?'Tap':'Click'} the flock to photograph one!`, 7000, 1); if(soundOn) call('cago', -geeseDir*.8) }

// ---------- warm-up: shaders and textures off the critical path ----------
const idle=(fn, timeout=1200)=>{ const run=()=>{ if(!stopped) fn() }; window.requestIdleCallback ? requestIdleCallback(run,{timeout}) : window.setTimeout(run, 50) };
// upload an object's textures and compile its programs (in parallel where the browser can)
async function warm(obj){
  const texs=new Set();
  obj.traverse(o=>{ for(const m of [o.material].flat()) if(m) for(const k of ['map','emissiveMap']) if(m[k]) texs.add(m[k]) });
  for(const t of texs) renderer.initTexture(t);
  // programs are keyed on the output target (the HDR target is linear, the canvas sRGB), so
  // compile against the one the scene really renders into (compileAsync warns where the browser
  // cannot compile in parallel; plain compile still starts the work before the first draw)
  let p; renderer.setRenderTarget(rt); try{ p=renderer.extensions.has('KHR_parallel_shader_compile') ? renderer.compileAsync(obj, camera, scene) : renderer.compile(obj, camera, scene) }catch{} renderer.setRenderTarget(null);
  quiet(); try{ await p }catch{}
}
// Then draw the scene once, unseen, toward what the start view leaves out (board and library,
// behind, to the side): software rasterisers and some drivers build their pipelines on first
// draw, and that is better spent behind the intro than on the first turn. The next frame
// redraws the target, so none of this reaches the screen.
let viewsWarmed=false;
function warmViews(){
  viewsWarmed=true; const dirs=[-1.3, yaw+Math.PI, yaw-Math.PI/2, yaw+Math.PI/2];
  const step=()=>{ const y=dirs.shift(); if(y==null) return;
    const {x:x0, y:y0}=camera.rotation; camera.rotation.set(-.06,y,0); camera.updateMatrixWorld();
    renderer.setRenderTarget(rt); renderer.render(scene,camera); renderer.setRenderTarget(null);
    camera.rotation.set(x0,y0,0); camera.updateMatrixWorld(); quiet(); idle(step) };
  idle(step);
}
// After the first frame: compile what the start view did not need (the board, the puddle...),
// upload the board, build the library, then warm the views.
let warmed=false;
function afterFirstFrame(){
  if(warmed) return; warmed=true;
  idle(()=>{ warm(scene).then(()=>{ if(BOOKS.length) idle(loadLibrary); else warmViews() }) });
}

// ---------- loop ----------
// The scene stops drawing while a full-screen panel (journal, text version, board sheet) is
// open or the tab is hidden. Scene time stops with it: on the first frame back, the clock
// is shifted by the length of the pause, so water, birds and geese carry on from where they
// were instead of jumping ahead.
let last=performance.now(), tStart=0, songT=4, paused=false, resumed=false, clockShift=0;
const covered=()=>document.hidden || isOpen('journal') || isOpen('textv') || isOpen('boardv');
function syncRun(){
  if(stopped) return;
  if(covered()){ if(!paused){ paused=true; cancelAnimationFrame(rafId) } }
  else if(paused){ paused=false; resumed=true; rafId=requestAnimationFrame(frame) } // drawn before the panel's removal is painted
}
onLayers=syncRun; on(document, 'visibilitychange', syncRun);
const swayN=(t)=>Math.sin(t*1.7)*.6+Math.sin(t*2.9+1)*.3+Math.sin(t*5.3)*.1;
const bv=new THREE.Vector3();
function frame(now){
  if(paused) return;
  if(resumed){ resumed=false; clockShift+=now-last; last=now; gov.ft=[]; gov.skipUntil=now+600 }
  else govern(now, now-last);
  const dt=Math.min(.05,(now-last)/1000); last=now; const t=(now-clockShift)/1000; uTime.value=t;
  if(hoverAt){ hoverTest(hoverAt); hoverAt=null }
  const kspd=(fov*Math.PI/180)*.9*dt; if(keys['arrowleft']||keys['a']) yawT+=kspd; if(keys['arrowright']||keys['d']) yawT-=kspd; if(keys['arrowup']||keys['w']) pitchT=Math.min(.75,pitchT+kspd); if(keys['arrowdown']||keys['s']) pitchT=Math.max(-.55,pitchT-kspd);
  if(trackBird){ if(!trackBird.obj.visible) trackBird=null; else { trackBird.obj.getWorldPosition(trackBird.center); lookAt(trackBird.center) } }
  const sm=reduced?1:Math.min(1,dt*12); yaw+=(yawT-yaw)*sm; pitch+=(pitchT-pitch)*sm;
  const fT=binos?FOV_BINO:FOV_WIDE; fov+= (fT-fov)*(reduced?1:Math.min(1,dt*7)); if(camera.fov!==fov){ camera.fov=fov; camera.updateProjectionMatrix() }
  const shake = binos&&!reduced ? .0022 : 0;
  camera.rotation.set(pitch+swayN(t*1.1)*shake, yaw+swayN(t*.9+3)*shake, 0);
  sky.position.copy(camera.position);
  animateBirds(t, dt);
  if(started){
    tutorial((now-tStart)/1000); updateHint(dt); // tutorial timing in real seconds, whatever the frame rate
    bv.copy(BOARD_POS).project(camera); boardInView = bv.z<1 && Math.abs(bv.x)<.7 && Math.abs(bv.y)<.8; if(boardInView) boardSeen=true;
    songT-=dt; if(songT<0){ songT=R(7,14); const pool=birds.filter(b=>!b.goose&&b.obj.visible); const b=pool[(rnd()*pool.length)|0]; if(b.display) b.obj.userData.disp=1.6; if(soundOn){const s=screenOf(b); call(b.key, Math.max(-1,Math.min(1,(s.x/innerWidth-.5)*2*(s.front?1:-1))))} }
  }
  renderer.setRenderTarget(rt); renderer.render(scene,camera); renderer.setRenderTarget(null); renderer.render(postScene,postCam);
  if(stopped) return; if(!warmed) afterFirstFrame();
  if(covered()) paused=true; else rafId=requestAnimationFrame(frame); // e.g. the text version was opened while the marsh loaded
}
if(/^(localhost|127\.0\.0\.1)$/.test(location.hostname) || /[?&]ftdebug\b/.test(location.search)) window.ft={root,groundY,THREE,camera,scene,renderer,look:(y,p)=>{yawT=yaw=y;pitchT=pitch=p},binos:(o)=>{setBinos(o);fov=o?FOV_BINO:FOV_WIDE},style:setStyle,birds,lookAtBird:(k)=>{const b=birds.find(x=>x.key===k);b.obj.getWorldPosition(b.center);lookAt(b.center,true)},snapCenter:()=>snapAt(innerWidth/2,innerHeight/2),screenOf,faceBoard:()=>{faceBoard();yaw=yawT;pitch=pitchT},notes:NOTES,
  perf:()=>({level:gov.level, scale:LEVELS[gov.level][0], samples:rt.samples, pr:renderer.getPixelRatio(), floor:gov.floor, ceil:gov.ceil, paused}),
  quality:(l)=>{ gov.forced=l!=null; if(l!=null) setLevel(l) }, levels:LEVELS, rt, drawBoard};
// Everything but the birds and the sky dome stays put: compute those matrices once.
{ const live=new Set([sky, ...birds.map(b=>b.obj)]); for(const o of scene.children) if(!live.has(o)) o.traverse(c=>{ c.updateMatrix(); c.matrixAutoUpdate=false }) }
setStartView();
rafId=requestAnimationFrame(frame);
clearTimeout(slowTimer);
const go=$('#goBtn'); go.disabled=false; go.textContent='Go birding';
go.onclick=()=>{
  intro.hidden=true; started=true; syncInert(); markOverlay(); layoutHud();
  lastAct=tStart=performance.now(); geeseT=Math.min(geeseT,-15); geeseAnnounced=false;
  if(!userMoved) setStartView();
  focusScene();
};
} // init3D

init3D();
return stop;
}
