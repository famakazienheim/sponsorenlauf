// Motivationswand: Gesamtstand, Ranglisten, Collage und Mosaik
import { $, fmt, francs, clock, api, poll, show, initScreen, setupError, connectError } from './common.js';
import { createMosaic, createLightbox } from './mosaic.js';
import { initNav } from './nav.js';
import { runClown, confetti, showTotal } from './party.js';

const REFRESH_MS = 15000;
const MAX_PHOTOS = 120;
const SWITCH_MS = 45000;       // Collage und Mosaik wechseln sich ab
const MANUAL_MS = 3 * 60000;   // so lange bleibt eine von Hand gewählte Ansicht oder Klasse
const MILESTONE = 100;         // Jubel-Banner alle 100 Runden
const SHOW_GOAL = !document.body.classList.contains('no-goal');

let refresh = () => {}, lastTotal = null, newestId = null, photos = [], view = 'collage', manual = false, manualTimer = 0, filter = null;
const tiles = new Map();       // id -> { el, img, p }
const lightbox = createLightbox();
const mosaic = createMosaic($('mosaicCanvas'), { cols: 60, onOpen: (p) => lightbox.open(p, mosaicPhotos) });
let mosaicPhotos = [];

function setView(v) {
  view = v;
  const isM = v === 'mosaic';
  show('collage', !isM); show('mosaicCanvas', isM);
  show('filter', !isM && $('filter').children.length > 0);
  $('tabCollage').setAttribute('aria-pressed', String(!isM));
  $('tabMosaic').setAttribute('aria-pressed', String(isM));
  showEmpty();
  if (isM) mosaic.layout(); else layout();
}
function showEmpty() {
  show('empty', !photos.length && view === 'collage');
  $('empty').querySelector('b').textContent = filter ? 'Noch keine Fotos von ' + filter : 'Noch keine Fotos';
}
function hold() {
  manual = true;
  clearTimeout(manualTimer);
  manualTimer = setTimeout(() => { manual = false; if (filter) { filter = null; refresh(); } }, MANUAL_MS);
}
$('tabCollage').addEventListener('click', () => { hold(); setView('collage'); });
$('tabMosaic').addEventListener('click', () => { hold(); setView('mosaic'); });

function renderStats(s) {
  const { total } = s, goal = SHOW_GOAL ? s.goal : Infinity;
  $('eventName').textContent = s.name;
  document.title = 'Motivationswand – ' + s.name;
  showTotal(total);
  if (lastTotal !== null && total > lastTotal) {
    const t = $('total'); t.classList.remove('bump'); void t.offsetWidth; t.classList.add('bump');
    runClown();
    const step = Math.floor(total / MILESTONE);
    if (total >= goal && lastTotal < goal) celebrate('Ziel erreicht!', `${fmt(goal)} Runden – grossartig!`);
    else if (step > Math.floor(lastTotal / MILESTONE)) celebrate(`${fmt(step * MILESTONE)} Runden!`, 'Weiter so – jede Runde hilft!');
  }
  lastTotal = total;
  const pct = Math.min(100, Math.floor(total / goal * 100));
  $('goalText').textContent = `Ziel: ${fmt(s.goal)} Runden`;
  $('pctText').textContent = pct + ' %';
  $('barfill').style.width = pct + '%';
  $('amount').textContent = francs(total, s.chf);
  $('amountSub').textContent = `♥ gesammelt ${s.cause}`;
  const next = Math.min(goal, (Math.floor(total / MILESTONE) + 1) * MILESTONE);
  const b = document.createElement('b');
  b.textContent = total < goal ? fmt(next - total) : 'Ziel erreicht!';
  $('next').replaceChildren(...(total < goal ? ['Noch ', b, ` Runden bis ${fmt(next)}!`] : [b, ' Jede weitere Runde ist ein Bonus.']));
}
let bannerTimer = 0;
function celebrate(big, small) {
  const s = document.createElement('small'); s.textContent = small;
  $('bannerText').replaceChildren(big, s);
  show('banner', true);
  confetti();
  clearTimeout(bannerTimer); bannerTimer = setTimeout(() => show('banner', false), 6000);
}

function renderRanks(boxId, listId, list) {
  show(boxId, list.length > 0);
  const max = Math.max(1, ...list.map((x) => x.laps));
  const span = (cls, text) => Object.assign(document.createElement('span'), { className: cls, textContent: text });
  $(listId).replaceChildren(...list.map((x, i) => {
    const row = Object.assign(document.createElement('div'), { className: 'rank' });
    const bar = span('rb', ''), fill = document.createElement('i');
    fill.style.width = Math.round(x.laps / max * 100) + '%';
    bar.append(fill);
    row.append(span('n', i + 1 + '.'), span('name', x.name), span('v', fmt(x.laps)), bar);
    return row;
  }));
}

function renderFilter(names) {
  const f = $('filter'), key = JSON.stringify([names, filter]);
  if (f.dataset.key === key) return;
  f.dataset.key = key;
  const mk = (label, k) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
    b.setAttribute('aria-pressed', String(filter === k));
    b.addEventListener('click', () => { filter = k; hold(); renderFilter(names); refresh(); });
    return b;
  };
  f.replaceChildren(...(names.length ? [mk('Alle', null), ...names.map((k) => mk(k, k))] : []));
  show('filter', names.length > 0 && view === 'collage');
}

// So viele Spalten, dass alle Fotos (ungefähr 4:3) den Platz füllen
function layout() {
  const c = $('collage'), n = Math.max(photos.length, 1);
  if (view !== 'collage') return;
  const top = $('filter').classList.contains('hidden') ? 0 : $('filter').offsetHeight + 12;
  c.style.top = top + 'px';
  const w = c.clientWidth, h = c.parentElement.clientHeight - top;
  const cols = Math.min(12, Math.max(2, Math.round(Math.sqrt(n * w / Math.max(h, 1) * 0.75))));
  const rows = Math.ceil(n / cols), gap = Math.min(innerWidth, innerHeight) * 0.012;
  c.style.setProperty('--cols', cols);
  c.style.setProperty('--rowh', Math.max(60, (h - gap * (rows + 1)) / rows) + 'px');
}

function renderPhotos() {
  const c = $('collage'), keep = new Set(photos.map((p) => p.id));
  for (const [id, t] of tiles) if (!keep.has(id)) { t.el.remove(); tiles.delete(id); }
  photos.forEach((p, i) => {
    let t = tiles.get(p.id);
    if (t) t.p = p;
    else {
      const el = Object.assign(document.createElement('div'), { className: 'tile' });
      const img = Object.assign(document.createElement('img'), { alt: '', src: p.thumb });
      const cap = Object.assign(document.createElement('span'), { className: 'cap', textContent: [p.klasse, clock(p.at)].filter(Boolean).join(' · ') });
      el.append(img, cap);
      t = { el, img, p };
      el.addEventListener('click', () => lightbox.open(t.p, photos));
      tiles.set(p.id, t);
    }
    if (t.img.complete && !t.img.naturalWidth) t.img.src = p.thumb;   // war nicht ladbar: mit frischem Link nochmals
    if (c.children[i] !== t.el) c.insertBefore(t.el, c.children[i] || null);
  });
  const first = photos[0]?.id ?? null;
  if (first !== newestId) {
    tiles.forEach((t) => t.el.classList.remove('new'));
    if (first && newestId && !filter) tiles.get(first).el.classList.add('new');
    newestId = first;
  }
  showEmpty(); layout();
}

initNav({ onChange: () => refresh() });
initScreen((secret) => {
  show('wall', true);
  const update = poll(async () => {
    const wanted = filter;
    try {
      const j = await api({ action: 'gallery', secret, limit: MAX_PHOTOS });
      const own = wanted ? await api({ action: 'gallery', secret, limit: MAX_PHOTOS, klasse: wanted }) : j;
      renderStats(j.state);
      renderRanks('classBox', 'classRanks', j.classes.slice(0, 6));
      renderRanks('ranksBox', 'ranks', j.stations.slice(0, 4));
      renderFilter([...new Set([...j.state.classes, ...j.classes.map((x) => x.name)])]);
      mosaicPhotos = j.photos;
      mosaic.setPhotos(mosaicPhotos);
      if (wanted === filter) { photos = own.photos; renderPhotos(); } else setTimeout(refresh);
      $('status').textContent = 'Aktualisiert ' + clock(new Date());
      $('status').classList.remove('off');
    } catch (e) {
      if (e.status === 401) setupError(connectError(e));
      $('status').textContent = 'Offline – versuche erneut …';
      $('status').classList.add('off');
    }
  }, REFRESH_MS);
  refresh = update;
  update();
  addEventListener('resize', layout);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') update(); });
  setInterval(() => { if (!manual && mosaicPhotos.length) setView(view === 'collage' ? 'mosaic' : 'collage'); }, SWITCH_MS);
});
